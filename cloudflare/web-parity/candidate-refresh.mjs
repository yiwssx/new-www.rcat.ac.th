import { validatePrivacyObservability } from "./observability-policy.mjs";
// Refresh only the existing private SSR Candidate, using the protected main checkout.
// No gateway mode/route, D1, secret, standby or Vercel changes.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createProviderReader, validatePrivateReleaseConfigs } from "./private-release.mjs";
import { guardedTransition, readVersionOutput } from "./live-gateway-release.mjs";
import { buildFieldRequest, documentWitness, extractAsset, providerSnapshot, readBounded } from "./private-field.mjs";
import { SITE_ORIGIN, validIngressSecret } from "./production-boundary.mjs";
import { isVercelRuntimeImpactingPath } from "../../scripts/vercel-ignore-build.mjs";
import { standbyEntryPath } from "../web-failover/standby-release.mjs";

const CANDIDATE = "rcat-web-parity-candidate";
const GATEWAY = "rcat-saas-gateway";
const CONFIG = "cloudflare/web-parity/wrangler.candidate.json";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const ACTION = "REFRESH_PRIVATE_PARITY_CANDIDATE";
function need(condition, message) {
  if (!condition) throw new Error(message);
}

export function isTrustedMainCI(event, env) {
  const run = event?.workflow_run;
  return (
    env.GITHUB_EVENT_NAME === "workflow_run" &&
    env.GITHUB_REPOSITORY === "yiwssx/new-www.rcat.ac.th" &&
    event?.repository?.full_name === env.GITHUB_REPOSITORY &&
    run?.head_repository?.full_name === env.GITHUB_REPOSITORY &&
    run?.name === "CI" &&
    run?.event === "push" &&
    run?.head_branch === "main" &&
    run?.conclusion === "success" &&
    run?.head_sha === env.GITHUB_SHA
  );
}

export function validateRefreshEnvironment(env, event) {
  const automatic = isTrustedMainCI(event, env);
  const manual =
    env.GITHUB_EVENT_NAME === "workflow_dispatch" &&
    UUID.test(env.EXPECTED_CANDIDATE_VERSION || "") &&
    UUID.test(env.EXPECTED_GATEWAY_VERSION || "");
  need(
    env.CONFIRMATION === ACTION &&
      env.GITHUB_ACTIONS === "true" &&
      env.GITHUB_REF === "refs/heads/main" &&
      (manual || automatic) &&
      /^[a-f0-9]{40}$/.test(env.GITHUB_SHA || "") &&
      env.GITHUB_SHA === env.EXPECTED_SHA &&
      /^[a-f0-9]{32}$/.test(env.CLOUDFLARE_ACCOUNT_ID || "") &&
      env.CLOUDFLARE_API_TOKEN &&
      validIngressSecret(env.PARITY_INGRESS_SECRET),
    "Protected exact-revision Candidate refresh required"
  );
}

export function candidateRuntimeImpact(path) {
  return isVercelRuntimeImpactingPath(path) || path.startsWith("cloudflare/web-parity/");
}

export function validateRefreshSnapshot(baseline, current, candidateVersion) {
  const before = JSON.parse(baseline);
  const after = JSON.parse(current);
  before.versions[CANDIDATE] = candidateVersion;
  need(JSON.stringify(before) === JSON.stringify(after), "Provider state changed outside reviewed Candidate");
}

export function validateRefreshBindings(oldBindings, newBindings) {
  const describe = (bindings) => {
    need(Array.isArray(bindings) && bindings.length === 8, "Unexpected Candidate binding inventory");
    const rows = bindings.map(({ name, type, service }) => [name, type, service || ""]).sort();
    const expected = [
      ["ASSETS", "assets", ""],
      ["CANONICAL_API", "service", "rcat-public-api-preview"],
      ["PUBLIC_API", "service", "rcat-public-api-preview"],
      ...[
        "APPS_SCRIPT_BRIDGE_TOKEN",
        "CMS_AUTH_PROXY_SECRET",
        "COMPLAINT_API_URI",
        "GOOGLE_APPS_SCRIPT_URL",
        "PARITY_INGRESS_SECRET"
      ].map((name) => [name, "secret_text", ""])
    ].sort();
    need(JSON.stringify(rows) === JSON.stringify(expected), "Unexpected Candidate bindings or secret metadata");
    return rows;
  };
  describe(oldBindings);
  describe(newBindings);
}

class CandidatePropagationPending extends Error {}

export async function candidateWitness(home, request, expectedEntry, previousEntry, expectedRelease, previousSha) {
  need(home.status === 200, "Candidate document unavailable");
  const html = (await readBounded(home)).toString("utf8");
  documentWitness(home, html);
  const entry = extractAsset(html, /<script\b[^>]*>/gi, 'data-rcat-client-entry="true"', /\bsrc="([^"]+)"/);
  const css = extractAsset(html, /<link\b[^>]*>/gi, 'data-rcat-client-stylesheet="true"', /\bhref="([^"]+)"/);
  if (expectedEntry && expectedEntry !== entry && entry === previousEntry) {
    throw new CandidatePropagationPending("Known previous Candidate still visible");
  }
  need(!expectedEntry || entry === expectedEntry, "Candidate build asset does not match reviewed source");
  for (const [kind, path, media] of [
    ["JS", entry, /javascript/i],
    ["CSS", css, /text\/css/i]
  ]) {
    const r = await request(path);
    try {
      // Report only fixed kinds and failure categories; never response payloads
      // or raw headers. These remain strict, non-retryable asset checks.
      need(r.status === 200, `Candidate ${kind} asset HTTP witness failed`);
      need(r.headers.get("x-rcat-ssr-asset") === "candidate", `Candidate ${kind} asset provenance witness failed`);
      need(media.test(r.headers.get("content-type") || ""), `Candidate ${kind} asset media witness failed`);
      need((await readBounded(r)).length > 0, "Candidate asset is empty");
    } finally {
      if (!r.bodyUsed) await r.body?.cancel().catch(() => undefined);
    }
  }
  if (expectedRelease) {
    const marker = await request("/assets/rcat-parity-release.json");
    try {
      if (marker.status === 404) {
        // Bootstrap from the previously reviewed release that has no manifest.
        throw new CandidatePropagationPending("Known previous Candidate still visible");
      }
      need(
        marker.status === 200 &&
          marker.headers.get("x-rcat-ssr-asset") === "candidate" &&
          /^application\/json(?:\s*;|$)/i.test(marker.headers.get("content-type") || ""),
        "Candidate release marker unavailable"
      );
      const actual = JSON.parse((await readBounded(marker)).toString("utf8"));
      if (actual.sha === previousSha && actual.sha !== expectedRelease.sha) {
        throw new CandidatePropagationPending("Known previous Candidate still visible");
      }
      need(
        Object.keys(expectedRelease).every((key) => actual[key] === expectedRelease[key]),
        "Candidate release marker mismatch"
      );
    } finally {
      if (!marker.bodyUsed) await marker.body?.cancel().catch(() => undefined);
    }
  }
  return entry;
}

// Only retry a fully validated SSR document carrying the exact known alternate
// release entry. Unexpected content, CSP, ingress, provider drift and asset
// failures are never retried or accepted. The same bound applies to rollback.
export async function awaitCandidateWitness(check, sleep = delay, onPending = () => {}) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await check();
    } catch (error) {
      if (!(error instanceof CandidatePropagationPending) || attempt === 3) throw error;
      onPending();
      await sleep(5000);
    }
  }
}

const witnessFailureCodes = new Map([
  ["Known previous Candidate still visible", "PROPAGATION_TIMEOUT"],
  ["Candidate document unavailable", "DOCUMENT_HTTP"],
  ["Candidate build asset does not match reviewed source", "ENTRY_MISMATCH"],
  ["Candidate JS asset HTTP witness failed", "ASSET_JS_HTTP"],
  ["Candidate JS asset provenance witness failed", "ASSET_JS_PROVENANCE"],
  ["Candidate JS asset media witness failed", "ASSET_JS_MEDIA"],
  ["Candidate CSS asset HTTP witness failed", "ASSET_CSS_HTTP"],
  ["Candidate CSS asset provenance witness failed", "ASSET_CSS_PROVENANCE"],
  ["Candidate CSS asset media witness failed", "ASSET_CSS_MEDIA"],
  ["Candidate asset is empty", "ASSET_EMPTY"],
  ["Candidate release marker unavailable", "RELEASE_MARKER_HTTP"],
  ["Candidate release marker mismatch", "RELEASE_MARKER_MISMATCH"],
  ["SSR provenance missing", "SSR_PROVENANCE"],
  ["SSR cache/cookie policy mismatch", "SSR_CACHE_COOKIE"],
  ["SSR document witness missing", "SSR_DOCUMENT"],
  ["SSR document exceeds budget", "SSR_BUDGET"],
  ["SSR CSP nonce missing", "SSR_CSP"],
  ["SSR build asset reference invalid", "SSR_ASSET_REFERENCE"],
  ["Live gateway unavailable", "GATEWAY_HTTP"],
  ["Gateway is not in trusted auto mode", "GATEWAY_MODE"],
  ["Missing automatic fallback provenance", "FAILOVER_PROVENANCE"],
  ["Canonical site unavailable", "CANONICAL_HTTP"],
  ["Provider state changed outside reviewed Candidate", "PROVIDER_DRIFT"],
  [
    "Privacy observability policy mismatch; separately approved settings readback required",
    "OBSERVABILITY_POLICY_REFUSED"
  ],
  ["Candidate deployment failed", "DEPLOY_HTTP"],
  ["Gateway activation readback mismatch", "ACTIVATION_READBACK"],
  ["Active gateway changed during verification", "ACTIVE_CHANGED"],
  ["Rollback readback mismatch", "ROLLBACK_READBACK"]
]);

export function candidateFailureCode(error) {
  return witnessFailureCodes.get(error?.message) ?? "UNCLASSIFIED";
}

export function publicWitnessRequest(path, fetcher = fetch) {
  // A normal CDN HIT may omit the Candidate provenance header even when
  // the bytes match. Use a unique cache key only for the reviewed assets and
  // release marker; all HTTP, provenance and content checks remain strict.
  const url = new URL(SITE_ORIGIN + path);
  if (path === "/assets/rcat-parity-release.json" || /^\/assets\/[\w.-]+-[\w-]+\.(?:js|css)$/.test(path)) {
    url.searchParams.set("rcat_verify", randomUUID());
  }
  return fetcher(url.href, {
    headers: { "Cache-Control": "no-cache" },
    redirect: "error",
    signal: AbortSignal.timeout(30000)
  });
}

async function witness(secret, expectedEntry, previousEntry, expectedRelease, previousSha) {
  const request = (path) => publicWitnessRequest(path);
  const health = await request("/_rcat/saas-health");
  need(health.ok, "Live gateway unavailable");
  const state = await health.json();
  need(
    state.service === GATEWAY && state.configured === true && state.mode === "auto" && state.trustedIngress === true,
    "Gateway is not in trusted auto mode"
  );
  const home = await request("/");
  if (home.headers.get("x-rcat-ssr-mode") === "candidate") {
    need(
      [
        "primary-402",
        "primary-502",
        "primary-503",
        "primary-504",
        "primary-network",
        "primary-version-mismatch",
        "circuit-open"
      ].includes(home.headers.get("x-rcat-failover")),
      "Missing automatic fallback provenance"
    );
    return candidateWitness(home, request, expectedEntry, previousEntry, expectedRelease, previousSha);
  }
  // When Vercel has recovered, do not force it offline. Use the same temporary remote
  // Service Binding mechanism as the existing private-field check; no persistent preview.
  await home.body?.cancel().catch(() => undefined);
  need(home.ok, "Canonical site unavailable");
  const directory = mkdtempSync(join(tmpdir(), "rcat-refresh-field-"));
  let platform;
  try {
    const configPath = join(directory, "wrangler.json");
    writeFileSync(
      configPath,
      JSON.stringify({
        name: "rcat-field-" + randomUUID(),
        compatibility_date: "2026-10-29",
        workers_dev: false,
        preview_urls: false,
        routes: [],
        send_metrics: false,
        services: [{ binding: "CANDIDATE", service: CANDIDATE, remote: true }]
      }),
      { mode: 0o600 }
    );
    const { getPlatformProxy } = await import("wrangler");
    platform = await getPlatformProxy({ configPath, persist: false, remoteBindings: true });
    const direct = (path) => {
      const r = buildFieldRequest(path, secret);
      return platform.env.CANDIDATE.fetch(r.url, {
        method: r.method,
        headers: r.headers,
        redirect: "manual",
        signal: r.signal
      });
    };
    return await candidateWitness(
      await direct("/"),
      direct,
      expectedEntry,
      previousEntry,
      expectedRelease,
      previousSha
    );
  } finally {
    try {
      await platform?.dispose();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}

function emit(line) {
  const path = process.env.RCAT_CANDIDATE_EVIDENCE_PATH;
  need(path, "Missing evidence destination");
  appendFileSync(path, line + "\n", { mode: 0o600 });
}

async function main() {
  const env = process.env;
  const event =
    env.GITHUB_EVENT_NAME === "workflow_run" ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")) : null;
  validateRefreshEnvironment(env, event);
  const automatic = isTrustedMainCI(event, env);
  validatePrivateReleaseConfigs();
  const sha = env.GITHUB_SHA;
  const account = env.CLOUDFLARE_ACCOUNT_ID;
  const token = env.CLOUDFLARE_API_TOKEN;
  const secret = env.PARITY_INGRESS_SECRET;
  const checkedOut = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  need(checkedOut === sha, "Checkout is not the reviewed main revision");
  const checkCurrentMain = () => {
    if (!automatic) return;
    const main = execFileSync(
      "git",
      ["ls-remote", "https://github.com/yiwssx/new-www.rcat.ac.th.git", "refs/heads/main"],
      {
        encoding: "utf8",
        timeout: 20000,
        stdio: ["ignore", "pipe", "ignore"]
      }
    )
      .trim()
      .split(/\s+/)[0];
    need(main === sha, "Main advanced before automatic refresh");
  };
  checkCurrentMain();
  const expectedEntry = standbyEntryPath(readFileSync("dist/index.html", "utf8"));
  const expectedRelease = JSON.parse(readFileSync("dist/assets/rcat-parity-release.json", "utf8"));
  need(
    expectedRelease.schemaVersion === 1 &&
      expectedRelease.provider === "cloudflare" &&
      expectedRelease.environment === "candidate" &&
      expectedRelease.repository === "yiwssx/new-www.rcat.ac.th" &&
      expectedRelease.ref === "main" &&
      expectedRelease.sha === sha &&
      /^[a-f0-9]{64}$/.test(expectedRelease.runtimeFingerprint),
    "Invalid reviewed Candidate release marker"
  );
  const get = createProviderReader(token);
  const script = "/accounts/" + account + "/workers/scripts/" + CANDIDATE;
  const version = async (id) => (await get(script + "/versions/" + id, "worker deployments")).result;
  const active = async () => {
    const result = (await get(script + "/deployments", "worker deployments")).result?.deployments?.[0]?.versions;
    need(
      result?.length === 1 && result[0].percentage === 100 && UUID.test(result[0].version_id),
      "Candidate active version is ambiguous"
    );
    return result[0].version_id;
  };
  const snapshot = () => providerSnapshot(account, token);
  const baseline = await snapshot();
  const versions = JSON.parse(baseline).versions;
  const previous = automatic ? versions[CANDIDATE] : env.EXPECTED_CANDIDATE_VERSION;
  const expectedGateway = automatic ? versions[GATEWAY] : env.EXPECTED_GATEWAY_VERSION;
  need(UUID.test(previous) && UUID.test(expectedGateway), "Invalid current provider identity");
  need(
    versions[CANDIDATE] === previous && versions[GATEWAY] === expectedGateway,
    "Active versions differ from reviewed values"
  );
  const old = await version(previous);
  need(old.id === previous, "Rollback version missing");
  validateRefreshBindings(old.resources?.bindings, old.resources?.bindings);
  const oldSha = /^Private parity candidate ([a-f0-9]{40})$/.exec(old.annotations?.["workers/message"] || "")?.[1];
  if (automatic) {
    need(oldSha, "Active Candidate release source is unverified");
    execFileSync("git", ["merge-base", "--is-ancestor", oldSha, sha], { stdio: "ignore" });
    const paths = execFileSync("git", ["diff", "--name-only", "-z", oldSha, sha], { encoding: "utf8" })
      .split("\0")
      .filter(Boolean);
    if (!paths.some(candidateRuntimeImpact)) {
      emit("CANDIDATE_REFRESH=SKIP; existing Candidate runtime unchanged");
      return;
    }
  }
  validatePrivacyObservability((await get(script + "/settings", "worker settings")).result?.observability);
  const oldEntry = await witness(secret);
  emit("CANDIDATE_REFRESH_PREFLIGHT=PASS; previous version " + previous);

  const dir = mkdtempSync(join(tmpdir(), "rcat-candidate-refresh-"));
  try {
    const outputFile = join(dir, "version.jsonl");
    const childEnv = {
      ...env,
      WRANGLER_OUTPUT_FILE_PATH: outputFile,
      WRANGLER_LOG: "none",
      CLOUDFLARE_SEND_METRICS: "false"
    };
    delete childEnv.PARITY_INGRESS_SECRET;
    // Version upload retains existing secrets; do not re-supply or mutate their values.
    execFileSync(
      "pnpm",
      ["exec", "wrangler", "versions", "upload", "--config", CONFIG, "--message", "Private parity candidate " + sha],
      {
        env: childEnv,
        stdio: "ignore",
        timeout: 180000
      }
    );
    const next = readVersionOutput(readFileSync(outputFile, "utf8"), CANDIDATE);
    const uploaded = await version(next);
    need(
      uploaded.id === next && uploaded.annotations?.["workers/message"] === "Private parity candidate " + sha,
      "Uploaded Candidate source identity mismatch"
    );
    validateRefreshBindings(old.resources?.bindings, uploaded.resources?.bindings);
    validateRefreshSnapshot(baseline, await snapshot(), previous);
    emit("CANDIDATE_REFRESH_UPLOADED=" + next);
    const deploy = async (id) => {
      need([previous, next].includes(id), "Unexpected deployment version");
      if (id === next) checkCurrentMain();
      const r = await fetch("https://api.cloudflare.com/client/v4" + script + "/deployments", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ strategy: "percentage", versions: [{ version_id: id, percentage: 100 }] }),
        redirect: "error",
        signal: AbortSignal.timeout(30000)
      });
      need(r.ok && (await r.json()).success === true, "Candidate deployment failed");
    };
    await guardedTransition({
      previous,
      next,
      returnToPrevious: false,
      activate: deploy,
      active,
      verify: async () => {
        try {
          await awaitCandidateWitness(
            () => witness(secret, expectedEntry, oldEntry, expectedRelease, oldSha),
            delay,
            () => emit("CANDIDATE_REFRESH_PROPAGATION=PENDING")
          );
          validateRefreshSnapshot(baseline, await snapshot(), next);
          validatePrivacyObservability((await get(script + "/settings", "worker settings")).result?.observability);
        } catch (error) {
          emit("CANDIDATE_REFRESH_VERIFY=FAIL; reason " + candidateFailureCode(error));
          throw error;
        }
      },
      restoreVerify: async () => {
        try {
          await awaitCandidateWitness(
            () => witness(secret, oldEntry, expectedEntry),
            delay,
            () => emit("CANDIDATE_REFRESH_ROLLBACK_PROPAGATION=PENDING")
          );
          validateRefreshSnapshot(baseline, await snapshot(), previous);
          emit("CANDIDATE_REFRESH_ROLLBACK=PASS");
        } catch (error) {
          emit("CANDIDATE_REFRESH_ROLLBACK=FAIL; reason " + candidateFailureCode(error));
          throw error;
        }
      }
    });
    emit("CANDIDATE_REFRESH=PASS; source " + sha + "; active " + next);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    emit("CANDIDATE_REFRESH_FAILURE_REASON=" + candidateFailureCode(error));
    emit("CANDIDATE_REFRESH=FAIL; inspect active version and rollback witness before further changes");
    process.exitCode = 1;
  });
}
