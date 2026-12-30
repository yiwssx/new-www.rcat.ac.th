import { validatePrivacyObservability, validatePrivacyObservabilitySource } from "./observability-policy.mjs";
// Manual provider operation. Publishes versions of the EXISTING SaaS gateway;
// no DNS, route, Access, other Worker, canonical data, or trigger mutation.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createProviderReader, validatePrivateReadback } from "./private-release.mjs";
import {
  validIngressSecret,
  SITE_ORIGIN,
  PUBLIC_API_RECEIVER_HEADER,
  PUBLIC_API_RECEIVER_VALUE
} from "./production-boundary.mjs";
import {
  ESERVICE_STATUS_PATH,
  ESERVICE_STATUS_MAX_AGE_MS,
  parseEServiceStatusSnapshot
} from "../../shared/eserviceReachability.ts";
import { readBounded } from "./private-field.mjs";

const GATEWAY = "rcat-saas-gateway";
const CANDIDATE = "rcat-web-parity-candidate";
const PRIVATE_GATEWAY = "rcat-controlled-parity-gateway-candidate";
const OTHER = [CANDIDATE, PRIVATE_GATEWAY, "rcat-public-api-preview", "rcat-web-standby"];
const CONFIG = "cloudflare/web-parity/wrangler.live-gateway.json";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const PRIMARY = "ACTIVATE_CONTROLLED_GATEWAY_PRIMARY";
const ABA = "LIVE_CONTROLLED_GATEWAY_ABA";
const AUTO = "ACTIVATE_AUTOMATIC_PUBLIC_FAILOVER";
const REFRESH = "REFRESH_CONTROLLED_GATEWAY_PRIMARY";
const REFRESH_AUTO = "REFRESH_CONTROLLED_GATEWAY_AUTO";
const REFRESH_AUTO_OUTAGE = "REFRESH_CONTROLLED_GATEWAY_AUTO_OUTAGE";
function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

// A normal code refresh must retain the exact live mode; it is never a failover drill.
export function resolveLiveGatewayOperation(action) {
  if (action === PRIMARY) return { oldMode: "legacy", mode: "primary", returnToPrevious: false };
  if (action === REFRESH) return { oldMode: "primary", mode: "primary", returnToPrevious: false };
  if (action === REFRESH_AUTO || action === REFRESH_AUTO_OUTAGE)
    return { oldMode: "auto", mode: "auto", returnToPrevious: false };
  if (action === AUTO) return { oldMode: "primary", mode: "auto", returnToPrevious: false };
  if (action === ABA) return { oldMode: "primary", mode: "standby", returnToPrevious: true };
  throw new Error("Protected exact-revision live operation required");
}

export function validateLiveConfig(cfg) {
  requireCondition(
    cfg?.name === GATEWAY &&
      cfg.main === "live-gateway.mjs" &&
      cfg.compatibility_date === "2026-10-29" &&
      JSON.stringify(cfg.compatibility_flags) === JSON.stringify(["nodejs_compat"]) &&
      JSON.stringify(cfg.vars) === JSON.stringify({ PARITY_MODE: "primary" }) &&
      JSON.stringify(cfg.services) === JSON.stringify([{ binding: "PARITY", service: CANDIDATE }]) &&
      Object.keys(cfg).every((k) =>
        [
          "$schema",
          "name",
          "main",
          "compatibility_date",
          "compatibility_flags",
          "send_metrics",
          "vars",
          "services",
          "observability"
        ].includes(k)
      ),
    "Unsafe live gateway configuration"
  );
  validatePrivacyObservabilitySource(cfg.observability);
}

export function validateUploadedBindings(bindings, mode) {
  requireCondition(
    Array.isArray(bindings) &&
      bindings.length === 3 &&
      bindings.some((b) => b.name === "PARITY_MODE" && b.type === "plain_text" && b.text === mode) &&
      bindings.some((b) => b.name === "PARITY_INGRESS_SECRET" && b.type === "secret_text") &&
      bindings.some((b) => b.name === "PARITY" && b.type === "service" && b.service === CANDIDATE),
    "Unexpected uploaded gateway bindings"
  );
}

export function readVersionOutput(output, expectedWorker = GATEWAY) {
  const entries = output
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((row) => JSON.parse(row));
  const uploads = entries.filter((entry) => entry.type === "version-upload");
  requireCondition(
    uploads.length === 1 &&
      uploads[0].version === 1 &&
      uploads[0].worker_name === expectedWorker &&
      uploads[0].worker_name_overridden === false &&
      UUID.test(uploads[0].version_id),
    "Unexpected Wrangler version output"
  );
  return uploads[0].version_id;
}

// A failed or ambiguous activation is never retried. Recover only if our own
// version is active; do not overwrite a concurrent operator's different version.
export async function guardedTransition({ previous, next, returnToPrevious, activate, active, verify, restoreVerify }) {
  requireCondition(UUID.test(previous) && UUID.test(next) && previous !== next, "Invalid transition versions");
  requireCondition((await active()) === previous, "Active gateway changed before mutation");
  let passed = false;
  try {
    await activate(next);
    requireCondition((await active()) === next, "Gateway activation readback mismatch");
    await verify();
    requireCondition((await active()) === next, "Active gateway changed during verification");
    passed = true;
  } finally {
    if (!passed || returnToPrevious) {
      const current = await active();
      if (current === next) {
        await activate(previous);
      } else {
        requireCondition(current === previous, "Concurrent gateway change; manual reconciliation required");
      }
      requireCondition((await active()) === previous, "Rollback readback mismatch");
      await restoreVerify();
    }
  }
}

// The indexing repair must be witnessed on the newly activated healthy primary,
// not a standby fallback. This is deliberately not required on rollback.
export function validateIndexablePrimaryWitness(response) {
  requireCondition(
    response.status === 200 &&
      /text\/html/i.test(response.headers.get("content-type") || "") &&
      response.headers.get("x-rcat-ssr-mode") !== "candidate" &&
      !response.headers.has("x-rcat-failover") &&
      !response.headers.has("x-robots-tag"),
    "Canonical primary indexing witness failed"
  );
}

export function validateSitemapPrimaryWitness(response) {
  requireCondition(
    response.status === 200 &&
      /^application\/xml(?:\s*;|$)/i.test(response.headers.get("content-type") || "") &&
      ["live", "memory-cache", "last-known-good", "static-fallback"].includes(
        response.headers.get("x-rcat-sitemap-mode")
      ) &&
      !response.headers.has("x-rcat-failover") &&
      !response.headers.has("x-rcat-gateway") &&
      !response.headers.has("x-vercel-error") &&
      !response.headers.has("x-robots-tag"),
    "Canonical primary sitemap witness failed"
  );
}

const FALLBACK_REASONS = [
  "primary-402",
  "primary-502",
  "primary-503",
  "primary-504",
  "primary-network",
  "circuit-open"
];
export async function validateEServiceCanonicalApiWitness(response, now = Date.now()) {
  requireCondition(
    response.status === 200 &&
      /^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") || "") &&
      response.headers.get(PUBLIC_API_RECEIVER_HEADER) === PUBLIC_API_RECEIVER_VALUE &&
      response.headers.get("Cache-Control") === "no-store" &&
      !response.headers.has("X-RCAT-Failover") &&
      !response.headers.has("X-RCAT-Gateway") &&
      !response.headers.has("X-Vercel-Error"),
    "E-Service canonical Public API response unavailable"
  );
  const snapshot = parseEServiceStatusSnapshot(JSON.parse((await readBounded(response)).toString("utf8")));
  requireCondition(
    snapshot &&
      now - snapshot.checkedAt <= ESERVICE_STATUS_MAX_AGE_MS &&
      snapshot.checkedAt <= now + 60000 &&
      Object.keys(snapshot.statuses).length > 0,
    "E-Service canonical Public API snapshot missing or stale"
  );
}

async function liveWitness(
  mode,
  {
    allowPrimaryOutage = false,
    requireIndexablePrimary = false,
    requireCandidateOutage = false,
    requireEServiceCanonicalApi = false
  } = {}
) {
  // Operational readback only. No browser script, cookies, protected fixture or writes.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(SITE_ORIGIN + "/_rcat/saas-health", {
        headers: { "Cache-Control": "no-cache" },
        redirect: "error",
        signal: AbortSignal.timeout(15000)
      });
      requireCondition(r.ok, "Live health unavailable");
      const json = await r.json();
      requireCondition(json.service === GATEWAY && json.configured === true, "Live gateway marker absent");
      if (mode === "legacy")
        requireCondition(json.status === "not-routed" && !json.mode, "Legacy gateway health mismatch");
      else
        requireCondition(
          json.mode === mode && json.trustedIngress === true,
          "Live gateway mode or trusted ingress unavailable"
        );
      const home = await fetch(SITE_ORIGIN + "/", {
        headers: { "Cache-Control": "no-cache" },
        redirect: "error",
        signal: AbortSignal.timeout(20000)
      });
      if (
        allowPrimaryOutage &&
        mode === "primary" &&
        ([502, 503, 504].includes(home.status) ||
          (home.status === 402 && home.headers.get("x-vercel-error") === "DEPLOYMENT_DISABLED"))
      ) {
        await home.body?.cancel().catch(() => undefined);
        console.log("LIVE_GATEWAY_WITNESS=PRIMARY_UNAVAILABLE; exact gateway health confirmed");
        return;
      }
      requireCondition(home.ok && /text\/html/i.test(home.headers.get("content-type") || ""), "Public SSR unavailable");
      const reader = home.body.getReader();
      let length = 0;
      const chunks = [];
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          length += value.length;
          requireCondition(length <= 2 * 1024 * 1024, "SSR response exceeds budget");
          chunks.push(value);
        }
      } finally {
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
      const html = Buffer.concat(chunks).toString("utf8");
      requireCondition(html.includes('data-rcat-ssr="true"'), "Live SSR marker absent");
      if (mode === "standby")
        requireCondition(home.headers.get("x-rcat-ssr-mode") === "candidate", "Standby provenance missing");
      else if (mode === "primary")
        requireCondition(home.headers.get("x-rcat-ssr-mode") !== "candidate", "Unexpected standby provenance");
      else if (mode === "auto" && home.headers.get("x-rcat-ssr-mode") === "candidate")
        requireCondition(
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
      if (requireCandidateOutage)
        requireCondition(
          mode === "auto" &&
            home.headers.get("x-rcat-ssr-mode") === "candidate" &&
            FALLBACK_REASONS.includes(home.headers.get("x-rcat-failover")),
          "Natural outage Candidate witness required"
        );
      if (requireEServiceCanonicalApi) {
        const status = await fetch(SITE_ORIGIN + ESERVICE_STATUS_PATH, {
          headers: { "Cache-Control": "no-cache" },
          redirect: "error",
          signal: AbortSignal.timeout(20000)
        });
        try {
          await validateEServiceCanonicalApiWitness(status);
        } finally {
          if (!status.bodyUsed) await status.body?.cancel().catch(() => undefined);
        }
      }
      if (requireIndexablePrimary) {
        validateIndexablePrimaryWitness(home);
        const sitemap = await fetch(SITE_ORIGIN + "/sitemap.xml", {
          headers: { "Cache-Control": "no-cache" },
          redirect: "error",
          signal: AbortSignal.timeout(20000)
        });
        try {
          validateSitemapPrimaryWitness(sitemap);
        } finally {
          await sitemap.body?.cancel().catch(() => undefined);
        }
      }
      console.log("LIVE_GATEWAY_WITNESS=PASS " + mode);
      return;
    } catch {
      if (attempt === 0) await new Promise((r) => setTimeout(r, 5000));
    }
  }
  throw new Error("Live operational witness failed");
}

async function main() {
  const env = process.env;
  const action = env.CONFIRMATION;
  const operation = resolveLiveGatewayOperation(action);
  const previous = env.EXPECTED_GATEWAY_VERSION;
  const candidateVersion = env.EXPECTED_CANDIDATE_VERSION;
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token, PARITY_INGRESS_SECRET: secret } = env;
  requireCondition(
    env.GITHUB_ACTIONS === "true" &&
      env.GITHUB_REF === "refs/heads/main" &&
      env.GITHUB_EVENT_NAME === "workflow_dispatch" &&
      env.GITHUB_SHA === env.EXPECTED_SHA &&
      /^[a-f0-9]{40}$/.test(env.GITHUB_SHA || "") &&
      UUID.test(previous || "") &&
      UUID.test(candidateVersion || "") &&
      /^[a-f0-9]{32}$/.test(account || "") &&
      token &&
      validIngressSecret(secret),
    "Protected exact-revision live operation required"
  );
  validateLiveConfig(JSON.parse(readFileSync(CONFIG, "utf8")));
  const get = createProviderReader(token);
  const base = "/accounts/" + account;
  const script = (name) => base + "/workers/scripts/" + name;
  const active = async (name = GATEWAY) => {
    const d = (await get(script(name) + "/deployments", "worker deployments")).result?.deployments?.[0]?.versions;
    requireCondition(
      Array.isArray(d) && d.length === 1 && d[0].percentage === 100 && UUID.test(d[0].version_id),
      "Unexpected active Worker version"
    );
    return d[0].version_id;
  };
  const snapshot = async () => {
    const z = await get("/zones?account.id=" + account + "&per_page=50", "zone inventory");
    requireCondition(z.result_info?.total_pages === 1 && Array.isArray(z.result), "Incomplete zone inventory");
    let routeCount = 0;
    const routeRows = [];
    for (const zone of z.result) {
      requireCondition(/^[a-f0-9]{32}$/.test(zone.id), "Invalid zone identity");
      const r = (await get("/zones/" + zone.id + "/workers/routes", "worker routes")).result;
      requireCondition(
        Array.isArray(r) && !r.some((x) => [CANDIDATE, PRIVATE_GATEWAY].includes(x.script)),
        "Private Worker route enabled"
      );
      for (const row of r) {
        if (row.script === GATEWAY) {
          requireCondition(
            zone.name === "rcat.dpdns.org" && row.pattern === "edge.rcat.dpdns.org/*",
            "Unexpected live gateway route"
          );
          routeCount++;
        }
        routeRows.push([zone.name, row.pattern, row.script]);
      }
    }
    requireCondition(routeCount === 1, "Expected existing SaaS route missing");
    const domains = (await get(base + "/workers/domains", "worker domains")).result;
    requireCondition(
      Array.isArray(domains) && !domains.some((d) => [CANDIDATE, PRIVATE_GATEWAY, GATEWAY].includes(d.service)),
      "Unexpected Worker custom domain"
    );
    const endpoint = (await get(script(GATEWAY) + "/subdomain", "worker subdomain")).result;
    for (const name of [CANDIDATE, PRIVATE_GATEWAY]) {
      const settings = (await get(script(name) + "/settings", "worker settings")).result;
      if (name === CANDIDATE) validatePrivacyObservability(settings?.observability);
      validatePrivateReadback(
        name,
        (await get(script(name) + "/subdomain", "worker subdomain")).result,
        settings,
        (await get(script(name) + "/secrets", "worker secret metadata")).result
      );
    }
    const versions = Object.fromEntries(await Promise.all(OTHER.map(async (name) => [name, await active(name)])));
    requireCondition(versions[CANDIDATE] === candidateVersion, "Candidate version changed");
    return JSON.stringify({
      versions,
      endpoint,
      routes: routeRows.sort(),
      domains: domains.map((d) => [d.hostname, d.service]).sort()
    });
  };
  const baseline = await snapshot();
  validatePrivacyObservability((await get(script(GATEWAY) + "/settings", "worker settings")).result?.observability);
  requireCondition((await active()) === previous, "Expected live gateway version changed");
  const { oldMode, mode, returnToPrevious } = operation;
  if (oldMode !== "legacy")
    validateUploadedBindings(
      (await get(script(GATEWAY) + "/versions/" + previous, "worker deployments")).result?.resources?.bindings,
      oldMode
    );
  await liveWitness(oldMode, {
    allowPrimaryOutage: action === AUTO,
    requireCandidateOutage: action === REFRESH_AUTO_OUTAGE
  });
  console.log("LIVE_GATEWAY_PREFLIGHT=PASS route, candidate, rollback and current gateway verified");
  console.log("LIVE_GATEWAY_ROLLBACK_VERSION " + previous);

  const dir = mkdtempSync(join(tmpdir(), "rcat-live-gateway-"));
  try {
    const secretFile = join(dir, "gateway.json");
    const outputFile = join(dir, "version.jsonl");
    writeFileSync(secretFile, JSON.stringify({ PARITY_INGRESS_SECRET: secret }), { mode: 0o600, flag: "wx" });
    const childEnv = {
      ...env,
      WRANGLER_OUTPUT_FILE_PATH: outputFile,
      WRANGLER_LOG: "none",
      CLOUDFLARE_SEND_METRICS: "false"
    };
    delete childEnv.PARITY_INGRESS_SECRET;
    try {
      execFileSync(
        "pnpm",
        [
          "exec",
          "wrangler",
          "versions",
          "upload",
          "--config",
          CONFIG,
          "--var",
          "PARITY_MODE:" + mode,
          "--secrets-file",
          secretFile,
          "--message",
          "Controlled live gateway " + mode + " " + env.GITHUB_SHA
        ],
        { env: childEnv, stdio: "ignore", timeout: 180000 }
      );
    } catch {
      throw new Error("Gateway version upload failed; no activation requested");
    }
    const next = readVersionOutput(readFileSync(outputFile, "utf8"));
    const version = (await get(script(GATEWAY) + "/versions/" + next, "worker deployments")).result;
    requireCondition(version?.id === next, "Uploaded version identity absent");
    validateUploadedBindings(version.resources?.bindings, mode);
    requireCondition((await snapshot()) === baseline, "Provider state changed before activation");
    console.log("LIVE_GATEWAY_UPLOADED_VERSION " + next);
    const deploy = async (versionId) => {
      requireCondition([previous, next].includes(versionId), "Unauthorized deployment version");
      // Only this existing gateway's version deployment endpoint is mutable.
      const r = await fetch("https://api.cloudflare.com/client/v4" + script(GATEWAY) + "/deployments", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ strategy: "percentage", versions: [{ version_id: versionId, percentage: 100 }] }),
        redirect: "error",
        signal: AbortSignal.timeout(30000)
      });
      requireCondition(r.ok && (await r.json()).success === true, "Provider gateway deployment failed");
    };
    const verify = async (expected, { requireIndexablePrimary = false, requireOutage = false } = {}) => {
      await liveWitness(expected, {
        allowPrimaryOutage: action === AUTO && expected === oldMode,
        requireIndexablePrimary,
        requireCandidateOutage: requireOutage,
        requireEServiceCanonicalApi: requireOutage
      });
      requireCondition((await snapshot()) === baseline, "Provider state changed during activation");
      validatePrivacyObservability((await get(script(GATEWAY) + "/settings", "worker settings")).result?.observability);
    };
    await guardedTransition({
      previous,
      next,
      returnToPrevious,
      activate: deploy,
      active,
      verify: () =>
        verify(mode, {
          requireIndexablePrimary: action === REFRESH_AUTO,
          requireOutage: action === REFRESH_AUTO_OUTAGE
        }),
      restoreVerify: () => verify(oldMode)
    });
    console.log(
      "LIVE_GATEWAY_OPERATION=PASS " +
        (returnToPrevious
          ? "primary-standby-primary (read-only witnesses)"
          : action === REFRESH
            ? "primary refreshed"
            : action === REFRESH_AUTO
              ? "automatic public failover refreshed; canonical primary indexing witness PASS"
              : action === REFRESH_AUTO_OUTAGE
                ? "automatic public failover refreshed during natural outage; E-Service snapshot PASS"
                : action === AUTO
                  ? "automatic public failover activated"
                  : "primary activated")
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    if (error?.message === "Privacy observability policy mismatch; separately approved settings readback required")
      console.error("LIVE_GATEWAY_OBSERVABILITY=REFUSED; separately approved settings readback required");
    // All inputs, API bodies, raw SDK logs and provider metadata stay private.
    console.error("LIVE_GATEWAY_OPERATION=FAIL; inspect active version and rollback witness before further changes");
    process.exitCode = 1;
  });
}
