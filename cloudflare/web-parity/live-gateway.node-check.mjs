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
  assert.equal((await f.run("/_rcat/saas-health")).status, 200);
  assert.deepEqual(f.calls, ["primary", "standby", "standby"]);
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
    ["/complaint"],
    ["/api/public/site-view", { method: "POST", body: "{}" }],
    ["/api/public/presence"],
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
