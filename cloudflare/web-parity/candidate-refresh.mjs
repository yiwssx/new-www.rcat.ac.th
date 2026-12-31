import { validatePrivacyObservability } from "./observability-policy.mjs";
// Refresh only the existing private SSR Candidate, using the protected main checkout.
// No gateway mode/route, D1, secret, standby or Vercel changes.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { URL, fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createProviderReader, validatePrivateReleaseConfigs } from "./private-release.mjs";
import { guardedTransition, readVersionOutput } from "./live-gateway-release.mjs";
import { buildFieldRequest, documentWitness, extractAsset, providerSnapshot, readBounded } from "./private-field.mjs";
import { SITE_ORIGIN, validIngressSecret } from "./production-boundary.mjs";
import { runtimeFingerprint } from "../../scripts/public-release-fingerprint.mjs";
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

// ASVS 16.2.1, 16.2.5: only report closed categories and HTTP status. Never echo paths, query strings,
// request IDs, cookies, provider headers, error bodies or untrusted marker values.
function responseEvidence(kind, response) {
  const cache = response.headers.get("cf-cache-status");
  const knownCache = ["HIT", "MISS", "BYPASS", "DYNAMIC", "EXPIRED", "REVALIDATED", "STALE"].includes(cache);
  const candidate = response.headers.get("x-rcat-ssr-asset") === "candidate";
  const gateway = response.headers.has("x-rcat-gateway");
  const failover = response.headers.has("x-rcat-failover");
  return `kind=${kind} http=${response.status} candidate=${candidate} cache=${knownCache ? cache : "unknown"} gateway=${gateway} failover=${failover}`;
}

async function checkMarker(request, expected, alternate, stage, report) {
  const response = await request("/assets/rcat-parity-release.json");
  try {
    report(responseEvidence(stage, response));
    need(
      response.status === 200 &&
        response.headers.get("x-rcat-ssr-asset") === "candidate" &&
        /^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") || ""),
      "Candidate release marker unavailable"
    );
    const body = await readBounded(response);
    let actual;
    try {
      actual = JSON.parse(body.toString("utf8"));
    } catch {
      throw new Error("Candidate release marker mismatch");
    }
    const matches = (release) => release && Object.keys(release).every((key) => actual?.[key] === release[key]);
    const identity = matches(expected) ? "expected" : matches(alternate) ? "alternate" : "unknown";
    report(`kind=${stage} identity=${identity}`);
    if (identity === "alternate") throw new CandidatePropagationPending("Known previous Candidate still visible");
    need(identity === "expected", "Candidate release marker mismatch");
  } finally {
    if (!response.bodyUsed) await response.body?.cancel().catch(() => undefined);
  }
}

export async function candidateWitness(
  home,
  request,
  expectedEntry,
  previousEntry,
  expectedRelease,
  alternateRelease,
  report = () => {}
) {
  report(`kind=HTML http=${home.status}`);
  need(home.status === 200, "Candidate document unavailable");
  const html = (await readBounded(home)).toString("utf8");
  documentWitness(home, html);
  const entry = extractAsset(html, /<script\b[^>]*>/gi, 'data-rcat-client-entry="true"', /\bsrc="([^"]+)"/);
  const css = extractAsset(html, /<link\b[^>]*>/gi, 'data-rcat-client-stylesheet="true"', /\bhref="([^"]+)"/);
  const identity = !expectedEntry
    ? "baseline"
    : entry === expectedEntry
      ? "expected"
      : entry === previousEntry
        ? "alternate"
        : "unknown";
  report(`kind=HTML entry=${identity} entryHash=${createHash("sha256").update(entry).digest("hex")}`);
  need(identity !== "unknown", "Candidate build asset does not match reviewed source");
  // Service binding requests are independently routed. A valid HTML entry alone
  // cannot prove which release's asset set is visible, even during rollback.
  if (expectedRelease) await checkMarker(request, expectedRelease, alternateRelease, "BEFORE", report);
  if (identity === "alternate") throw new CandidatePropagationPending("Known previous Candidate still visible");
  for (const [kind, path, media] of [
    ["JS", entry, /javascript/i],
    ["CSS", css, /text\/css/i]
  ]) {
    const r = await request(path);
    try {
      report(responseEvidence(kind, r));
      need(r.status === 200, `Candidate ${kind} asset HTTP witness failed`);
      need(r.headers.get("x-rcat-ssr-asset") === "candidate", `Candidate ${kind} asset provenance witness failed`);
      need(media.test(r.headers.get("content-type") || ""), `Candidate ${kind} asset media witness failed`);
      need((await readBounded(r)).length > 0, "Candidate asset is empty");
    } finally {
      if (!r.bodyUsed) await r.body?.cancel().catch(() => undefined);
    }
  }
  if (expectedRelease) await checkMarker(request, expectedRelease, alternateRelease, "AFTER", report);
  return entry;
}

// #905: four observations in 15 s exhausted during a 20.45 s transition.
// Keep four observations, spreading only known alternate visibility over 30 s.
// HTTP, provenance, media, unknown identities and security failures are final.
export async function awaitCandidateWitness(check, sleep = delay, onPending = () => {}) {
  const waits = [5000, 10000, 15000];
  for (let attempt = 0; attempt <= waits.length; attempt++) {
    try {
      return await check(attempt + 1);
    } catch (error) {
      if (!(error instanceof CandidatePropagationPending) || attempt >= waits.length) throw error;
      onPending();
      await sleep(waits[attempt]);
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

export function publicWitnessRequest(path, fetcher = globalThis.fetch) {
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
    signal: globalThis.AbortSignal.timeout(30000)
  });
}

async function witness(secret, phase, attempt, expected, alternate) {
  const report = (line) =>
    emit(`CANDIDATE_REFRESH_OBSERVATION utc=${new Date().toISOString()} phase=${phase} attempt=${attempt} ${line}`);
  // The provider readback precedes this phase. It does not pin individual edge GETs.
  report(
    `controlVersion=${expected.version} targetSha=${expected.release.sha} fingerprint=${expected.release.runtimeFingerprint}`
  );
  const inspect = (home, get, route) =>
    candidateWitness(home, get, expected.entry, alternate?.entry, expected.release, alternate?.release, (line) =>
      report(`route=${route} ${line}`)
    );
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
    return inspect(home, request, "public");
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
    return await inspect(await direct("/"), direct, "private");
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
  emit("CANDIDATE_REFRESH_TARGET_ENTRY_HASH=" + createHash("sha256").update(expectedEntry).digest("hex"));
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
  need(oldSha, "Active Candidate release source is unverified");
  if (automatic) {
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
  // Full Git history is already required for the trusted-main impact check.
  // Pin restoration to the annotated source, not merely its JS filename.
  const oldRelease = {
    ...expectedRelease,
    sha: oldSha,
    runtimeFingerprint: runtimeFingerprint(execFileSync("git", ["ls-tree", "-rz", oldSha], { encoding: "utf8" }))
  };
  const baselineTarget = { version: previous, release: oldRelease };
  const oldEntry = await witness(secret, "preflight", 1, baselineTarget);
  const rollbackTarget = { ...baselineTarget, entry: oldEntry };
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
    const target = { version: next, entry: expectedEntry, release: expectedRelease };
    emit("CANDIDATE_REFRESH_UPLOADED=" + next);
    const deploy = async (id) => {
      need([previous, next].includes(id), "Unexpected deployment version");
      if (id === next) checkCurrentMain();
      const r = await globalThis.fetch("https://api.cloudflare.com/client/v4" + script + "/deployments", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ strategy: "percentage", versions: [{ version_id: id, percentage: 100 }] }),
        redirect: "error",
        signal: globalThis.AbortSignal.timeout(30000)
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
            (attempt) => witness(secret, "activation", attempt, target, rollbackTarget),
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
            (attempt) => witness(secret, "rollback", attempt, rollbackTarget, target),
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
