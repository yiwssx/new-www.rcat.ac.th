import assert from "node:assert/strict";
import test from "node:test";
import { createSsrPublicReadTransport } from "./ssr-transport.ts";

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
