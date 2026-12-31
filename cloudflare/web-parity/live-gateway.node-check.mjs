import test from "node:test";
import assert from "node:assert/strict";
import { createPublicFailover, publicFailoverKind } from "./automatic-public-failover.mjs";
import { handleLiveGateway } from "./live-gateway.mjs";

const HOST = "https://www.rcat.ac.th";
const SECRET = "synthetic-fixture-not-a-real-secret".repeat(2);
const request = (url, options = {}, cf = {}) => {
  const r = new Request(url, { ...options, headers: { "CF-Connecting-IP": "192.0.2.17", ...options.headers } });
  Object.defineProperty(r, "cf", { value: cf });
  return r;
};

test("Thai permalink admission uses decoded length and retains the bounded request contract", () => {
  for (const length of [17, 18, 32, 160]) {
    const segment = encodeURIComponent("ก".repeat(length));
    assert.equal(publicFailoverKind(request(HOST + "/" + segment)), "document");
    assert.equal(publicFailoverKind(request(HOST + "/content/" + segment)), "document");
    assert.equal(publicFailoverKind(request(HOST + "/api/public/content/" + segment)), "api");
  }
  const tooLong = encodeURIComponent("ก".repeat(161));
  for (const path of [
    "/" + tooLong,
    "/content/" + tooLong,
    "/api/public/content/" + tooLong,
    "/%E0%A1",
    "/a%2Fb",
    "/a%5Cb",
    "/a%252Fb",
    "/%61dmin",
    "/%69p",
    "/news?q=" + "a".repeat(4096)
  ]) {
    assert.equal(publicFailoverKind(request(HOST + path)), null);
  }
});

test("live identity preserves exact host and health without credentials or visitor IP", async () => {
  const env = { PARITY_MODE: "primary", PARITY_INGRESS_SECRET: SECRET, PARITY: { fetch: () => assert.fail() } };
  const data = await (await handleLiveGateway(request(HOST + "/_rcat/saas-health"), env)).json();
  assert.deepEqual(data, { service: "rcat-saas-gateway", configured: true, mode: "primary", trustedIngress: true });
  assert.equal(JSON.stringify(data).includes(SECRET), false);
  assert.equal(JSON.stringify(data).includes("192.0.2.17"), false);
  const bad = await handleLiveGateway(request("https://rcat-saas-gateway.rcat-digital.workers.dev/news"), env);
  assert.equal(bad.status, 503);
  assert.equal(bad.headers.get("x-rcat-gateway"), "wrong-hostname");
  const foreign = await handleLiveGateway(request("https://pos.rcat.ac.th/_rcat/saas-health"), env);
  assert.equal(foreign.status, 503);
});

test("production primary uses pinned Vercel once and standby uses only private binding with genuine edge IP", async () => {
  const calls = [];
  const env = {
    PARITY_MODE: "primary",
    PARITY_INGRESS_SECRET: SECRET,
    PARITY: {
      async fetch(r) {
        calls.push("standby");
        assert.equal(r.headers.get("X-RCAT-Parity-Ingress"), SECRET);
        assert.equal(r.headers.get("X-RCAT-Parity-Client-IP"), "192.0.2.17");
        assert.equal(r.headers.get("X-Forwarded-For"), null);
        assert.equal(await r.text(), "fixture");
        return new Response(null, { status: 409 });
      }
    }
  };
  const options = {
    async fetchOrigin(r) {
      calls.push("primary");
      assert.equal(new URL(r.url).hostname, "new-wwwrcatacth-rcat-it-dev-team.vercel.app");
      assert.equal(r.headers.get("X-RCAT-Parity-Ingress"), null);
      return new Response(null, { status: 401 });
    }
  };
  const make = (cf = {}) =>
    request(
      HOST + "/api/admin-proxy",
      {
        method: "POST",
        body: "fixture",
        headers: {
          "X-RCAT-Parity-Ingress": "forged",
          "X-RCAT-Parity-Client-IP": "198.51.100.1",
          "X-Forwarded-For": "198.51.100.2",
          "X-RCAT-Failover": "standby"
        }
      },
      cf
    );
  assert.equal((await handleLiveGateway(make(), env, options)).status, 401);
  env.PARITY_MODE = "standby";
  assert.equal((await handleLiveGateway(make(), env, options)).status, 409);
  const denied = await handleLiveGateway(make({ worker: { name: "other" } }), env, options);
  assert.equal(denied.status, 503);
  assert.equal(denied.headers.get("x-rcat-gateway"), "standby-ingress-rejected");
  env.PARITY_MODE = "primary";
  assert.equal((await handleLiveGateway(make(), env, options)).status, 401);
  assert.deepEqual(calls, ["primary", "standby", "primary"]);
});

test("health and standby unconfigured failures are classified without leaking credentials", async () => {
  const env = { PARITY_MODE: "standby", PARITY_INGRESS_SECRET: SECRET };
  const health = await handleLiveGateway(request(HOST + "/_rcat/saas-health"), env);
  assert.equal(health.status, 503);
  assert.equal(health.headers.get("x-rcat-gateway"), "runtime-unconfigured");
  const fail = await handleLiveGateway(request(HOST + "/news"), env, { fetchOrigin: () => assert.fail() });
  assert.equal(fail.status, 503);
  assert.equal(fail.headers.get("x-rcat-gateway"), "runtime-unconfigured");
  assert.equal((await fail.text()).includes(SECRET), false);
});

function setupAuto({ timeout = 30, status = 200, marker = "", standbyStatus = 200 } = {}) {
  let now = 100;
  let primaryStatus = status;
  let primaryMarker = marker;
  let backupStatus = standbyStatus;
  const calls = [];
  const state = {
    calls,
    advance: (ms) => (now += ms),
    primary: (status, marker = "") => {
      primaryStatus = status;
      primaryMarker = marker;
    },
    standby: (status) => {
      backupStatus = status;
    }
  };
  const automatic = createPublicFailover({ now: () => now, cooldown: 100, timeout });
  const env = {
    PARITY_MODE: "auto",
    PARITY_INGRESS_SECRET: SECRET,
    PARITY: {
      async fetch(r) {
        calls.push("standby");
        assert.equal(r.headers.get("Cookie"), null);
        assert.equal(r.headers.get("Authorization"), null);
        assert.equal(r.headers.get("X-RCAT-Parity-Ingress"), SECRET);
        assert.equal(r.headers.get("X-RCAT-Parity-Client-IP"), "192.0.2.17");
        return new Response(null, {
          status: backupStatus,
          headers: {
            "Content-Type": r.url.includes("/api/public/")
              ? "application/json"
              : r.url.includes("/assets/")
                ? "text/javascript"
                : "text/html",
            "Set-Cookie": "must-not-propagate=1",
            "X-RCAT-SSR-Mode": "candidate"
          }
        });
      }
    }
  };
  const options = {
    automatic,
    async fetchOrigin(r, { signal }) {
      calls.push("primary");
      if (primaryStatus === "network") throw new Error("offline");
      if (primaryStatus === "timeout")
        await new Promise((resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
          setTimeout(resolve, 1000);
        });
      return new Response(null, { status: primaryStatus, headers: { "X-Vercel-Error": primaryMarker } });
    }
  };
  state.run = (path, opt, cf) => handleLiveGateway(request(HOST + path, opt, cf), env, options);
  return state;
}

test("auto routes only public canonical reads and candidate ingress strips credentials", async () => {
  const f = setupAuto({ status: 503, marker: "DEPLOYMENT_PAUSED" });
  const home = await f.run("/", { headers: { Cookie: "session=private", "X-RCAT-Parity-Ingress": "spoof" } });
  assert.equal(home.status, 200);
  assert.equal(home.headers.get("X-RCAT-Failover"), "primary-503");
  assert.equal(home.headers.get("Set-Cookie"), null);
  assert.equal(home.headers.get("Cache-Control"), "no-store");
  assert.equal((await f.run("/api/public/shell")).headers.get("X-RCAT-Failover"), "circuit-open");
  assert.equal((await f.run("/api/public/eservice-status")).headers.get("X-RCAT-Failover"), "circuit-open");
  assert.equal((await f.run("/_rcat/saas-health")).status, 200);
  assert.deepEqual(f.calls, ["primary", "standby", "standby", "standby"]);
});

test("auto never replays protected routes, auth-bearing requests, mutations or rewrite markers even when circuit is open", async () => {
  const f = setupAuto({ status: 503, marker: "DEPLOYMENT_PAUSED" });
  await f.run("/");
  f.calls.length = 0;
  const denied = [
    ["/admin"],
    ["/login"],
    ["/activate-account"],
    ["/reset-password"],
    ["/api/cms-auth/session"],
    ["/api/admin-proxy"],
    ["/api/apps-script-proxy"],
    ["/api/complaint"],
    ["/complaint", { method: "POST", body: "{}" }],
    ["/api/public/site-view", { method: "POST", body: "{}" }],
    ["/api/public/presence"],
    ["/api/public/eservice-status", { method: "POST", body: "{}" }],
    ["/api/public/eservice-status", { headers: { Authorization: "Bearer private" } }],
    ["/api/public/eservice-status", { headers: { Origin: "https://external.example" } }],
    ["/api/public/shell", { headers: { Origin: "https://external.example" } }],
    ["/news", { headers: { Authorization: "Bearer private" } }],
    ["/news?_rcatPath=/admin"],
    ["/news?_vercel_share=private"],
    ["/%61dmin"],
    ["/api/public/content/%2Fadmin"],
    ["/content/%5Cadmin"],
    ["/news", { method: "POST", body: "{}" }],
    ["/assets/file.js", { headers: { Range: "bytes=0-1" } }]
  ];
  for (const [path, opt] of denied) {
    assert.equal(publicFailoverKind(new Request(HOST + path, opt)), null, path);
    assert.equal((await f.run(path, opt)).status, 503, path);
  }
  assert.deepEqual(
    f.calls,
    denied.map(() => "primary")
  );
});

test("auto recognizes only explicit provider disabled 402 and preserves normal status/authorization/rate limits", async () => {
  for (const status of [400, 401, 402, 403, 404, 429, 500]) {
    const f = setupAuto({ status });
    assert.equal((await f.run("/news")).status, status);
    assert.deepEqual(f.calls, ["primary"]);
  }
  const f = setupAuto({ status: 402, marker: "DEPLOYMENT_DISABLED" });
  assert.equal((await f.run("/news")).headers.get("X-RCAT-Failover"), "primary-402");
  assert.equal((await f.run("/documents")).headers.get("X-RCAT-Failover"), "circuit-open");
});

test("network/timeout and 502/503/504 recover; circuit only opens for home/global pause; next healthy request returns to primary", async () => {
  for (const status of [502, 503, 504, "network", "timeout"]) {
    const f = setupAuto({ status });
    const first = await f.run("/");
    assert.equal(first.status, 200);
    assert.ok(first.headers.get("X-RCAT-Failover"));
    f.primary(200);
    assert.equal((await f.run("/news")).headers.get("X-RCAT-Failover"), "circuit-open");
    f.advance(101);
    assert.equal((await f.run("/news")).headers.get("X-RCAT-Failover"), null);
    assert.equal((await f.run("/documents")).headers.get("X-RCAT-Failover"), null);
    assert.deepEqual(f.calls, ["primary", "standby", "standby", "primary", "primary"]);
  }
  const f = setupAuto({ status: 503 });
  await f.run("/news");
  f.primary(200);
  assert.equal((await f.run("/documents")).headers.get("X-RCAT-Failover"), null);
});

test("standby failure preserves primary error; hashed standby asset can load on failback but ordinary 404 cannot", async () => {
  const f = setupAuto({ status: 503, standbyStatus: 503 });
  assert.equal((await f.run("/news")).status, 503);
  f.primary(404);
  f.standby(200);
  assert.equal((await f.run("/assets/index-AbCd1234.js")).headers.get("X-RCAT-Failover"), "asset-miss");
  assert.equal((await f.run("/news")).status, 404);
  assert.equal((await f.run("/assets/not-hashed.js")).status, 404);
  f.standby(404);
  assert.equal((await f.run("/assets/index-AbCd1234.js")).status, 404);
});

test("when trusted ingress is unavailable auto cannot route to private binding", async () => {
  const f = setupAuto({ status: 503 });
  assert.equal((await f.run("/news", {}, { worker: { name: "other" } })).status, 503);
  assert.deepEqual(f.calls, ["primary"]);
});

test("failed standby allows an early primary re-probe instead of masking recovery", async () => {
  const f = setupAuto({ status: 503, marker: "DEPLOYMENT_PAUSED" });
  await f.run("/");
  f.primary(200);
  f.standby(503);
  assert.equal((await f.run("/news")).status, 503);
  assert.equal((await f.run("/documents")).status, 200);
  assert.deepEqual(f.calls, ["primary", "standby", "standby", "primary"]);
});

test("primary generated Vercel noindex is removed only from canonical public SSR reads", async () => {
  const env = { PARITY_MODE: "auto", PARITY_INGRESS_SECRET: SECRET, PARITY: { fetch: () => assert.fail() } };
  const automatic = createPublicFailover();
  for (const mode of ["auto", "primary"]) {
    env.PARITY_MODE = mode;
    for (const path of [
      "/",
      "/news?page=2",
      "/announcements",
      "/content/rcat-data-part1",
      "/organization/ฝ่ายวิชาการ"
    ]) {
      for (const method of ["GET", "HEAD"]) {
        const response = await handleLiveGateway(request(HOST + path, { method }), env, {
          automatic,
          async fetchOrigin(r) {
            assert.equal(r.method, method);
            assert.equal(new URL(r.url).hostname, "new-wwwrcatacth-rcat-it-dev-team.vercel.app");
            const headers = {
              "Content-Type": "text/html; charset=UTF-8",
              "X-Robots-Tag": "noindex",
              "Cache-Control": "public, max-age=0, must-revalidate",
              "X-RCAT-Security-Baseline": "p6b-enforced-v1"
            };
            return new Response(method === "HEAD" ? null : "<html data-rcat-ssr='true'>RCAT</html>", {
              status: 200,
              headers
            });
          }
        });
        assert.equal(response.status, 200, mode + " " + path);
        assert.equal(response.headers.get("X-Robots-Tag"), null, method + " " + path);
        assert.equal(response.headers.get("Cache-Control"), "public, max-age=0, must-revalidate");
        assert.equal(response.headers.get("X-RCAT-Security-Baseline"), "p6b-enforced-v1");
        assert.equal(await response.text(), method === "HEAD" ? "" : "<html data-rcat-ssr='true'>RCAT</html>");
      }
    }
  }
});

test("noindex normalization does not permit private, noncanonical, error, or other crawler directives", async () => {
  const env = { PARITY_MODE: "primary", PARITY_INGRESS_SECRET: SECRET, PARITY: { fetch: () => assert.fail() } };
  const cases = [
    ...[
      "/search",
      "/complaint",
      "/admin",
      "/admin/users",
      "/login",
      "/activate-account",
      "/reset-password",
      "/api/public/home",
      "/robots.txt",
      "/sitemap.xml",
      "/rcat-release.json",
      "/assets/file.js",
      "/legacy-slug",
      "/index",
      "/content/%2Fadmin",
      "/content/a/b",
      "/news?_rcatPath=/admin",
      "/news?_vercel_share=x"
    ].map((path) => ({ path })),
    { path: "/news", method: "POST" },
    { path: "/news", requestHeaders: { Authorization: "Bearer fixture" } },
    { path: "/news", requestHeaders: { Range: "bytes=0-10" } },
    { path: "/news", status: 206 },
    { path: "/news", status: 301 },
    { path: "/news", status: 404 },
    { path: "/news", status: 503 },
    { path: "/news", media: "application/json" },
    { path: "/news", robots: "noindex, follow" },
    { path: "/news", robots: "noindex, nofollow" },
    { path: "/news", robots: "googlebot: noindex" },
    { path: "/news", robots: "noindex, nosnippet" },
    { path: "/news", extra: { "X-Vercel-Error": "DEPLOYMENT_PAUSED" } },
    { path: "/news", extra: { "X-RCAT-Failover": "primary-503" } }
  ];
  for (const c of cases) {
    const robots = c.robots ?? "noindex";
    const response = await handleLiveGateway(
      request(HOST + c.path, { method: c.method, headers: c.requestHeaders }),
      env,
      {
        async fetchOrigin() {
          return new Response("fixture", {
            status: c.status ?? 200,
            headers: { "Content-Type": c.media ?? "text/html", "X-Robots-Tag": robots, ...c.extra }
          });
        }
      }
    );
    assert.equal(response.status, c.status ?? 200, c.path);
    assert.equal(response.headers.get("X-Robots-Tag"), robots, JSON.stringify(c));
  }
});

test("standby response and automatic failover retain the origin's own indexing directives", async () => {
  const env = {
    PARITY_MODE: "standby",
    PARITY_INGRESS_SECRET: SECRET,
    PARITY: {
      async fetch() {
        return new Response("candidate", { headers: { "Content-Type": "text/html", "X-Robots-Tag": "noindex" } });
      }
    }
  };
  const r = request(HOST + "/news");
  const standby = await handleLiveGateway(r, env, { fetchOrigin: () => assert.fail() });
  assert.equal(standby.headers.get("X-Robots-Tag"), "noindex");
  env.PARITY_MODE = "auto";
  const fallback = await handleLiveGateway(r, env, {
    automatic: createPublicFailover(),
    fetchOrigin: async () => new Response(null, { status: 503, headers: { "X-Robots-Tag": "noindex, nofollow" } })
  });
  assert.equal(fallback.headers.get("X-RCAT-Failover"), "primary-503");
  assert.equal(fallback.headers.get("X-Robots-Tag"), "noindex");
});

test("canonical primary sitemap removes only the alias bare noindex and preserves XML bytes and cache headers", async () => {
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>';
  for (const mode of ["auto", "primary"]) {
    for (const method of ["GET", "HEAD"]) {
      for (const sitemapMode of ["live", "memory-cache", "last-known-good", "static-fallback"]) {
        const response = await handleLiveGateway(
          request(HOST + "/sitemap.xml", { method }),
          { PARITY_MODE: mode },
          {
            automatic: createPublicFailover(),
            async fetchOrigin(r) {
              assert.equal(r.method, method);
              assert.equal(new URL(r.url).pathname, "/sitemap.xml");
              return new Response(method === "HEAD" ? null : xml, {
                headers: {
                  "Content-Type": "application/xml; charset=utf-8",
                  "X-RCAT-Sitemap-Mode": sitemapMode,
                  "X-Robots-Tag": "noindex",
                  "Cache-Control": "public, max-age=0, must-revalidate",
                  "X-Content-Type-Options": "nosniff"
                }
              });
            }
          }
        );
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("X-Robots-Tag"), null);
        assert.equal(response.headers.get("X-RCAT-Sitemap-Mode"), sitemapMode);
        assert.equal(response.headers.get("Cache-Control"), "public, max-age=0, must-revalidate");
        assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
        assert.equal(await response.text(), method === "HEAD" ? "" : xml);
      }
    }
  }
});

test("sitemap normalization retains noindex on all noncanonical, protected, error and other directive responses", async () => {
  const cases = [
    { path: "/api/sitemap" },
    { path: "/robots.txt" },
    { path: "/sitemap.xml?foo=bar" },
    { path: "/sitemap.xml?_rcatPath=/admin" },
    { path: "/sitemap.xml?_vercel_share=x" },
    { method: "POST" },
    { requestHeaders: { Authorization: "Bearer fixture" } },
    { requestHeaders: { Range: "bytes=0-10" } },
    { status: 206 },
    { status: 301 },
    { status: 404 },
    { status: 503 },
    { responseHeaders: { "Content-Type": "text/html" } },
    { responseHeaders: { "X-RCAT-Sitemap-Mode": "unknown" } },
    { responseHeaders: { "X-RCAT-Sitemap-Mode": "" } },
    { responseHeaders: { "X-Robots-Tag": "noindex, nofollow" } },
    { responseHeaders: { "X-Robots-Tag": "googlebot: noindex" } },
    { responseHeaders: { "X-Vercel-Error": "DEPLOYMENT_PAUSED" } },
    { responseHeaders: { "X-RCAT-Gateway": "fixture" } },
    { responseHeaders: { "X-RCAT-Failover": "primary-503" } },
    { responseHeaders: { "Set-Cookie": "fixture=value" } }
  ];
  for (const c of cases) {
    const responseHeaders = {
      "Content-Type": "application/xml",
      "X-RCAT-Sitemap-Mode": "live",
      "X-Robots-Tag": "noindex",
      ...c.responseHeaders
    };
    const response = await handleLiveGateway(
      request(HOST + (c.path ?? "/sitemap.xml"), { method: c.method, headers: c.requestHeaders }),
      { PARITY_MODE: "primary" },
      {
        fetchOrigin: async () => new Response("fixture", { status: c.status ?? 200, headers: responseHeaders })
      }
    );
    assert.equal(response.status, c.status ?? 200);
    assert.equal(response.headers.get("X-Robots-Tag"), responseHeaders["X-Robots-Tag"], JSON.stringify(c));
  }
});

test("standby and automatic sitemap fallback retain origin noindex", async () => {
  const env = {
    PARITY_MODE: "standby",
    PARITY_INGRESS_SECRET: SECRET,
    PARITY: {
      async fetch() {
        return new Response("<urlset/>", {
          headers: { "Content-Type": "application/xml", "X-RCAT-Sitemap-Mode": "live", "X-Robots-Tag": "noindex" }
        });
      }
    }
  };
  const r = request(HOST + "/sitemap.xml");
  const standby = await handleLiveGateway(r, env, { fetchOrigin: () => assert.fail() });
  assert.equal(standby.headers.get("X-Robots-Tag"), "noindex");
  env.PARITY_MODE = "auto";
  const fallback = await handleLiveGateway(r, env, {
    automatic: createPublicFailover(),
    fetchOrigin: async () => new Response(null, { status: 503 })
  });
  assert.equal(fallback.headers.get("X-RCAT-Failover"), "primary-503");
  assert.equal(fallback.headers.get("X-Robots-Tag"), "noindex");
});

test("auto CMS Candidate dispatch retains protected headers and trusted ingress without replay", async () => {
  let primaryReady = false;
  let status = 201;
  let now = 100;
  const calls = [];
  const automatic = createPublicFailover({
    now: () => now,
    cooldown: 100,
    verifyRelease: async () => (primaryReady ? "verified" : "mismatch")
  });
  const env = {
    PARITY_MODE: "auto",
    PARITY_INGRESS_SECRET: SECRET,
    PARITY: {
      async fetch(r) {
        calls.push("standby");
        assert.equal(r.headers.get("X-RCAT-Parity-Ingress"), SECRET);
        assert.equal(r.headers.get("X-RCAT-Parity-Client-IP"), "192.0.2.17");
        assert.equal(r.headers.get("X-Forwarded-For"), null);
        assert.equal(r.headers.get("origin"), HOST);
        assert.equal(r.headers.get("cookie"), "session=fixture");
        assert.equal(r.headers.get("x-rcat-csrf-token"), "csrf-fixture");
        assert.equal(r.headers.get("x-rcat-expected-revision"), "7");
        assert.equal(await r.text(), "fixture");
        return new Response(null, {
          status,
          headers: { "Set-Cookie": "fixture=1; Secure", "Cache-Control": "no-store" }
        });
      }
    }
  };
  const options = {
    automatic,
    async fetchOrigin(r) {
      calls.push("primary");
      assert.equal(new URL(r.url).hostname, "new-wwwrcatacth-rcat-it-dev-team.vercel.app");
      assert.equal(await r.text(), "fixture");
      return new Response(null, { status });
    }
  };
  const make = (cf = {}) =>
    request(
      HOST + "/api/admin-proxy?path=%2Fapi%2Fadmin%2Fcontent",
      {
        method: "POST",
        body: "fixture",
        headers: {
          Origin: HOST,
          Cookie: "session=fixture",
          "X-RCAT-CSRF-Token": "csrf-fixture",
          "X-RCAT-Expected-Revision": "7",
          "X-Forwarded-For": "198.51.100.7",
          "X-RCAT-Parity-Ingress": "forged",
          "X-RCAT-Parity-Client-IP": "198.51.100.8"
        }
      },
      cf
    );
  let result = await handleLiveGateway(make(), env, options);
  assert.equal(result.status, 201);
  assert.equal(result.headers.get("Set-Cookie"), "fixture=1; Secure");
  assert.equal(result.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(calls, ["standby"]);
  status = 502;
  result = await handleLiveGateway(make(), env, options);
  assert.equal(result.status, 502);
  assert.deepEqual(calls, ["standby", "standby"]);
  result = await handleLiveGateway(make({ worker: { name: "untrusted" } }), env, options);
  assert.equal(result.status, 503);
  assert.equal(result.headers.get("x-rcat-gateway"), "standby-ingress-rejected");
  assert.deepEqual(calls, ["standby", "standby"]);
  primaryReady = true;
  now += 101;
  result = await handleLiveGateway(make(), env, options);
  assert.equal(result.status, 502);
  assert.deepEqual(calls, ["standby", "standby", "primary"]);
});

test("complaint document is eligible for read-only fallback", async () => {
  const f = setupAuto({ status: 402, marker: "DEPLOYMENT_DISABLED" });
  for (const method of ["GET", "HEAD"]) {
    assert.equal(publicFailoverKind(new Request(HOST + "/complaint", { method })), "document");
    assert.equal((await f.run("/complaint", { method })).status, 200);
  }
  assert.deepEqual(f.calls, ["primary", "standby", "standby"]);
  assert.equal(
    publicFailoverKind(new Request(HOST + "/complaint", { headers: { Authorization: "Bearer private" } })),
    null
  );
  assert.equal(publicFailoverKind(new Request(HOST + "/complaint?_rcatPath=/admin")), null);
});

test("complaint writes select exactly one witnessed runtime, never replay on errors", async () => {
  let ready = false;
  let now = 100;
  let status = 502;
  const calls = [];
  const probe = [];
  const auto = createPublicFailover({
    now: () => now,
    cooldown: 100,
    verifyRelease: async () => {
      probe.push("read");
      return ready ? "verified" : "mismatch";
    }
  });
  const handlers = {
    primary: async (r) => {
      calls.push("primary");
      assert.equal(await r.text(), "fixture payload");
      throw new Error("ambiguous outcome");
    },
    standby: async (r) => {
      calls.push("standby");
      assert.equal(await r.text(), "fixture payload");
      assert.equal(r.headers.get("Origin"), HOST);
      return new Response(null, { status });
    }
  };
  const make = (path = "/api/complaint", headers = { Origin: HOST }) =>
    new Request(HOST + path, { method: "POST", body: "fixture payload", headers });
  assert.equal(publicFailoverKind(make()), null);
  assert.equal((await auto(make(), handlers)).status, 502);
  assert.deepEqual(calls, ["standby"]);
  status = 200;
  assert.equal((await auto(make(), handlers)).status, 200);
  assert.deepEqual(calls, ["standby", "standby"]);
  assert.deepEqual(probe, ["read"]);
  ready = true;
  now += 101;
  await assert.rejects(() => auto(make(), handlers), /ambiguous outcome/);
  assert.deepEqual(calls, ["standby", "standby", "primary"]);
  for (const invalid of [
    make("/api/complaint?unexpected=1"),
    make("/api/complaint?_rcatComplaintRoute=csp-report"),
    make("/api/complaint", { Origin: "https://external.example" }),
    make("/api/complaint", { Authorization: "Bearer private" }),
    make("/api/complaint", { Range: "bytes=0-1" })
  ]) {
    await assert.rejects(() => auto(invalid, handlers), /ambiguous outcome/);
  }
  assert.deepEqual(calls, ["standby", "standby", "primary", "primary", "primary", "primary", "primary", "primary"]);
});

test("complaint gateway preserves real ingress and noindex without submitting a real form", async () => {
  const calls = [];
  const auto = createPublicFailover({ verifyRelease: async () => "mismatch" });
  const env = {
    PARITY_MODE: "auto",
    PARITY_INGRESS_SECRET: SECRET,
    PARITY: {
      async fetch(r) {
        calls.push([r.method, new URL(r.url).pathname]);
        assert.equal(r.headers.get("X-RCAT-Parity-Ingress"), SECRET);
        assert.equal(r.headers.get("X-RCAT-Parity-Client-IP"), "192.0.2.17");
        if (r.method === "POST") {
          assert.equal(r.headers.get("Origin"), HOST);
          assert.equal(r.headers.get("Content-Type"), "application/json");
          assert.equal(await r.text(), '{"fixture":true}');
          return new Response(null, { status: 502 });
        }
        return new Response(null, {
          status: 200,
          headers: { "Content-Type": "text/html", "X-Robots-Tag": "noindex, follow" }
        });
      }
    }
  };
  const opts = {
    automatic: auto,
    fetchOrigin: async () => new Response(null, { status: 402, headers: { "X-Vercel-Error": "DEPLOYMENT_DISABLED" } })
  };
  const page = await handleLiveGateway(request(HOST + "/complaint"), env, opts);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("X-Robots-Tag"), "noindex, follow");
  const post = request(HOST + "/api/complaint", {
    method: "POST",
    body: '{"fixture":true}',
    headers: { Origin: HOST, "Content-Type": "application/json", "X-RCAT-Parity-Ingress": "spoof" }
  });
  assert.equal((await handleLiveGateway(post, env, opts)).status, 502);
  assert.deepEqual(calls, [
    ["GET", "/complaint"],
    ["POST", "/api/complaint"]
  ]);
});

test("auto keeps same-origin public API on its canonical receiver after runtime recovery", async () => {
  const calls = [];
  let release = "verified";
  const auto = createPublicFailover({
    verifyRelease: async () => {
      calls.push("probe");
      return release;
    }
  });
  const handlers = {
    primary: async () => {
      calls.push("primary");
      return new Response(null, { status: 402 });
    },
    standby: async (r) => {
      calls.push(new URL(r.url).pathname);
      assert.equal(r.headers.get("Cookie"), null);
      assert.equal(r.headers.get("X-Forwarded-For"), null);
      assert.equal(r.headers.get("Authorization"), null);
      if (r.method === "POST") {
        assert.equal(r.headers.get("Origin"), HOST);
        assert.equal(await r.text(), '{"fixture":true}');
      }
      return Response.json({ fixture: true }, { status: 429, headers: { "Retry-After": "60" } });
    }
  };
  for (const state of ["verified", "mismatch", 402]) {
    release = state;
    for (const path of [
      "/api/public/home",
      "/api/public/shell",
      "/api/public/site-view",
      "/api/public/presence",
      "/api/public/content-view",
      "/api/public/runtime-incident"
    ]) {
      const read = path.endsWith("/home") || path.endsWith("/shell");
      const r = new Request(HOST + path, {
        method: read ? "GET" : "POST",
        ...(read ? {} : { body: '{"fixture":true}' }),
        headers: {
          Origin: HOST,
          Cookie: "private",
          "X-Forwarded-For": "203.0.113.9",
          "Content-Type": "application/json"
        }
      });
      const result = await auto(r, handlers);
      assert.equal(result.status, 429, path);
      assert.equal(result.headers.get("Retry-After"), "60");
      assert.equal(calls.at(-1), path);
    }
  }
  assert.equal(calls.length, 18);
  assert.equal(calls.includes("primary"), false);
  assert.equal(calls.includes("probe"), false);
});

test("CSP report selects one canonical handler before dispatch and never replays an uncertain result", async () => {
  for (const [verdict, expected] of [
    [402, "candidate"],
    ["verified", "primary"]
  ]) {
    const calls = [];
    const auto = createPublicFailover({ verifyRelease: async () => verdict });
    const makeHandler = (name) => async (r) => {
      calls.push(name);
      assert.equal(new URL(r.url).pathname, "/api/csp-report");
      assert.equal(r.headers.get("Content-Type"), "application/csp-report");
      assert.equal(await r.text(), '{"csp-report":{}}');
      return new Response(null, { status: 502 });
    };
    const result = await auto(
      new Request(HOST + "/api/csp-report", {
        method: "POST",
        body: '{"csp-report":{}}',
        headers: { "Content-Type": "application/csp-report" }
      }),
      { primary: makeHandler("primary"), standby: makeHandler("candidate") }
    );
    assert.equal(result.status, 502);
    assert.deepEqual(calls, [expected]);
  }
});

test("auto shared API dispatch retains trusted binding ingress, HEAD and final outcome without fallback", async () => {
  const calls = [];
  let status = 200;
  const env = {
    PARITY_MODE: "auto",
    PARITY_INGRESS_SECRET: SECRET,
    PARITY: {
      async fetch(r) {
        calls.push([r.method, new URL(r.url).pathname]);
        assert.equal(r.headers.get("X-RCAT-Parity-Ingress"), SECRET);
        assert.equal(r.headers.get("X-RCAT-Parity-Client-IP"), "192.0.2.17");
        assert.equal(r.headers.get("Cookie"), null);
        assert.equal(r.headers.get("X-Forwarded-For"), null);
        if (r.method === "POST") assert.equal(await r.text(), "{}");
        return new Response(null, { status, headers: { "Retry-After": "30" } });
      }
    }
  };
  const opts = {
    automatic: createPublicFailover({ verifyRelease: async () => assert.fail("unexpected probe") }),
    fetchOrigin: async () => assert.fail("unexpected Primary dispatch")
  };
  assert.equal(
    (await handleLiveGateway(request(HOST + "/api/public/shell", { method: "HEAD" }), env, opts)).status,
    200
  );
  status = 503;
  const make = (cf = {}) =>
    request(
      HOST + "/api/public/site-view",
      {
        method: "POST",
        body: "{}",
        headers: {
          Origin: HOST,
          Cookie: "private",
          "X-Forwarded-For": "203.0.113.8",
          "X-RCAT-Parity-Ingress": "spoof",
          "Content-Type": "application/json"
        }
      },
      cf
    );
  const failed = await handleLiveGateway(make(), env, opts);
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.get("Retry-After"), "30");
  const rejected = await handleLiveGateway(make({ worker: { name: "untrusted" } }), env, opts);
  assert.equal(rejected.status, 503);
  assert.equal(rejected.headers.get("X-RCAT-Gateway"), "standby-ingress-rejected");
  assert.deepEqual(calls, [
    ["HEAD", "/api/public/shell"],
    ["POST", "/api/public/site-view"]
  ]);
});

test("routing diagnostics distinguish zero-subrequest rejection from provider pause without private data", async () => {
  const events = [];
  const env = { PARITY_MODE: "auto" };
  const response = await handleLiveGateway(
    request("https://foreign.invalid/content/private-person?private=secret", {
      headers: { Cookie: "cookie-secret", Authorization: "Bearer credential" }
    }),
    env,
    { diagnostic: (event) => events.push(event), fetchOrigin: () => assert.fail("unexpected dispatch") }
  );
  assert.equal(response.status, 503);
  assert.equal(events.length, 1);
  assert.equal(events[0].route, "/content/:slug");
  assert.equal(events[0].reason, "wrong-hostname");
  assert.equal(events[0].outcome, "denied");
  assert.equal(events[0].observedDispatches, 0);
  assert.doesNotMatch(JSON.stringify(events), /private-person|foreign\.invalid|secret|credential|192\.0\.2/);
});

test("routing diagnostics retain primary pause, candidate failure and actual dispatch counts", async () => {
  const events = [];
  const automatic = createPublicFailover();
  const env = {
    PARITY_MODE: "auto",
    PARITY_INGRESS_SECRET: SECRET,
    PARITY: { fetch: async () => new Response(null, { status: 503 }) }
  };
  const response = await handleLiveGateway(request(HOST + "/content/fixture-slug?secret=fixture"), env, {
    diagnostic: (event) => events.push(event),
    automatic,
    fetchOrigin: async () => new Response(null, { status: 402, headers: { "X-Vercel-Error": "DEPLOYMENT_DISABLED" } })
  });
  assert.equal(response.status, 402);
  assert.equal(events.length, 1);
  assert.equal(events[0].route, "/content/:slug");
  assert.equal(events[0].selection, "primary-402");
  assert.equal(events[0].outcome, "provider-pause");
  assert.equal(events[0].receivers.primary.status, 402);
  assert.equal(events[0].receivers.primary.paused, true);
  assert.equal(events[0].receivers.candidate.status, 503);
  assert.equal(events[0].observedDispatches, 2);
  assert.doesNotMatch(JSON.stringify(events), /fixture-slug|secret=fixture/);
});

test("routing diagnostics record unconfigured and rejected ingress with zero dispatch, and do not retry", async () => {
  for (const [cf, env, reason] of [
    [
      { worker: { name: "foreign" } },
      { PARITY_MODE: "standby", PARITY_INGRESS_SECRET: SECRET },
      "standby-ingress-rejected"
    ],
    [{}, { PARITY_MODE: "standby" }, "runtime-unconfigured"]
  ]) {
    const events = [];
    const response = await handleLiveGateway(request(HOST + "/news", {}, cf), env, {
      diagnostic: (event) => events.push(event),
      fetchOrigin: () => assert.fail("primary dispatched")
    });
    assert.equal(response.status, 503);
    assert.equal(events.length, 1);
    assert.equal(events[0].reason, reason);
    assert.equal(events[0].observedDispatches, 0);
  }
});

test("diagnostics classify shared API and finite limits without retaining request data", async () => {
  const { createRoutingWitness } = await import("./routing-observability.mjs");
  const events = [];
  const r = new Request(HOST + "/api/public/content/person-secret?keyword=secret", {
    method: "GET",
    headers: { "X-Forwarded-For": "203.0.113.5", Cookie: "private-cookie" }
  });
  const witness = createRoutingWitness(r, "candidate", "untrusted-mode", (event) => events.push(event));
  witness.select("untrusted-selector");
  const response = await witness.dispatch("publicApi", async () => new Response(null, { status: 429 }));
  witness.finish(response);
  witness.limit("ssr-total-bytes");
  witness.limit("raw-secret");
  witness.finish(response);
  assert.equal(events.length, 2);
  assert.equal(events[0].route, "/api/public/content/:slug");
  assert.equal(events[0].outcome, "denied");
  assert.equal(events[0].selection, "none");
  assert.equal(events[0].observedDispatches, 1);
  assert.equal(events[1].limit, "ssr-total-bytes");
  assert.doesNotMatch(JSON.stringify(events), /secret|203\.0\.113\.5|private-cookie|untrusted-/);
  const broken = createRoutingWitness(r, "candidate", "none", () => {
    throw new Error("diagnostic sink failed");
  });
  assert.doesNotThrow(() => broken.finish(response));
});

test("CSP logging keeps the violation signal without any caller URI or arbitrary report fields", async () => {
  const { handleCspReportRequest } = await import("../../server/cspReport/handler.mjs");
  const events = [];
  const response = {
    setHeader() {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    end() {}
  };
  await handleCspReportRequest(
    {
      method: "POST",
      body: {
        "csp-report": {
          "effective-directive": "script-src-elem",
          "document-uri": HOST + "/private-person?token=secret",
          "blocked-uri": "https://external.invalid/credential",
          "source-file": HOST + "/private-file",
          disposition: "report",
          "status-code": 200
        }
      }
    },
    response,
    { logger: (...args) => events.push(args) }
  );
  assert.equal(response.statusCode, 204);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0][1], { directive: "script-src-elem", disposition: "report", statusCode: 200 });
  assert.doesNotMatch(JSON.stringify(events), /private|token|secret|credential|https:/);
});

test("actual auto E-Service path carries canonical receiver provenance for release validation", async () => {
  const { validateEServiceCanonicalApiWitness } = await import("./live-gateway-release.mjs");
  const { ESERVICE_PROBE_ORIGINS } = await import("../../shared/eserviceReachability.ts");
  const now = Date.now();
  const statuses = Object.fromEntries(ESERVICE_PROBE_ORIGINS.map((origin) => [origin, "unknown"]));
  const calls = [];
  const response = await handleLiveGateway(
    request(HOST + "/api/public/eservice-status"),
    {
      PARITY_MODE: "auto",
      PARITY_INGRESS_SECRET: SECRET,
      PARITY: {
        fetch: async (r) => {
          calls.push(new URL(r.url).pathname);
          assert.equal(r.headers.get("X-RCAT-Parity-Ingress"), SECRET);
          return Response.json({ checkedAt: now, statuses }, { headers: { "Cache-Control": "no-store" } });
        }
      }
    },
    {
      automatic: createPublicFailover({ verifyRelease: async () => assert.fail("no probe on canonical API") }),
      fetchOrigin: () => assert.fail("no primary dispatch")
    }
  );
  assert.equal(response.headers.get("X-RCAT-Public-API-Receiver"), "candidate");
  assert.equal(response.headers.has("X-RCAT-Failover"), false);
  await validateEServiceCanonicalApiWitness(response, now);
  assert.deepEqual(calls, ["/api/public/eservice-status"]);
});

test("canonical API provenance is gateway-owned and cannot be supplied by caller or another route", async () => {
  const marker = "X-RCAT-Public-API-Receiver";
  const calls = [];
  const env = {
    PARITY_MODE: "primary",
    PARITY_INGRESS_SECRET: SECRET,
    PARITY: {
      fetch: async (r) => {
        calls.push(["candidate", new URL(r.url).pathname]);
        assert.equal(r.headers.get(marker), null);
        return Response.json({ fixture: true }, { headers: { [marker]: "spoof", "Cache-Control": "no-store" } });
      }
    }
  };
  const opts = {
    fetchOrigin: async (r) => {
      calls.push(["primary", new URL(r.url).pathname]);
      assert.equal(r.headers.get(marker), null);
      return Response.json({}, { headers: { [marker]: "candidate", "Cache-Control": "no-store" } });
    }
  };
  const make = (path) => request(HOST + path, { headers: { [marker]: "candidate" } });
  assert.equal((await handleLiveGateway(make("/api/public/home"), env, opts)).headers.has(marker), false);
  env.PARITY_MODE = "standby";
  assert.equal((await handleLiveGateway(make("/api/public/home"), env, opts)).headers.has(marker), false);
  env.PARITY_MODE = "auto";
  const auto = { ...opts, automatic: createPublicFailover({ verifyRelease: async () => "mismatch" }) };
  assert.equal((await handleLiveGateway(make("/news"), env, auto)).headers.has(marker), false);
  assert.equal((await handleLiveGateway(make("/api/public/home"), env, auto)).headers.get(marker), "candidate");
  const denied = await handleLiveGateway(
    request(HOST + "/api/public/home", {}, { worker: { name: "untrusted" } }),
    env,
    auto
  );
  assert.equal(denied.status, 503);
  assert.equal(denied.headers.has(marker), false);
  assert.deepEqual(calls, [
    ["primary", "/api/public/home"],
    ["candidate", "/api/public/home"],
    ["candidate", "/news"],
    ["candidate", "/api/public/home"]
  ]);
});
