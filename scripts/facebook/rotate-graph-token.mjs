import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { canonicalFacebookPermalink, FACEBOOK_ID, parseFacebookImportScope } from "../../shared/facebookImportScope.ts";
import { graphRead, CALLER_FIELDS, PREFLIGHT_FIELDS } from "./graph-read-probe.mjs";

const GRAPH_SECRET = "FACEBOOK_IMPORT_GRAPH_TOKEN";
const EXPECTED_SECRET_NAMES = [
  "FACEBOOK_IMPORT_EXPIRES_AT",
  GRAPH_SECRET,
  "FACEBOOK_IMPORT_MEDIA_BRIDGE_TOKEN",
  "FACEBOOK_IMPORT_MEDIA_BRIDGE_URL",
  "FACEBOOK_IMPORT_TOKEN_SHA256"
].sort();
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
class Refused extends Error {}
function need(condition, code) {
  if (!condition) throw new Refused(code);
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])])
    );
  return value;
}
function digest(value) {
  return createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
}
function sortedBindings(bindings) {
  need(
    Array.isArray(bindings) &&
      bindings.length > 0 &&
      bindings.every((x) => typeof x?.name === "string" && typeof x?.type === "string") &&
      new Set(bindings.map((x) => x.name)).size === bindings.length,
    "ROTATE_BINDINGS_REFUSED"
  );
  return [...bindings].sort((a, b) => a.name.localeCompare(b.name));
}
function sameNames(a, b) {
  return JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
}
function provider(env, fetcher) {
  const base =
    "https://api.cloudflare.com/client/v4/accounts/" +
    env.FACEBOOK_IMPORT_ACCOUNT_ID +
    "/workers/scripts/" +
    env.FACEBOOK_IMPORT_WORKER_NAME;
  return async (path, method = "GET", body) => {
    let response;
    try {
      response = await fetcher(base + path, {
        method,
        headers: {
          Authorization: "Bearer " + env.CLOUDFLARE_API_TOKEN,
          Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {})
        },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      const result = await response.json();
      need(response.ok && result?.success === true && result.result !== undefined, "ROTATE_PROVIDER_REFUSED");
      return result.result;
    } catch {
      throw new Refused("ROTATE_PROVIDER_REFUSED");
    }
  };
}
async function snapshot(cf, env) {
  const [settings, secrets, deployments, versions, schedules] = await Promise.all([
    cf("/settings"),
    cf("/secrets"),
    cf("/deployments"),
    cf("/versions?per_page=5"),
    cf("/schedules")
  ]);
  const active = deployments?.deployments?.[0],
    latest = versions?.items?.[0];
  need(
    UUID.test(active?.id || "") &&
      active?.versions?.length === 1 &&
      active.versions[0].percentage === 100 &&
      UUID.test(latest?.id || "") &&
      latest.id === active.versions[0].version_id,
    "ROTATE_ACTIVE_LATEST_REFUSED"
  );
  const exact = await cf("/versions/" + latest.id);
  need(
    exact?.id === latest.id && /^[a-f0-9]{64}$/.test(exact.resources?.script?.etag || ""),
    "ROTATE_SCRIPT_IDENTITY_REFUSED"
  );
  const bindings = sortedBindings(settings?.bindings),
    versionBindings = sortedBindings(exact.resources?.bindings);
  const secretNames = Array.isArray(secrets) ? secrets.map((x) => x.name) : [];
  const map = new Map(bindings.map((x) => [x.name, x]));
  need(
    bindings.length === 24 &&
      sameNames(secretNames, EXPECTED_SECRET_NAMES) &&
      EXPECTED_SECRET_NAMES.every((name) => map.get(name)?.type === "secret_text"),
    "ROTATE_SECRET_STATE_REFUSED"
  );
  need(
    map.get("DB")?.type === "d1" &&
      map.get("DB").database_id === env.RCAT_PRODUCTION_D1_DATABASE_ID &&
      map.get("ENVIRONMENT")?.type === "plain_text" &&
      map.get("ENVIRONMENT").text === "production",
    "ROTATE_RESOURCE_IDENTITY_REFUSED"
  );
  need(
    map.get("FACEBOOK_IMPORT_SCOPE")?.type === "plain_text" &&
      map.get("FACEBOOK_IMPORT_SCOPE").text === env.FACEBOOK_IMPORT_SCOPE &&
      map.get("FACEBOOK_IMPORT_ENABLED")?.type === "plain_text" &&
      map.get("FACEBOOK_IMPORT_ENABLED").text === "true" &&
      map.get("FACEBOOK_IMPORT_RATE_LIMITER")?.type === "ratelimit" &&
      Array.isArray(schedules?.schedules) &&
      schedules.schedules.length === 2,
    "ROTATE_CONFIG_REFUSED"
  );
  // Never print any metadata value or fingerprint; plain-text binding values can themselves be sensitive.
  const stableSettings = { ...settings };
  delete stableSettings.annotations;
  return {
    deployment: active.id,
    version: latest.id,
    etag: exact.resources.script.etag,
    settingsDigest: digest({ ...stableSettings, bindings }),
    versionDigest: digest({
      bindings: versionBindings,
      runtime: exact.resources.script_runtime,
      handlers: exact.resources.script.handlers
    }),
    scheduleDigest: digest(schedules),
    secretNames
  };
}
function graphPostOk(scope, post, id) {
  if (
    post?.id !== scope.pageId + "_" + id ||
    !scope.pageIds.has(post?.from?.id) ||
    post.is_published !== true ||
    post.privacy?.value !== "EVERYONE" ||
    (post.targeting && Object.keys(post.targeting).length)
  )
    return false;
  try {
    canonicalFacebookPermalink(scope, id, post.permalink_url);
    return true;
  } catch {
    return false;
  }
}
export async function rotateGraphToken(env, fetcher = fetch, log = console.log) {
  need(
    env.GITHUB_REF === "refs/heads/main" &&
      /^[a-f0-9]{40}$/.test(env.EXPECTED_SHA || "") &&
      env.GITHUB_SHA === env.EXPECTED_SHA &&
      env.FACEBOOK_IMPORT_OPERATION === "rotate-graph",
    "ROTATE_SOURCE_REFUSED"
  );
  need(
    /^[a-f0-9]{32}$/.test(env.FACEBOOK_IMPORT_ACCOUNT_ID || "") &&
      env.CLOUDFLARE_ACCOUNT_ID === env.FACEBOOK_IMPORT_ACCOUNT_ID &&
      /^[a-z0-9][a-z0-9-]{0,62}$/.test(env.FACEBOOK_IMPORT_WORKER_NAME || "") &&
      UUID.test(env.RCAT_PRODUCTION_D1_DATABASE_ID || "") &&
      /^[^\s]+$/.test(env.CLOUDFLARE_API_TOKEN || ""),
    "ROTATE_PROVIDER_IDENTITY_REFUSED"
  );
  need(
    UUID.test(env.EXPECTED_WORKER_VERSION || "") &&
      /^[a-f0-9]{64}$/.test(env.EXPECTED_SCRIPT_ETAG || "") &&
      FACEBOOK_ID.test(env.FACEBOOK_IMPORT_POST_ID || "") &&
      /^[^\s]+$/.test(env.FACEBOOK_IMPORT_GRAPH_TOKEN || ""),
    "ROTATE_INPUT_REFUSED"
  );
  let scope;
  try {
    scope = parseFacebookImportScope(env.FACEBOOK_IMPORT_SCOPE);
  } catch {
    throw new Refused("ROTATE_SCOPE_REFUSED");
  }
  const token = env.FACEBOOK_IMPORT_GRAPH_TOKEN,
    id = env.FACEBOOK_IMPORT_POST_ID;
  const graph = async (path, fields, label) => {
    const response = await graphRead(fetcher, token, path, fields, label);
    log(response.diagnostic);
    return response.value;
  };
  const me = await graph("me", "id,name", "ME");
  need(me?.id === scope.pageId, "ROTATE_PAGE_IDENTITY_REFUSED");
  const p = await graph(scope.pageId + "_" + id, PREFLIGHT_FIELDS, "PREFLIGHT_FIELDS");
  const c = await graph(scope.pageId + "_" + id, CALLER_FIELDS, "CALLER_FIELDS");
  need(
    graphPostOk(scope, p, id) &&
      graphPostOk(scope, c, id) &&
      Array.isArray(p.attachments?.data) &&
      p.attachments.data.some((a) => a.type === "photo" || a.type === "album") &&
      typeof c.message === "string" &&
      c.message.trim() &&
      Number.isFinite(Date.parse(c.created_time)),
    "ROTATE_GRAPH_CONTRACT_REFUSED"
  );
  log("GRAPH_TOKEN_IDENTITY_AND_CONTRACTS=PASS");
  const cf = provider(env, fetcher),
    before = await snapshot(cf, env);
  need(
    before.version === env.EXPECTED_WORKER_VERSION && before.etag === env.EXPECTED_SCRIPT_ETAG,
    "ROTATE_REVIEWED_BASELINE_REFUSED"
  );
  log("ROTATE_PREFLIGHT=PASS");
  // Exactly one write. JSON Merge Patch omits all other secrets and never sends null.
  log("ROTATE_REQUEST_STARTED; NO_REPLAY");
  await cf("/secrets-bulk", "PATCH", {
    secrets: { [GRAPH_SECRET]: { name: GRAPH_SECRET, type: "secret_text", text: token } }
  });
  const after = await snapshot(cf, env);
  need(
    after.version !== before.version &&
      after.deployment !== before.deployment &&
      after.etag === before.etag &&
      after.settingsDigest === before.settingsDigest &&
      after.versionDigest === before.versionDigest &&
      after.scheduleDigest === before.scheduleDigest &&
      sameNames(after.secretNames, before.secretNames),
    "ROTATE_POSTCHECK_REFUSED"
  );
  log("ROTATE_GRAPH_TOKEN=PASS; SINGLE_SECRET_ONLY; EXACT_SCRIPT_AND_RESOURCES_UNCHANGED");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await rotateGraphToken(process.env);
  } catch (error) {
    console.error(
      (error instanceof Refused ? error.message : "ROTATE_UNCLASSIFIED") + "; STOP_NO_REPLAY; INSPECT_PROVIDER"
    );
    process.exitCode = 1;
  }
}
