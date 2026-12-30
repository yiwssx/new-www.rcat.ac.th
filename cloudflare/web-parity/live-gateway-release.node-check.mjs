import test from "node:test";
import assert from "node:assert/strict";
import config from "./wrangler.live-gateway.json" with { type: "json" };
import {
  resolveLiveGatewayOperation,
  validateLiveConfig,
  validateUploadedBindings,
  validateIndexablePrimaryWitness,
  validateSitemapPrimaryWitness,
  validateEServiceCanonicalApiWitness,
  readVersionOutput,
  guardedTransition
} from "./live-gateway-release.mjs";

import { ESERVICE_PROBE_ORIGINS } from "../../shared/eserviceReachability.ts";

const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const C = "33333333-3333-3333-3333-333333333333";
const bindings = [
  { name: "PARITY_MODE", type: "plain_text", text: "primary" },
  { name: "PARITY_INGRESS_SECRET", type: "secret_text" },
  { name: "PARITY", type: "service", service: "rcat-web-parity-candidate" }
];

test("live refresh is separately allowlisted and preserves primary or auto mode", () => {
  assert.deepEqual(resolveLiveGatewayOperation("ACTIVATE_CONTROLLED_GATEWAY_PRIMARY"), {
    oldMode: "legacy",
    mode: "primary",
    returnToPrevious: false
  });
  assert.deepEqual(resolveLiveGatewayOperation("REFRESH_CONTROLLED_GATEWAY_PRIMARY"), {
    oldMode: "primary",
    mode: "primary",
    returnToPrevious: false
  });
  assert.deepEqual(resolveLiveGatewayOperation("REFRESH_CONTROLLED_GATEWAY_AUTO"), {
    oldMode: "auto",
    mode: "auto",
    returnToPrevious: false
  });
  assert.deepEqual(resolveLiveGatewayOperation("REFRESH_CONTROLLED_GATEWAY_AUTO_OUTAGE"), {
    oldMode: "auto",
    mode: "auto",
    returnToPrevious: false
  });
  assert.deepEqual(resolveLiveGatewayOperation("ACTIVATE_AUTOMATIC_PUBLIC_FAILOVER"), {
    oldMode: "primary",
    mode: "auto",
    returnToPrevious: false
  });
  assert.deepEqual(resolveLiveGatewayOperation("LIVE_CONTROLLED_GATEWAY_ABA"), {
    oldMode: "primary",
    mode: "standby",
    returnToPrevious: true
  });
  for (const value of [
    undefined,
    "primary",
    "REFRESH_CONTROLLED_GATEWAY_STANDBY",
    "",
    "REFRESH_CONTROLLED_GATEWAY_PRIMARY ",
    "REFRESH_CONTROLLED_GATEWAY_AUTO "
  ])
    assert.throws(() => resolveLiveGatewayOperation(value), /Protected exact-revision/);
});

test("fixed live version upload cannot attach routes, public endpoints, D1 or unknown bindings", () => {
  validateLiveConfig(config);
  for (const extra of [
    { routes: [] },
    { workers_dev: true },
    { preview_urls: true },
    { d1_databases: [] },
    { name: "other" }
  ])
    assert.throws(() => validateLiveConfig({ ...config, ...extra }), /Unsafe/);
  validateUploadedBindings(bindings, "primary");
  const autoBindings = bindings.map((binding) =>
    binding.name === "PARITY_MODE" ? { ...binding, text: "auto" } : binding
  );
  validateUploadedBindings(autoBindings, "auto");
  assert.throws(() => validateUploadedBindings(bindings, "auto"), /Unexpected/);
  assert.throws(() => validateUploadedBindings(autoBindings, "primary"), /Unexpected/);
  assert.throws(() => validateUploadedBindings(bindings, "standby"), /Unexpected/);
  assert.throws(() => validateUploadedBindings([...bindings, { name: "DB", type: "d1" }], "primary"), /Unexpected/);
  const output = {
    type: "version-upload",
    version: 1,
    worker_name: "rcat-saas-gateway",
    worker_name_overridden: false,
    version_id: B
  };
  assert.equal(readVersionOutput(JSON.stringify(output)), B);
  assert.throws(() => readVersionOutput(JSON.stringify({ ...output, worker_name: "other" })), /Unexpected/);
  assert.throws(() => readVersionOutput(JSON.stringify(output) + "\n" + JSON.stringify(output)), /Unexpected/);
});

function fixture({ fail = false, ambiguous = false, concurrent = false } = {}) {
  let current = A;
  const calls = [];
  return {
    calls,
    active: async () => current,
    activate: async (id) => {
      calls.push(id);
      current = id;
      if (id === B && ambiguous) throw new Error("response lost");
    },
    verify: async () => {
      if (concurrent) current = C;
      if (fail) throw new Error("witness failed");
    },
    restoreVerify: async () => assert.equal(current, A)
  };
}

test("primary and auto refresh remain active; live A/B/A returns to exact prior version", async () => {
  for (const action of [
    "ACTIVATE_CONTROLLED_GATEWAY_PRIMARY",
    "REFRESH_CONTROLLED_GATEWAY_PRIMARY",
    "REFRESH_CONTROLLED_GATEWAY_AUTO",
    "LIVE_CONTROLLED_GATEWAY_ABA",
    "ACTIVATE_AUTOMATIC_PUBLIC_FAILOVER"
  ]) {
    const { returnToPrevious } = resolveLiveGatewayOperation(action);
    const f = fixture();
    await guardedTransition({ ...f, previous: A, next: B, returnToPrevious });
    assert.equal(await f.active(), returnToPrevious ? A : B);
    assert.deepEqual(f.calls, returnToPrevious ? [B, A] : [B]);
  }
});

test("failed witness and ambiguous activation roll back without retrying the selected deployment", async () => {
  for (const option of [{ fail: true }, { ambiguous: true }]) {
    const f = fixture(option);
    await assert.rejects(guardedTransition({ ...f, previous: A, next: B, returnToPrevious: false }));
    assert.equal(await f.active(), A);
    assert.deepEqual(f.calls, [B, A]);
  }
});

test("stale or concurrent control plane never overwrites unrelated version", async () => {
  const f = fixture({ fail: true, concurrent: true });
  await assert.rejects(guardedTransition({ ...f, previous: A, next: B, returnToPrevious: false }), /Concurrent/);
  assert.equal(await f.active(), C);
  assert.deepEqual(f.calls, [B]);
  await assert.rejects(guardedTransition({ ...f, previous: A, next: B, returnToPrevious: false }), /changed before/);
  assert.deepEqual(f.calls, [B]);
});

test("auto refresh requires a healthy indexable primary after activation and rolls back on a failed witness", async () => {
  const good = new Response("primary SSR", { headers: { "Content-Type": "text/html; charset=UTF-8" } });
  validateIndexablePrimaryWitness(good);
  for (const headers of [
    { "X-Robots-Tag": "noindex" },
    { "X-RCAT-SSR-Mode": "candidate" },
    { "X-RCAT-Failover": "primary-503" },
    { "Content-Type": "application/json" }
  ]) {
    const f = fixture();
    const response = new Response("fixture", { headers: { "Content-Type": "text/html", ...headers } });
    const { returnToPrevious } = resolveLiveGatewayOperation("REFRESH_CONTROLLED_GATEWAY_AUTO");
    await assert.rejects(
      guardedTransition({
        ...f,
        previous: A,
        next: B,
        returnToPrevious,
        verify: async () => validateIndexablePrimaryWitness(response)
      }),
      /Canonical primary indexing witness failed/
    );
    assert.equal(await f.active(), A);
    assert.deepEqual(f.calls, [B, A]);
  }
  assert.throws(
    () => validateIndexablePrimaryWitness(new Response(null, { status: 503 })),
    /Canonical primary indexing witness failed/
  );
});

test("auto refresh requires a canonical primary XML sitemap and restores the previous version if it fails", async () => {
  const goodHeaders = { "Content-Type": "application/xml; charset=utf-8", "X-RCAT-Sitemap-Mode": "live" };
  validateSitemapPrimaryWitness(new Response("<urlset/>", { headers: goodHeaders }));
  for (const headers of [
    { "X-Robots-Tag": "noindex" },
    { "X-Robots-Tag": "noindex, nofollow" },
    { "X-RCAT-Sitemap-Mode": "unknown" },
    { "X-RCAT-Failover": "primary-503" },
    { "X-RCAT-Gateway": "fixture" },
    { "X-Vercel-Error": "fixture" },
    { "Content-Type": "text/html" }
  ]) {
    const f = fixture();
    const response = new Response("fixture", { headers: { ...goodHeaders, ...headers } });
    await assert.rejects(
      guardedTransition({
        ...f,
        previous: A,
        next: B,
        returnToPrevious: false,
        verify: async () => validateSitemapPrimaryWitness(response)
      }),
      /Canonical primary sitemap witness failed/
    );
    assert.equal(await f.active(), A);
    assert.deepEqual(f.calls, [B, A]);
  }
  assert.throws(
    () => validateSitemapPrimaryWitness(new Response(null, { status: 503 })),
    /Canonical primary sitemap witness failed/
  );
});

test("outage refresh requires fresh E-Service snapshot from the exact canonical receiver, not stale Gateway fallback", async () => {
  const now = Date.now();
  const statuses = Object.fromEntries(ESERVICE_PROBE_ORIGINS.map((origin) => [origin, "unknown"]));
  const headers = { "X-RCAT-Public-API-Receiver": "candidate", "Cache-Control": "no-store" };
  await validateEServiceCanonicalApiWitness(Response.json({ checkedAt: now, statuses }, { headers }), now);
  for (const response of [
    Response.json({ checkedAt: now, statuses }),
    Response.json(
      { checkedAt: now, statuses },
      { headers: { "X-RCAT-Failover": "circuit-open", "Cache-Control": "no-store" } }
    ),
    Response.json({ checkedAt: now, statuses }, { headers: { ...headers, "X-RCAT-Failover": "circuit-open" } }),
    Response.json({ checkedAt: now, statuses }, { headers: { ...headers, "Cache-Control": "public" } }),
    Response.json({ checkedAt: now, statuses }, { headers: { ...headers, "X-RCAT-Public-API-Receiver": "primary" } }),
    Response.json({ checkedAt: now - 900000, statuses }, { headers }),
    Response.json({ checkedAt: now, statuses: {} }, { headers }),
    new Response("Payment required", { status: 402 })
  ])
    await assert.rejects(validateEServiceCanonicalApiWitness(response, now));
});

test("privacy observability fails closed for raw invocation capture, traces, external sinks or excessive sampling", async () => {
  const { validatePrivacyObservability, validatePrivacyObservabilitySource, PRIVACY_OBSERVABILITY } =
    await import("./observability-policy.mjs");
  validatePrivacyObservabilitySource(config.observability);
  validatePrivacyObservability(PRIVACY_OBSERVABILITY);
  for (const value of [
    undefined,
    { ...PRIVACY_OBSERVABILITY, redact_query_string: false },
    { ...PRIVACY_OBSERVABILITY, logs: { ...PRIVACY_OBSERVABILITY.logs, invocation_logs: true } },
    { ...PRIVACY_OBSERVABILITY, logs: { ...PRIVACY_OBSERVABILITY.logs, head_sampling_rate: 1 } },
    { ...PRIVACY_OBSERVABILITY, logs: { ...PRIVACY_OBSERVABILITY.logs, destinations: ["unexpected"] } },
    { ...PRIVACY_OBSERVABILITY, traces: { enabled: true, persist: true } }
  ])
    assert.throws(() => validatePrivacyObservability(value), /Privacy observability policy mismatch/);
});
