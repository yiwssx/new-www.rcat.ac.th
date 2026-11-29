import assert from "node:assert/strict";
import test from "node:test";
import sitemap, { resetSitemapRuntimeCacheForTests } from "../../api/sitemap.mjs";
import { createStaticSitemapXml } from "../../server/publicSitemap/core.mjs";
import { handleSitemapCandidate } from "./sitemap-candidate.mjs";

const SITE = "https://www.rcat.ac.th";
const API = "https://rcat-public-api-preview.rcat-digital.workers.dev";
const PATH = `${SITE}/sitemap.xml`;
const HEADERS = {
  Cookie: "session=fixture-private",
  Authorization: "Bearer fixture-only",
  "X-Forwarded-Host": "attacker.invalid",
  "X-Forwarded-Proto": "http",
  "X-Privileged-Header": "fixture-only"
};

function snapshot(url, suffix = "") {
  const kind = url.searchParams.get("kind");
  if (url.pathname === "/api/public/organization") {
    assert.equal(url.search, "?view=index");
    return { items: [{ slug: "ฝ่ายวิชาการ" }, { slug: "../private" }] };
  }
  if (kind === "announcements") {
    const page = Number(url.searchParams.get("pagesPage"));
    assert.equal(url.searchParams.get("pagesPageSize"), "100");
    return {
      items: [{ slug: `announcement${suffix}`, status: "published" }],
      pageItems: [{ slug: `page-${page}${suffix}`, status: "published" }],
      pageItemsPagination: { page, totalPages: 2 }
    };
  }
  assert.ok(kind === "news" || kind === "blog");
  return {
    items: [
      { slug: `${kind}-published${suffix}`, status: "published" },
      { slug: "draft", status: "draft" },
      { slug: "external", status: "published", canonicalUrl: "https://publisher.example/article" },
      { slug: "not-a-content-route", type: "organization", status: "published" }
    ]
  };
}

function createBinding(transform = (url) => Response.json(snapshot(url))) {
  const calls = [];
  const env = {
    PUBLIC_API: {
      async fetch(request) {
        assert.ok(request instanceof Request);
        const url = new URL(request.url);
        assert.equal(url.origin, API);
        assert.equal(request.method, "GET");
        assert.equal(request.redirect, "manual");
        assert.deepEqual([...request.headers], [["accept", "application/json"]]);
        calls.push(url);
        return transform(url);
      }
    }
  };
  return { calls, env };
}

function createVercelRecorder() {
  const headers = new Headers();
  return {
    headers,
    statusCode: 0,
    body: "",
    setHeader: (name, value) => headers.set(name, value),
    status(code) {
      this.statusCode = code;
      return this;
    },
    end(body = "") {
      this.body = body;
    }
  };
}

async function assertFallback(response) {
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-rcat-sitemap-mode"), "static-fallback");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(await response.text(), createStaticSitemapXml(SITE));
}

test("Vercel and offline Cloudflare candidate emit identical canonical XML from the same fixtures", async () => {
  const { env, calls } = createBinding();
  const originalFetch = globalThis.fetch;
  const originalSite = process.env.PUBLIC_SITE_URL;
  const originalApi = process.env.CLOUDFLARE_PUBLIC_API_URL;
  try {
    resetSitemapRuntimeCacheForTests();
    process.env.PUBLIC_SITE_URL = SITE;
    process.env.CLOUDFLARE_PUBLIC_API_URL = API;
    globalThis.fetch = async (url) => Response.json(snapshot(new URL(url)));
    const vercel = createVercelRecorder();
    await sitemap({ method: "GET", headers: {} }, vercel);
    // Do not permit a network fallback/credential forwarding by the candidate.
    globalThis.fetch = async () => {
      assert.fail("Candidate used global fetch");
    };
    const cloudflare = await handleSitemapCandidate(new Request(`${PATH}?injected=ignore`, { headers: HEADERS }), env);
    const xml = await cloudflare.text();
    assert.equal(vercel.statusCode, 200);
    assert.equal(cloudflare.status, 200);
    assert.equal(cloudflare.headers.get("x-rcat-sitemap-mode"), "live");
    assert.equal(cloudflare.headers.get("content-type"), "application/xml; charset=utf-8");
    assert.equal(cloudflare.headers.get("x-content-type-options"), "nosniff");
    assert.equal(cloudflare.headers.get("cache-control"), "no-store");
    assert.equal(xml, vercel.body);
    assert.match(xml, /\/content\/page-2/);
    assert.match(xml, /\/content\/news-published/);
    assert.doesNotMatch(
      xml,
      /draft|attacker\.invalid|\/search|\/admin|publisher\.example|not-a-content-route|\/private/
    );
    assert.equal(calls.length, 5);
    assert.ok(calls.every((url) => !url.searchParams.has("injected")));
    // Vercel retains its existing memory-cache semantics; the candidate never imports them.
    const cached = createVercelRecorder();
    await sitemap({ method: "GET", headers: {} }, cached);
    assert.equal(cached.headers.get("x-rcat-sitemap-mode"), "memory-cache");
    assert.equal(cached.body, xml);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalSite === undefined) delete process.env.PUBLIC_SITE_URL;
    else process.env.PUBLIC_SITE_URL = originalSite;
    if (originalApi === undefined) delete process.env.CLOUDFLARE_PUBLIC_API_URL;
    else process.env.CLOUDFLARE_PUBLIC_API_URL = originalApi;
    resetSitemapRuntimeCacheForTests();
  }
});

test("HEAD has XML metadata without a response body; noncanonical hosts, paths and write methods never read upstream", async () => {
  const { env, calls } = createBinding();
  const head = await handleSitemapCandidate(new Request(PATH, { method: "HEAD" }), env);
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("x-rcat-sitemap-mode"), "live");
  assert.equal(head.body, null);
  const before = calls.length;
  for (const url of [
    "https://rcat-web-standby.rcat-digital.workers.dev/sitemap.xml",
    "https://attacker.invalid/sitemap.xml",
    `${SITE}/api/sitemap`,
    `${SITE}/admin`
  ]) {
    const response = await handleSitemapCandidate(new Request(url, { headers: HEADERS }), env);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
  }
  for (const method of ["POST", "PUT", "DELETE", "PATCH", "OPTIONS"]) {
    const response = await handleSitemapCandidate(new Request(PATH, { method }), env);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "GET, HEAD");
  }
  assert.equal(calls.length, before);
});

test("missing or failed binding degrades without partial XML, redirect or cookie forwarding", async () => {
  await assertFallback(await handleSitemapCandidate(new Request(PATH), {}));
  for (const failedResponse of [
    () => new Response("downstream unavailable", { status: 503 }),
    () => new Response("", { status: 302, headers: { Location: "https://attacker.invalid/" } }),
    () => new Response("<html>fake JSON</html>", { headers: { "Content-Type": "text/html" } }),
    () => new Response("{broken", { headers: { "Content-Type": "application/json" } }),
    () => Response.json({ error: "blocked", items: [] }),
    () => Response.json({ items: "not-an-array" }),
    () => {
      throw new Error("transport error");
    }
  ]) {
    const { env } = createBinding((url) =>
      url.searchParams.get("kind") === "news"
        ? failedResponse()
        : Response.json(snapshot(url), { headers: { "Set-Cookie": "not-forwarded=1" } })
    );
    const response = await handleSitemapCandidate(new Request(PATH), env);
    assert.equal(response.headers.has("set-cookie"), false);
    assert.equal(response.headers.has("location"), false);
    await assertFallback(response);
  }
});

test("oversized or invalid pagination fails closed before requesting a second page", async () => {
  for (const pagination of [
    { page: 1, totalPages: 10000 },
    { page: 1, totalPages: 2.5 },
    { page: 2, totalPages: 2 },
    { page: 1, totalPages: "2" }
  ]) {
    const { env, calls } = createBinding((url) => {
      const data = snapshot(url);
      if (url.searchParams.get("kind") === "announcements") data.pageItemsPagination = pagination;
      return Response.json(data);
    });
    await assertFallback(await handleSitemapCandidate(new Request(PATH), env));
    assert.equal(calls.length, 4);
  }
});

test("pagination drift degrades rather than publishing an incomplete live result", async () => {
  const { env, calls } = createBinding((url) => {
    const data = snapshot(url);
    if (url.searchParams.get("pagesPage") === "2") data.pageItemsPagination.totalPages = 3;
    return Response.json(data);
  });
  await assertFallback(await handleSitemapCandidate(new Request(PATH), env));
  assert.equal(calls.length, 5);
});

test("real streamed byte limit rejects oversized data regardless of declared Content-Length", async () => {
  let canceled = false;
  const body = new ReadableStream({
    pull(controller) {
      controller.enqueue(new Uint8Array(1024 * 1024));
    },
    cancel() {
      canceled = true;
    }
  });
  const { env } = createBinding((url) =>
    url.searchParams.get("kind") === "news"
      ? new Response(body, { headers: { "Content-Type": "application/json", "Content-Length": "1" } })
      : Response.json(snapshot(url))
  );
  await assertFallback(await handleSitemapCandidate(new Request(PATH), env));
  assert.equal(canceled, true);
});

test("aggregate byte budget rejects many individually bounded snapshots", async () => {
  const { env } = createBinding((url) => Response.json({ ...snapshot(url), padding: "x".repeat(1_800_000) }));
  await assertFallback(await handleSitemapCandidate(new Request(PATH), env));
});

test("concurrent requests keep binding, XML and byte-budget state isolated", async () => {
  const left = createBinding((url) => Response.json(snapshot(url, "-left")));
  const right = createBinding((url) => Response.json(snapshot(url, "-right")));
  const [a, b] = await Promise.all([
    handleSitemapCandidate(new Request(PATH), left.env),
    handleSitemapCandidate(new Request(PATH), right.env)
  ]);
  assert.equal(a.headers.get("x-rcat-sitemap-mode"), "live");
  assert.equal(b.headers.get("x-rcat-sitemap-mode"), "live");
  const [aXml, bXml] = await Promise.all([a.text(), b.text()]);
  assert.match(aXml, /news-published-left/);
  assert.doesNotMatch(aXml, /news-published-right/);
  assert.match(bXml, /news-published-right/);
  assert.doesNotMatch(bXml, /news-published-left/);
  assert.equal(left.calls.length, 5);
  assert.equal(right.calls.length, 5);
});
