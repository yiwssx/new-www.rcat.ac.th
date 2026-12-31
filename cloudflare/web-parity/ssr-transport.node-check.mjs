import assert from "node:assert/strict";
import test from "node:test";
import { createSsrPublicReadTransport, handlePublicApiCandidate } from "./ssr-transport.ts";
import { ESERVICE_STATUS_PATH } from "../../shared/eserviceReachability.ts";

const EXPECTED_ORIGIN = "https://rcat-public-api-preview.rcat-digital.workers.dev";
const signal = new AbortController().signal;

function fixture(respond = (request) => Response.json({ path: new URL(request.url).pathname })) {
  const calls = [];
  const binding = {
    async fetch(request) {
      calls.push(request);
      assert.equal(new URL(request.url).origin, EXPECTED_ORIGIN);
      assert.equal(request.method, "GET");
      assert.equal(request.redirect, "manual");
      assert.deepEqual([...request.headers], [["accept", "application/json"]]);
      return respond(request);
    }
  };
  return { calls, transport: createSsrPublicReadTransport(binding, signal) };
}

test("read transport uses only bound, fixed-origin canonical GETs and strips upstream headers", async () => {
  const { transport, calls } = fixture(() =>
    Response.json({ data: "fixture" }, { headers: { "Set-Cookie": "private=1", "X-Arbitrary": "not-forwarded" } })
  );
  for (const path of [
    "/api/public/home",
    "/api/public/shell",
    "/api/public/documents",
    "/api/public/events",
    "/api/public/programs",
    "/api/public/content?kind=news&page=1",
    "/api/public/search?q=rice",
    "/api/public/organization?view=index",
    "/api/public/visitor-stats",
    "/api/public/eservice-status",
    `/api/public/organization/${encodeURIComponent("ฝ่ายวิชาการ")}`,
    "/api/public/content/published-news"
  ]) {
    const response = await transport(path, signal);
    assert.deepEqual(await response.json(), { data: "fixture" });
    assert.deepEqual([...response.headers], [["content-type", "application/json"]]);
  }
  const before = calls.length;
  for (const path of [
    "https://attacker.invalid/api/public/home",
    "//attacker.invalid/api/public/home",
    "/api/admin/users",
    "/api/public/site-view",
    "/api/public/presence",
    "/api/public/content-view",
    "/api/public/content/%2Fadmin",
    "/api/public/content/../home",
    "/api/public/content/%2e%2e/home",
    "/api/public/content/%ZZ",
    "/api/public/content/foo/bar",
    "/api/public/home#fragment",
    "/api/public/home\\foo",
    "/api/public/home?" + "x".repeat(4096)
  ]) {
    await assert.rejects(() => transport(path, signal));
  }
  assert.equal(calls.length, before);
});

test("redirects and invalid success bodies fail closed, but meaningful 404/503 statuses remain", async () => {
  for (const response of [
    new Response(null, { status: 302, headers: { Location: "https://attacker.invalid" } }),
    new Response("<html>not json</html>", { status: 200, headers: { "Content-Type": "text/html" } })
  ]) {
    const { transport } = fixture(() => response);
    await assert.rejects(() => transport("/api/public/home", signal));
  }
  const missing = fixture(() => Response.json({ error: "not found" }, { status: 404 }));
  const missingResponse = await missing.transport("/api/public/content/not-found", signal);
  assert.equal(missingResponse.status, 404);
  assert.deepEqual(await missingResponse.json(), { error: "not found" });
  const outage = fixture(() => new Response("upstream failed", { status: 503 }));
  const unavailable = await outage.transport("/api/public/home", signal);
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.body, null);
});

test("published-content 308 alias follows one verified relative GET within the SSR read budget", async () => {
  const target = "/api/public/content/" + encodeURIComponent("ข่าว-ใหม่");
  const { transport, calls } = fixture((request) =>
    new URL(request.url).pathname === "/api/public/content/old-news"
      ? new Response(null, { status: 308, headers: { Location: target } })
      : Response.json({ item: { slug: "ข่าว-ใหม่" } })
  );
  const response = await transport("/api/public/content/old-news", signal);
  assert.deepEqual(await response.json(), { item: { slug: "ข่าว-ใหม่" } });
  assert.deepEqual(
    calls.map((request) => new URL(request.url).pathname),
    ["/api/public/content/old-news", target]
  );

  const budget = fixture((request) =>
    new URL(request.url).pathname === "/api/public/content/old-news"
      ? new Response(null, { status: 308, headers: { Location: target } })
      : Response.json({ ok: true })
  );
  for (let i = 0; i < 15; i++) await (await budget.transport("/api/public/home", signal)).json();
  await assert.rejects(() => budget.transport("/api/public/content/old-news", signal), /read budget exceeded/);
  assert.equal(budget.calls.length, 16);
});

test("content redirect exceptions remain limited to one canonical target and never follow unsafe or chained redirects", async () => {
  for (const [path, status, location] of [
    ["/api/public/content/old-news", 302, "/api/public/content/new-news"],
    ["/api/public/content/old-news", 308, "https://attacker.invalid/api/public/content/new-news"],
    ["/api/public/content/old-news", 308, "//attacker.invalid/api/public/content/new-news"],
    ["/api/public/content/old-news", 308, "/api/public/content/%2Fadmin"],
    ["/api/public/content/old-news", 308, "/api/public/content/new-news%0A"],
    ["/api/public/content/old-news", 308, "/api/public/content/new-news?x=1"],
    ["/api/public/content/old-news", 308, "/api/public/content/new-news#fragment"],
    ["/api/public/content/old-news", 308, "/api/public/content/%6Eew-news"],
    ["/api/public/content/old-news", 308, "/api/public/content/old-news"],
    ["/api/public/content/old-news", 308, "/api/public/organization/new-news"],
    ["/api/public/content/old-news", 308, "/api/admin/users"],
    ["/api/public/content/old-news?x=1", 308, "/api/public/content/new-news"],
    ["/api/public/home", 308, "/api/public/content/new-news"]
  ]) {
    const { transport, calls } = fixture(() => new Response(null, { status, headers: { Location: location } }));
    await assert.rejects(() => transport(path, signal), /Unexpected public API redirect/);
    assert.equal(calls.length, 1, location);
  }
  const chain = fixture(
    (request) =>
      new Response(null, {
        status: 308,
        headers: {
          Location: new URL(request.url).pathname.endsWith("/old-news")
            ? "/api/public/content/new-news"
            : "/api/public/content/third-news"
        }
      })
  );
  await assert.rejects(() => chain.transport("/api/public/content/old-news", signal), /Unexpected public API redirect/);
  assert.equal(chain.calls.length, 2);
});

test("streamed byte cap rejects large responses regardless of supplied length", async () => {
  let canceled = false;
  const payload = new ReadableStream({
    pull(controller) {
      controller.enqueue(new Uint8Array(1024 * 1024));
    },
    cancel() {
      canceled = true;
    }
  });
  const { transport } = fixture(
    () => new Response(payload, { headers: { "Content-Type": "application/json", "Content-Length": "1" } })
  );
  const response = await transport("/api/public/home", signal);
  await assert.rejects(() => response.json());
  // Wait for pipeThrough's cancellation to reach the source before leaving the fixture.
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(canceled, true);
});

test("request-local aggregate limits and subrequest caps do not leak across requests", async () => {
  const { transport, calls } = fixture(() => Response.json({ padding: "x".repeat(1_800_000) }));
  for (let n = 0; n < 4; n += 1)
    assert.equal((await (await transport("/api/public/home", signal)).json()).padding.length, 1_800_000);
  const fifth = await transport("/api/public/home", signal);
  await assert.rejects(() => fifth.json());
  assert.equal(calls.length, 5);
  const independent = fixture();
  for (let n = 0; n < 16; n += 1) await (await independent.transport("/api/public/home", signal)).json();
  await assert.rejects(() => independent.transport("/api/public/home", signal));
  assert.equal(independent.calls.length, 16);
  const fresh = fixture();
  assert.deepEqual(await (await fresh.transport("/api/public/home", signal)).json(), { path: "/api/public/home" });
});

test("original request and downstream deadline both terminate the binding request", async () => {
  for (const which of ["request", "deadline"]) {
    const original = new AbortController();
    const deadline = new AbortController();
    const transport = createSsrPublicReadTransport(
      {
        fetch: async (request) => {
          return new Promise((resolve, reject) => {
            request.signal.addEventListener("abort", () => reject(request.signal.reason), { once: true });
            (which === "request" ? original : deadline).abort();
          });
        }
      },
      original.signal
    );
    await assert.rejects(() => transport("/api/public/home", deadline.signal), { name: "AbortError" });
  }
  const original = new AbortController();
  original.abort();
  let called = false;
  const transport = createSsrPublicReadTransport(
    {
      fetch: async () => {
        called = true;
        return Response.json({});
      }
    },
    original.signal
  );
  await assert.rejects(() => transport("/api/public/home", signal), { name: "AbortError" });
  assert.equal(called, false);
});

const SITE = "https://www.rcat.ac.th";
const trustedIp = "192.0.2.17";
const analytics = ["site-view", "presence", "content-view", "runtime-incident"];
function publicRequest(path, init) {
  return new Request(SITE + "/api/public/" + path, init);
}
function publicFixture(
  respond = () =>
    Response.json(
      { recorded: true },
      {
        status: 201,
        headers: { "Set-Cookie": "private=fixture", "X-RCAT-Request-ID": "fixture-id", "Retry-After": "60" }
      }
    )
) {
  const calls = [];
  return {
    calls,
    env: {
      PUBLIC_API: {
        async fetch(request) {
          calls.push(request);
          return respond(request);
        }
      }
    }
  };
}
function writeRequest(path, headers = {}, body = '{"fixture":true}') {
  return publicRequest(path, {
    method: "POST",
    body,
    headers: {
      "Content-Type": "application/json",
      Origin: SITE,
      Cookie: "private=fixture",
      Authorization: "Bearer ignored",
      "CF-Connecting-IP": "203.0.113.2",
      "X-Forwarded-For": "203.0.113.3",
      ...headers
    }
  });
}

test("public API analytics: exact four POST paths, original body and origin, trusted IP only and one dispatch", async () => {
  const fixture = publicFixture();
  for (const path of analytics) {
    const response = await handlePublicApiCandidate(writeRequest(path), fixture.env, trustedIp);
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { recorded: true });
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(response.headers.get("retry-after"), "60");
    assert.equal(response.headers.get("x-rcat-request-id"), "fixture-id");
    const sent = fixture.calls.at(-1);
    assert.equal(sent.url, EXPECTED_ORIGIN + "/api/public/" + path);
    assert.equal(sent.method, "POST");
    assert.equal(sent.redirect, "manual");
    assert.deepEqual(
      [...sent.headers],
      [
        ["accept", "application/json"],
        ["cf-connecting-ip", trustedIp],
        ["content-type", "application/json"],
        ["origin", SITE]
      ]
    );
    assert.deepEqual(await sent.json(), { fixture: true });
  }
  assert.equal(fixture.calls.length, 4);
});

test("public API rejects wrong host, paths, methods, origins, untrusted IP, and oversized payload before dispatch", async () => {
  const fixture = publicFixture();
  for (const [request, status, ip = trustedIp] of [
    [new Request("https://attacker.invalid/api/public/site-view", { method: "POST" }), 404],
    [writeRequest("admin"), 404],
    [writeRequest("content/%2Fadmin"), 404],
    [writeRequest("site-view?_rcatPath=admin"), 404],
    [writeRequest("site-view?other=1"), 404],
    [writeRequest("home"), 405],
    [publicRequest("site-view"), 405],
    [writeRequest("presence", { Origin: "https://attacker.invalid" }), 403],
    [writeRequest("content-view", { "Content-Type": "text/plain" }), 415],
    [writeRequest("site-view"), 503, ""],
    [writeRequest("site-view"), 503, "203.0.113.2, 203.0.113.3"],
    [writeRequest("site-view", {}, "x".repeat(16385)), 413],
    [writeRequest("presence", { "Content-Length": "99999" }), 413]
  ]) {
    const response = await handlePublicApiCandidate(request, fixture.env, ip);
    assert.equal(response.status, status, request.url);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  assert.equal(fixture.calls.length, 0);
  const unavailable = await handlePublicApiCandidate(writeRequest("site-view"), {}, trustedIp);
  assert.equal(unavailable.status, 503);
});

test("public API GET/HEAD/OPTIONS use canonical reads without credentials and keep no-store", async () => {
  const fixture = publicFixture(() => Response.json({ data: "fixture" }));
  for (const method of ["GET", "HEAD", "OPTIONS"]) {
    const response = await handlePublicApiCandidate(
      publicRequest("organization/%E0%B8%9D%E0%B9%88%E0%B8%B2%E0%B8%A2?view=index", {
        method,
        headers: { Cookie: "private", Authorization: "Bearer ignored", "X-Forwarded-For": "spoof", Origin: SITE }
      }),
      fixture.env
    );
    assert.equal(response.status, method === "OPTIONS" ? 204 : 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(await response.text(), method === "GET" ? '{"data":"fixture"}' : "");
  }
  assert.equal(fixture.calls.length, 2);
  for (const request of fixture.calls) {
    assert.equal(request.method, "GET");
    assert.deepEqual([...request.headers], [["accept", "application/json"]]);
  }
});

test("browser public content aliases resolve once without exposing redirects or credentials", async () => {
  for (const method of ["GET", "HEAD"]) {
    const fixture = publicFixture((request) =>
      new URL(request.url).pathname.endsWith("/old-news")
        ? new Response(null, { status: 308, headers: { Location: "/api/public/content/new-news" } })
        : Response.json({ item: { slug: "new-news" } })
    );
    const response = await handlePublicApiCandidate(
      publicRequest("content/old-news", { method, headers: { Cookie: "private", Authorization: "Bearer ignored" } }),
      fixture.env
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("location"), null);
    assert.equal(await response.text(), method === "HEAD" ? "" : '{"item":{"slug":"new-news"}}');
    assert.equal(fixture.calls.length, 2);
    for (const sent of fixture.calls) {
      assert.equal(sent.method, "GET");
      assert.equal(sent.redirect, "manual");
      assert.deepEqual([...sent.headers], [["accept", "application/json"]]);
    }
  }

  for (const location of ["https://attacker.invalid", "/api/admin/users", "/api/public/content/old-news"]) {
    const fixture = publicFixture(() => new Response(null, { status: 308, headers: { Location: location } }));
    const response = await handlePublicApiCandidate(publicRequest("content/old-news"), fixture.env);
    assert.equal(response.status, 502);
    assert.equal(response.headers.get("location"), null);
    assert.equal(fixture.calls.length, 1);
  }
  const chain = publicFixture(
    () =>
      new Response(null, {
        status: 308,
        headers: { Location: "/api/public/content/new-news" }
      })
  );
  assert.equal((await handlePublicApiCandidate(publicRequest("content/old-news"), chain.env)).status, 502);
  assert.equal(chain.calls.length, 2);
});

test("public API preserves canonical rate-limit failures and never retries redirect or uncertain writes", async () => {
  for (const [respond, status] of [
    [() => Response.json({ error: "rate limited" }, { status: 429, headers: { "Retry-After": "60" } }), 429],
    [() => new Response(null, { status: 307, headers: { Location: "https://attacker.invalid" } }), 502],
    [
      () => {
        throw new Error("response lost after write");
      },
      502
    ],
    [() => new Response("non-json", { status: 200 }), 502]
  ]) {
    const fixture = publicFixture(respond);
    const response = await handlePublicApiCandidate(writeRequest("site-view"), fixture.env, trustedIp);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("location"), null);
    assert.equal(fixture.calls.length, 1);
  }
});

test("E-Service status is a public read only, using the existing canonical binding", async () => {
  const f = publicFixture(() => Response.json({ checkedAt: 123, statuses: {} }));
  const result = await handlePublicApiCandidate(publicRequest("eservice-status"), f.env, trustedIp);
  assert.equal(result.status, 200);
  assert.equal(f.calls[0].url, EXPECTED_ORIGIN + ESERVICE_STATUS_PATH);
  assert.equal(f.calls[0].method, "GET");
  assert.equal((await handlePublicApiCandidate(writeRequest("eservice-status"), f.env, trustedIp)).status, 405);
  assert.equal(f.calls.length, 1);
});

test("SSR diagnostic distinguishes application count, per-snapshot and aggregate byte budget", async () => {
  for (const [size, count, expected] of [
    [1, 17, "ssr-read-count"],
    [2_200_000, 1, "ssr-snapshot-bytes"],
    [1_800_000, 5, "ssr-total-bytes"]
  ]) {
    const limits = [];
    const read = createSsrPublicReadTransport(
      { fetch: async () => Response.json({ padding: "x".repeat(size) }) },
      signal,
      (limit) => limits.push(limit)
    );
    for (let i = 0; i < count - 1; i++) await (await read("/api/public/home", signal)).json();
    await assert.rejects(async () => (await read("/api/public/home", signal)).json(), /budget exceeded/);
    assert.deepEqual(limits, [expected]);
  }
});
