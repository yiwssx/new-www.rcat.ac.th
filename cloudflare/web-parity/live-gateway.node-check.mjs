import test from "node:test";
import assert from "node:assert/strict";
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
