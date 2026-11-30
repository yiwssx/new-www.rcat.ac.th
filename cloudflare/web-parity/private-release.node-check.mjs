import assert from "node:assert/strict";
import test from "node:test";
import {
  createProviderReader,
  validateInitialInventory,
  releaseSecrets,
  validatePrivateReadback
} from "./private-release.mjs";

const existing = ["rcat-public-api-preview", "rcat-web-standby", "rcat-saas-gateway"];
const candidate = "rcat-web-parity-candidate";
const gateway = "rcat-controlled-parity-gateway-candidate";
const fixture = {
  PARITY_INGRESS_SECRET: "fixture-private-ingress-only".repeat(2),
  CMS_AUTH_PROXY_SECRET: "fixture-cms",
  GOOGLE_APPS_SCRIPT_URL: "https://script.google.com/macros/s/fixture-media/exec",
  APPS_SCRIPT_BRIDGE_TOKEN: "fixture-bridge",
  COMPLAINT_API_URI: "https://script.google.com/macros/s/fixture-complaint/exec"
};

test("first provisioning cannot overwrite any existing target or use an account without canonical resources", () => {
  assert.doesNotThrow(() => validateInitialInventory(existing));
  for (const names of [[], existing.slice(1), [...existing, candidate], [...existing, gateway]]) {
    assert.throws(() => validateInitialInventory(names));
  }
});

test("secret preparation fails closed on every missing secret and invalid endpoint", () => {
  const secrets = releaseSecrets(fixture);
  assert.deepEqual(secrets.candidate, fixture);
  assert.deepEqual(secrets.gateway, { PARITY_INGRESS_SECRET: fixture.PARITY_INGRESS_SECRET });
  for (const key of Object.keys(fixture)) assert.throws(() => releaseSecrets({ ...fixture, [key]: "" }));
  assert.throws(() => releaseSecrets({ ...fixture, COMPLAINT_API_URI: fixture.GOOGLE_APPS_SCRIPT_URL }));
  assert.throws(() => releaseSecrets({ ...fixture, COMPLAINT_API_URI: "https://attacker.invalid/exec" }));
});

test("provider readback rejects public entry, incorrect service bindings, missing secrets and wrong gateway mode", () => {
  const privateEndpoint = { enabled: false, previews_enabled: false };
  const bindings = [
    { name: "PUBLIC_API", type: "service", service: existing[0] },
    { name: "CANONICAL_API", type: "service", service: existing[0] },
    { name: "ASSETS", type: "assets" }
  ];
  const settings = { bindings };
  const secrets = Object.keys(fixture).map((name) => ({ name, type: "secret_text" }));
  assert.doesNotThrow(() => validatePrivateReadback(candidate, privateEndpoint, settings, secrets));
  assert.throws(() => validatePrivateReadback(candidate, { ...privateEndpoint, enabled: true }, settings, secrets));
  assert.throws(() =>
    validatePrivateReadback(candidate, { ...privateEndpoint, previews_enabled: true }, settings, secrets)
  );
  assert.throws(() => validatePrivateReadback(candidate, privateEndpoint, { bindings: bindings.slice(1) }, secrets));
  assert.throws(() => validatePrivateReadback(candidate, privateEndpoint, settings, secrets.slice(1)));
  assert.throws(() =>
    validatePrivateReadback(candidate, privateEndpoint, { bindings: [...bindings, { type: "d1" }] }, secrets)
  );
  const standby = {
    bindings: [
      { name: "PARITY", type: "service", service: candidate },
      { name: "PARITY_MODE", type: "plain_text", text: "primary" }
    ]
  };
  assert.doesNotThrow(() => validatePrivateReadback(gateway, privateEndpoint, standby, secrets.slice(0, 1)));
  assert.throws(() =>
    validatePrivateReadback(
      gateway,
      privateEndpoint,
      { bindings: [standby.bindings[0], { ...standby.bindings[1], text: "standby" }] },
      secrets.slice(0, 1)
    )
  );
});

test("provider readback distinguishes every fixed operation on HTTP 403 without leaking response contents", async () => {
  const operations = [
    "worker inventory",
    "worker domains",
    "zone inventory",
    "worker routes",
    "worker deployments",
    "worker subdomain",
    "worker settings",
    "worker secret metadata"
  ];
  const secret = "fixture-token-do-not-log";
  const read = createProviderReader(secret, async () => new Response(secret, { status: 403 }));
  for (const operation of operations) {
    await assert.rejects(read("/fixture-private-path", operation), {
      message: "Provider readback failed: " + operation + " (HTTP 403)"
    });
  }
  await assert.rejects(read("/fixture-private-path", secret), { message: "Unknown provider readback operation" });
});

test("readback preserves the fixed origin, bounded no-redirect GET and fail-closed sanitized errors", async () => {
  const secret = "fixture-token-do-not-log";
  const path = "/accounts/fixture/workers/scripts";
  const get = createProviderReader(secret, async (url, options) => {
    assert.equal(url, "https://api.cloudflare.com/client/v4" + path);
    assert.equal(options.headers.Authorization, "Bearer " + secret);
    assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json({ success: true, result: [] });
  });
  assert.deepEqual(await get(path, "worker inventory"), { success: true, result: [] });

  for (const [fetcher, message] of [
    [
      async () => {
        throw new Error(secret);
      },
      "request failed"
    ],
    [async () => new Response(secret), "invalid JSON, HTTP 200"],
    [async () => Response.json({ success: false, errors: [{ message: secret }] }), "unsuccessful response, HTTP 200"]
  ]) {
    await assert.rejects(createProviderReader(secret, fetcher)(path, "worker inventory"), {
      message: "Provider readback failed: worker inventory (" + message + ")"
    });
  }
});
