import assert from "node:assert/strict";
import test from "node:test";
import {
  awaitCandidateWitness,
  candidateFailureCode,
  candidateRuntimeImpact,
  isTrustedMainCI,
  candidateWitness,
  publicWitnessRequest,
  validateRefreshBindings,
  validateRefreshEnvironment,
  validateRefreshSnapshot
} from "./candidate-refresh.mjs";
import { readVersionOutput } from "./live-gateway-release.mjs";

const candidate = "rcat-web-parity-candidate";
const gateway = "rcat-saas-gateway";
const previous = "00000000-0000-0000-0000-000000000001";
const next = "00000000-0000-0000-0000-000000000002";
const sha = "a".repeat(40);
const env = {
  CONFIRMATION: "REFRESH_PRIVATE_PARITY_CANDIDATE",
  GITHUB_ACTIONS: "true",
  GITHUB_REF: "refs/heads/main",
  GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_SHA: sha,
  EXPECTED_SHA: sha,
  EXPECTED_CANDIDATE_VERSION: previous,
  EXPECTED_GATEWAY_VERSION: next,
  CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  CLOUDFLARE_API_TOKEN: "fixture-token",
  PARITY_INGRESS_SECRET: "private-fixture-ingress".repeat(3)
};
test("refresh requires explicit manual approval, exact main SHA and both existing versions", () => {
  assert.doesNotThrow(() => validateRefreshEnvironment(env));
  for (const key of Object.keys(env)) assert.throws(() => validateRefreshEnvironment({ ...env, [key]: "" }));
  assert.throws(() => validateRefreshEnvironment({ ...env, EXPECTED_SHA: "b".repeat(40) }));
  assert.throws(() => validateRefreshEnvironment({ ...env, GITHUB_REF: "refs/heads/other" }));
  assert.throws(() => validateRefreshEnvironment({ ...env, CONFIRMATION: "DEPLOY_PRIVATE_PARITY_ONLY" }));
});
test("only Candidate version may change; gateway, standby, API and inventory retained", () => {
  const old = {
    names: [candidate, gateway, "standby", "api"],
    versions: { [candidate]: previous, [gateway]: next, standby: previous, api: previous }
  };
  const current = { ...old, versions: { ...old.versions, [candidate]: next } };
  assert.doesNotThrow(() => validateRefreshSnapshot(JSON.stringify(old), JSON.stringify(current), next));
  for (const resource of [gateway, "standby", "api"]) {
    const altered = { ...current, versions: { ...current.versions, [resource]: "unexpected" } };
    assert.throws(() => validateRefreshSnapshot(JSON.stringify(old), JSON.stringify(altered), next));
  }
  assert.throws(() =>
    validateRefreshSnapshot(JSON.stringify(old), JSON.stringify({ ...current, names: [...old.names, "extra"] }), next)
  );
});
const bindings = [
  { name: "ASSETS", type: "assets" },
  { name: "PUBLIC_API", type: "service", service: "rcat-public-api-preview" },
  { name: "CANONICAL_API", type: "service", service: "rcat-public-api-preview" },
  ...[
    "APPS_SCRIPT_BRIDGE_TOKEN",
    "CMS_AUTH_PROXY_SECRET",
    "COMPLAINT_API_URI",
    "GOOGLE_APPS_SCRIPT_URL",
    "PARITY_INGRESS_SECRET"
  ].map((name) => ({ name, type: "secret_text" }))
];
test("candidate versions must have exactly the canonical bindings and five existing secret names", () => {
  assert.doesNotThrow(() => validateRefreshBindings(bindings, [...bindings].reverse()));
  assert.throws(() => validateRefreshBindings(bindings, bindings.slice(1)));
  assert.throws(() => validateRefreshBindings(bindings, [...bindings.slice(0, -1), { name: "D1", type: "d1" }]));
  assert.throws(() =>
    validateRefreshBindings(
      bindings,
      bindings.map((b) => (b.type === "service" ? { ...b, service: "other" } : b))
    )
  );
});
test("only an upload for the exact Candidate can be promoted", () => {
  const record = {
    type: "version-upload",
    version: 1,
    worker_name: candidate,
    worker_name_overridden: false,
    version_id: next
  };
  assert.equal(readVersionOutput(JSON.stringify(record), candidate), next);
  assert.throws(() => readVersionOutput(JSON.stringify({ ...record, worker_name: gateway }), candidate));
  assert.throws(() => readVersionOutput(JSON.stringify(record), gateway));
});
const entry = "/assets/index-123456.js";
const css = "/assets/index-123456.css";
const nonce = "a".repeat(32);
const document = (buildEntry = entry) =>
  new Response(
    `<html data-rcat-ssr="true"><script nonce="${nonce}" data-rcat-client-entry="true" src="${buildEntry}"></script><link data-rcat-client-stylesheet="true" href="${css}"></html>`,
    {
      headers: {
        "Content-Type": "text/html",
        "Cache-Control": "no-store",
        "X-RCAT-SSR-Mode": "candidate",
        "Content-Security-Policy": "script-src 'nonce-" + nonce + "'"
      }
    }
  );
test("refresh witnesses exact SSR entry and both candidate assets, rejecting stale source or asset failures", async () => {
  const paths = [];
  const request = async (path) => {
    paths.push(path);
    return new Response("asset", {
      headers: { "Content-Type": path === entry ? "text/javascript" : "text/css", "X-RCAT-SSR-Asset": "candidate" }
    });
  };
  assert.equal(await candidateWitness(document(), request, entry), entry);
  assert.deepEqual(paths, [entry, css]);
  await assert.rejects(candidateWitness(document(), request, "/assets/other-123456.js"));
  await assert.rejects(candidateWitness(document(), async () => new Response("missing", { status: 404 }), entry));
  await assert.rejects(candidateWitness(new Response("primary"), request, entry));
});

test("known old entry can converge within a strict four-attempt read-only budget", async () => {
  const old = "/assets/index-previous.js";
  let attempts = 0;
  const waits = [];
  const request = async (path) =>
    new Response("asset", {
      headers: { "Content-Type": path === css ? "text/css" : "text/javascript", "X-RCAT-SSR-Asset": "candidate" }
    });
  assert.equal(
    await awaitCandidateWitness(
      () => candidateWitness(document(++attempts === 1 ? old : entry), request, entry, old),
      async (ms) => waits.push(ms)
    ),
    entry
  );
  assert.equal(attempts, 2);
  assert.deepEqual(waits, [5000]);
  attempts = 0;
  waits.length = 0;
  await assert.rejects(
    awaitCandidateWitness(
      () => {
        attempts++;
        return candidateWitness(document(old), request, entry, old);
      },
      async (ms) => waits.push(ms)
    ),
    (error) => candidateFailureCode(error) === "PROPAGATION_TIMEOUT"
  );
  assert.equal(attempts, 4);
  assert.deepEqual(waits, [5000, 5000, 5000]);
});

test("unexpected source and failed security or asset witnesses are not retried", async () => {
  const wait = async () => assert.fail("unapproved retry");
  const old = "/assets/index-previous.js";
  const request = async () => new Response("", { status: 404 });
  await assert.rejects(
    awaitCandidateWitness(() => candidateWitness(document("/assets/index-unexpected.js"), request, entry, old), wait),
    (error) => candidateFailureCode(error) === "ENTRY_MISMATCH"
  );
  await assert.rejects(
    awaitCandidateWitness(() => candidateWitness(document(), request, entry, old), wait),
    (error) => candidateFailureCode(error) === "ASSET_JS_HTTP"
  );
  await assert.rejects(
    awaitCandidateWitness(() => candidateWitness(new Response("invalid"), request, entry, old), wait),
    (error) => candidateFailureCode(error) === "SSR_PROVENANCE"
  );
  assert.equal(candidateFailureCode(new Error("secret=fixture-secret")), "UNCLASSIFIED");
});

test("only same-repository successful main push CI can initiate automatic Candidate refresh", () => {
  const repo = "yiwssx/new-www.rcat.ac.th";
  const automaticEnv = {
    ...env,
    GITHUB_EVENT_NAME: "workflow_run",
    GITHUB_REPOSITORY: repo,
    EXPECTED_GATEWAY_VERSION: "",
    EXPECTED_CANDIDATE_VERSION: ""
  };
  const run = {
    name: "CI",
    event: "push",
    conclusion: "success",
    head_branch: "main",
    head_sha: sha,
    head_repository: { full_name: repo }
  };
  const event = { repository: { full_name: repo }, workflow_run: run };
  assert.equal(isTrustedMainCI(event, automaticEnv), true);
  assert.doesNotThrow(() => validateRefreshEnvironment(automaticEnv, event));
  for (const change of [
    { event: "pull_request" },
    { conclusion: "failure" },
    { head_branch: "dev" },
    { head_sha: "b".repeat(40) },
    { name: "other" },
    { head_repository: { full_name: "fork/repo" } }
  ]) {
    assert.throws(() => validateRefreshEnvironment(automaticEnv, { ...event, workflow_run: { ...run, ...change } }));
  }
  assert.throws(() => validateRefreshEnvironment(automaticEnv, null));
  assert.equal(candidateRuntimeImpact("src/components/Home.tsx"), true);
  assert.equal(candidateRuntimeImpact("cloudflare/web-parity/ssr-workerd-entry.ts"), true);
  assert.equal(candidateRuntimeImpact("cloudflare/public-api/src/worker.ts"), false);
  assert.equal(candidateRuntimeImpact("docs/readme.md"), false);
});

test("post-activation witness checks exact Candidate marker even when the client entry is unchanged", async () => {
  const expected = { sha, runtimeFingerprint: "1".repeat(64) };
  const oldSha = "b".repeat(40);
  const request = (marker) => async (path) =>
    path === "/assets/rcat-parity-release.json"
      ? Response.json(marker, { headers: { "X-RCAT-SSR-Asset": "candidate" } })
      : new Response("asset", {
          headers: { "Content-Type": path === entry ? "text/javascript" : "text/css", "X-RCAT-SSR-Asset": "candidate" }
        });
  assert.equal(await candidateWitness(document(), request(expected), entry, entry, expected, oldSha), entry);
  await assert.rejects(
    candidateWitness(document(), request({ ...expected, sha: oldSha }), entry, entry, expected, oldSha),
    (error) => candidateFailureCode(error) === "PROPAGATION_TIMEOUT"
  );
  await assert.rejects(
    candidateWitness(
      document(),
      request({ ...expected, runtimeFingerprint: "2".repeat(64) }),
      entry,
      entry,
      expected,
      oldSha
    ),
    (error) => candidateFailureCode(error) === "RELEASE_MARKER_MISMATCH"
  );
});

test("public asset witnesses use fresh cache keys without relaxing provenance or media checks", async () => {
  const marker = "/assets/rcat-parity-release.json";
  const expected = { sha, runtimeFingerprint: "1".repeat(64) };
  const seen = [];
  const fetcher = async (url, options) => {
    const parsed = new URL(url);
    seen.push(parsed);
    assert.equal(parsed.origin, "https://www.rcat.ac.th");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers["Cache-Control"], "no-cache");
    const media = parsed.pathname === entry ? "text/javascript" : "text/css";
    // CDN HIT can return identical bytes but omit the worker provenance header.
    if (!parsed.searchParams.has("rcat_verify"))
      return new Response("asset", { headers: { "Content-Type": media, "CF-Cache-Status": "HIT" } });
    const headers = { "X-RCAT-SSR-Asset": "candidate", "CF-Cache-Status": "MISS" };
    return parsed.pathname === marker
      ? Response.json(expected, { headers })
      : new Response("asset", { headers: { ...headers, "Content-Type": media } });
  };
  const request = (path) => publicWitnessRequest(path, fetcher);
  for (let attempt = 0; attempt < 2; attempt++)
    assert.equal(await candidateWitness(document(), request, entry, entry, expected), entry);
  assert.deepEqual(
    seen.map((url) => url.pathname),
    [entry, css, marker, entry, css, marker]
  );
  assert.equal(new Set(seen.map((url) => url.searchParams.get("rcat_verify"))).size, 6);
  await request("/");
  await request("/_rcat/saas-health");
  assert.ok(seen.slice(-2).every((url) => !url.search));
  for (const [headers, code] of [
    [{ "Content-Type": "text/javascript" }, "ASSET_JS_PROVENANCE"],
    [{ "Content-Type": "text/html", "X-RCAT-SSR-Asset": "candidate" }, "ASSET_JS_MEDIA"]
  ]) {
    let calls = 0;
    await assert.rejects(
      awaitCandidateWitness(
        () =>
          candidateWitness(
            document(),
            (path) =>
              publicWitnessRequest(path, async () => {
                calls++;
                return new Response("asset", { headers });
              }),
            entry
          ),
        async () => assert.fail("unexpected retry")
      ),
      (error) => candidateFailureCode(error) === code
    );
    assert.equal(calls, 1);
  }
});

test("asset diagnostics distinguish JS and CSS HTTP, provenance and media failures without retry or leaking values", async () => {
  for (const [kind, target] of [
    ["JS", entry],
    ["CSS", css]
  ]) {
    for (const category of ["HTTP", "PROVENANCE", "MEDIA"]) {
      const paths = [];
      const body = "private-fixture-body";
      const request = async (path) => {
        paths.push(path);
        const media = path === entry ? "text/javascript" : "text/css";
        return new Response(body, {
          status: path === target && category === "HTTP" ? 404 : 200,
          headers: {
            "Content-Type": path === target && category === "MEDIA" ? "text/private-fixture-media" : media,
            "X-RCAT-SSR-Asset": path === target && category === "PROVENANCE" ? "private-fixture-header" : "candidate"
          }
        });
      };
      await assert.rejects(
        awaitCandidateWitness(
          () => candidateWitness(document(), request, entry),
          async () => assert.fail("asset failure must never retry")
        ),
        (error) =>
          candidateFailureCode(error) === `ASSET_${kind}_${category}` &&
          !error.message.includes("private-fixture")
      );
      assert.deepEqual(paths, kind === "JS" ? [entry] : [entry, css]);
    }
  }
});
