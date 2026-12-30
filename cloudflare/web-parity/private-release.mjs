import { validatePrivacyObservabilitySource } from "./observability-policy.mjs";
// Initial private provisioning only. Never changes a route, domain, existing
// Worker or D1. Called only by the protected main-only manual release workflow.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validIngressSecret } from "./production-boundary.mjs";
import candidate from "./wrangler.candidate.json" with { type: "json" };
import gateway from "./wrangler.controlled-gateway.json" with { type: "json" };

const existing = ["rcat-public-api-preview", "rcat-web-standby", "rcat-saas-gateway"];
const targets = [candidate.name, gateway.name];

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

// ASVS 13.1.1, 4.1.3: refuse unexpected configuration or an existing target.
// The first provisioning transaction cannot repurpose a previously routed Worker.
export function validatePrivateReleaseConfigs() {
  validatePrivacyObservabilitySource(candidate.observability);
  for (const config of [candidate, gateway]) {
    requireCondition(
      config.workers_dev === false &&
        config.preview_urls === false &&
        Array.isArray(config.routes) &&
        config.routes.length === 0 &&
        !config.d1_databases &&
        !config.route &&
        !config.env &&
        !config.triggers,
      "Private Worker configuration changed"
    );
  }
  requireCondition(
    candidate.name === "rcat-web-parity-candidate" &&
      gateway.name === "rcat-controlled-parity-gateway-candidate" &&
      gateway.vars?.PARITY_MODE === "primary",
    "Unexpected release target or mode"
  );
  requireCondition(
    JSON.stringify(candidate.services) ===
      JSON.stringify([
        { binding: "PUBLIC_API", service: existing[0] },
        { binding: "CANONICAL_API", service: existing[0] }
      ]) && JSON.stringify(gateway.services) === JSON.stringify([{ binding: "PARITY", service: candidate.name }]),
    "Candidate binding configuration changed"
  );
}

export function validateInitialInventory(names) {
  validatePrivateReleaseConfigs();
  requireCondition(
    Array.isArray(names) && existing.every((name) => names.includes(name)),
    "Canonical Worker identity missing"
  );
  requireCondition(
    targets.every((name) => !names.includes(name)),
    "Candidate already exists; stop for reviewed reconciliation"
  );
}

function approvedScriptUrl(raw) {
  try {
    const url = new URL(raw);
    return url.origin === "https://script.google.com" &&
      /^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
      ? url.href
      : null;
  } catch {
    return null;
  }
}

// ASVS 13.1.1: fail closed before any upload if approved server-only configuration
// is missing. Neither values nor hashes are printed. No credentials in Vite.
export function releaseSecrets(env) {
  const {
    PARITY_INGRESS_SECRET,
    CMS_AUTH_PROXY_SECRET,
    GOOGLE_APPS_SCRIPT_URL,
    APPS_SCRIPT_BRIDGE_TOKEN,
    COMPLAINT_API_URI
  } = env;
  requireCondition(validIngressSecret(PARITY_INGRESS_SECRET), "Missing or invalid private ingress secret");
  requireCondition(
    typeof CMS_AUTH_PROXY_SECRET === "string" &&
      CMS_AUTH_PROXY_SECRET.trim() &&
      typeof APPS_SCRIPT_BRIDGE_TOKEN === "string" &&
      APPS_SCRIPT_BRIDGE_TOKEN.trim(),
    "Missing canonical bridge credentials"
  );
  const media = approvedScriptUrl(GOOGLE_APPS_SCRIPT_URL);
  const complaint = approvedScriptUrl(COMPLAINT_API_URI);
  requireCondition(
    media && complaint && media !== complaint,
    "Missing or invalid distinct approved Apps Script endpoints"
  );
  return {
    candidate: {
      PARITY_INGRESS_SECRET,
      CMS_AUTH_PROXY_SECRET,
      GOOGLE_APPS_SCRIPT_URL: media,
      APPS_SCRIPT_BRIDGE_TOKEN,
      COMPLAINT_API_URI: complaint
    },
    gateway: { PARITY_INGRESS_SECRET }
  };
}

export function validatePrivateReadback(name, subdomain, settings, secrets) {
  requireCondition(subdomain?.enabled === false && subdomain?.previews_enabled === false, "Public endpoint enabled");
  const bindings = settings?.bindings;
  requireCondition(Array.isArray(bindings) && !bindings.some((b) => b.type === "d1"), "Unexpected resource binding");
  const config = name === candidate.name ? candidate : name === gateway.name ? gateway : null;
  requireCondition(config, "Unknown Candidate");
  if (name === candidate.name)
    requireCondition(
      bindings.some((b) => b.type === "assets" && b.name === "ASSETS"),
      "Asset binding missing"
    );
  const serviceBindings = bindings.filter((b) => b.type === "service");
  requireCondition(
    serviceBindings.length === config.services.length &&
      config.services.every((s) => serviceBindings.some((b) => b.name === s.binding && b.service === s.service)),
    "Provider service binding mismatch"
  );
  requireCondition(
    Array.isArray(secrets) && secrets.every((s) => s.type === "secret_text"),
    "Unexpected secret metadata"
  );
  const secretNames = new Set(secrets.map((s) => s.name));
  const required =
    name === candidate.name
      ? [
          "PARITY_INGRESS_SECRET",
          "CMS_AUTH_PROXY_SECRET",
          "GOOGLE_APPS_SCRIPT_URL",
          "APPS_SCRIPT_BRIDGE_TOKEN",
          "COMPLAINT_API_URI"
        ]
      : ["PARITY_INGRESS_SECRET"];
  requireCondition(
    required.every((s) => secretNames.has(s)),
    "Missing private Worker secret"
  );
  if (name === gateway.name)
    requireCondition(
      bindings.some((b) => b.name === "PARITY_MODE" && b.type === "plain_text" && b.text === "primary"),
      "Gateway not primary"
    );
}

// ASVS 16.2.5, 16.4.1, 16.5.1–3: use fixed operation labels and HTTP status only.
const providerOperations = new Set([
  "worker inventory",
  "worker domains",
  "zone inventory",
  "worker routes",
  "worker deployments",
  "worker subdomain",
  "worker settings",
  "worker secret metadata"
]);

export function createProviderReader(token, fetchImpl = fetch) {
  return async (apiPath, operation) => {
    requireCondition(providerOperations.has(operation), "Unknown provider readback operation");
    const diagnostic = "Provider readback failed: " + operation;
    let response;
    try {
      response = await fetchImpl("https://api.cloudflare.com/client/v4" + apiPath, {
        headers: { Authorization: "Bearer " + token },
        redirect: "error",
        signal: AbortSignal.timeout(30000)
      });
    } catch {
      throw new Error(diagnostic + " (request failed)");
    }
    requireCondition(response.ok, diagnostic + " (HTTP " + response.status + ")");
    let body;
    try {
      body = await response.json();
    } catch {
      throw new Error(diagnostic + " (invalid JSON, HTTP " + response.status + ")");
    }
    requireCondition(body?.success === true, diagnostic + " (unsuccessful response, HTTP " + response.status + ")");
    return body;
  };
}

async function main() {
  const [stage, directory] = process.argv.slice(2);
  requireCondition(["prepare", "verify"].includes(stage) && directory, "Invalid release stage");
  requireCondition(
    process.env.GITHUB_ACTIONS === "true" &&
      process.env.GITHUB_REF === "refs/heads/main" &&
      process.env.GITHUB_EVENT_NAME === "workflow_dispatch",
    "Protected manual main-only release required"
  );
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  requireCondition(/^[a-f0-9]{32}$/.test(account || "") && token, "Missing protected provider credentials");
  const get = createProviderReader(token);
  const api = async (suffix, operation) => (await get("/accounts/" + account + suffix, operation)).result;
  const checkRoutes = async () => {
    const zones = await get("/zones?account.id=" + account + "&per_page=50", "zone inventory");
    requireCondition(
      Array.isArray(zones.result) && zones.result_info?.total_pages === 1,
      "Cannot verify complete zone inventory"
    );
    for (const zone of zones.result) {
      requireCondition(/^[a-f0-9]{32}$/.test(zone.id), "Invalid provider zone identity");
      const routes = await get("/zones/" + zone.id + "/workers/routes", "worker routes");
      requireCondition(
        Array.isArray(routes.result) && !routes.result.some((r) => targets.includes(r.script)),
        "Unexpected Candidate route"
      );
    }
  };
  const versions = async (name) => {
    const result = await api("/workers/scripts/" + name + "/deployments", "worker deployments");
    const active = result?.deployments?.[0]?.versions;
    requireCondition(
      Array.isArray(active) && active.length === 1 && active[0].percentage === 100,
      "Expected one active Worker version"
    );
    return active[0].version_id;
  };
  const snapshot = async () =>
    Object.fromEntries(await Promise.all(existing.map(async (name) => [name, await versions(name)])));
  if (stage === "prepare") {
    const secrets = releaseSecrets(process.env);
    const scripts = await api("/workers/scripts", "worker inventory");
    validateInitialInventory(scripts.map((s) => s.id));
    const domains = await api("/workers/domains", "worker domains");
    requireCondition(
      Array.isArray(domains) && !domains.some((d) => targets.includes(d.service)),
      "Unexpected Candidate domain"
    );
    await checkRoutes();
    const baseline = await snapshot();
    writeFileSync(join(directory, "baseline.json"), JSON.stringify(baseline), { mode: 0o600, flag: "wx" });
    for (const [name, data] of Object.entries(secrets)) {
      writeFileSync(join(directory, name + ".json"), JSON.stringify(data), { mode: 0o600, flag: "wx" });
    }
    console.log(
      "PRIVATE_RELEASE_PREFLIGHT=PASS canonical identities retained, absent private targets, secret presence only"
    );
    return;
  }
  const baseline = JSON.parse(readFileSync(join(directory, "baseline.json"), "utf8"));
  const current = await snapshot();
  requireCondition(
    existing.every((name) => baseline[name] === current[name]),
    "Existing Worker version changed; stop and reconcile"
  );
  const domains = await api("/workers/domains", "worker domains");
  requireCondition(
    Array.isArray(domains) && !domains.some((d) => targets.includes(d.service)),
    "Unexpected Candidate domain"
  );
  await checkRoutes();
  for (const name of targets) {
    const prefix = "/workers/scripts/" + name;
    validatePrivateReadback(
      name,
      await api(prefix + "/subdomain", "worker subdomain"),
      await api(prefix + "/settings", "worker settings"),
      await api(prefix + "/secrets", "worker secret metadata")
    );
    console.log("PRIVATE_RELEASE_VERSION", name, await versions(name));
  }
  console.log(
    "PRIVATE_RELEASE_READBACK=PASS existing Worker versions unchanged; private binding settings only; not field acceptance"
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
