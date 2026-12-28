import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const PAGE_ID = "1737015713245394";
const POST_ID = "1797916425676560";
const WORKER = "rcat-public-api-preview";
const ACCOUNT = "c2536d1093fd8a43002f514754bf02e7";
const GRAPH_KEYS = ["FACEBOOK_IMPORT_GRAPH_TOKEN", "FACEBOOK_IMPORT_TOKEN_SHA256", "FACEBOOK_IMPORT_EXPIRES_AT"];
const MEDIA_KEYS = ["FACEBOOK_IMPORT_MEDIA_BRIDGE_URL", "FACEBOOK_IMPORT_MEDIA_BRIDGE_TOKEN"];
const ALL_KEYS = [...GRAPH_KEYS, ...MEDIA_KEYS];
const GRAPH = "https://graph.facebook.com/v25.0";
const MAX_TTL = 30 * 24 * 60 * 60 * 1000;

const SAFE_FAILURE_CODES = new Set([
  "BRIDGE_TOKEN_MISSING",
  "BRIDGE_URL_INVALID",
  "CF_PROVISION_REQUEST_REFUSED",
  "CF_SECRETS_REQUEST_REFUSED",
  "CF_SETTINGS_REQUEST_REFUSED",
  "CLOUDFLARE_IDENTITY_REFUSED",
  "CLOUDFLARE_REFUSED",
  "D1_IDENTITY_REFUSED",
  "EXPIRY_INVALID",
  "EXPIRY_OUT_OF_BOUNDS",
  "GRAPH_ME_REQUEST_REFUSED",
  "GRAPH_PAGE_IDENTITY_REFUSED",
  "GRAPH_POST_CONTRACT_REFUSED",
  "GRAPH_POST_IDENTITY_REFUSED",
  "GRAPH_POST_MEDIA_REFUSED",
  "GRAPH_POST_PERMALINK_REFUSED",
  "GRAPH_POST_REQUEST_REFUSED",
  "GRAPH_POST_VISIBILITY_REFUSED",
  "GRAPH_TOKEN_MISSING",
  "IMPORT_NOT_DISABLED",
  "IMPORT_RELEASE_REQUIRED",
  "IMPORT_SECRET_READBACK_REFUSED",
  "IMPORT_SECRET_STATE_REFUSED",
  "MEDIA_MUTATION_REFUSED",
  "OPERATION_REFUSED",
  "PROVIDER_REQUEST_REFUSED",
  "PROVIDER_RESPONSE_INVALID",
  "SECRET_METADATA_MISSING",
  "SERVICE_TOKEN_INVALID",
  "SOURCE_IDENTITY_REFUSED",
  "STAGE_REFUSED",
  "UNRELATED_SECRET_STATE_CHANGED",
  "WORKER_BINDINGS_MISSING",
  "WORKER_ENVIRONMENT_REFUSED"
]);

class ProvisioningRefusal extends Error {}

export function safeProvisioningFailure(error) {
  return error instanceof ProvisioningRefusal && SAFE_FAILURE_CODES.has(error.message) ? error.message : "UNCLASSIFIED";
}

function need(value, code) {
  if (!value) throw new ProvisioningRefusal(code);
}

function defined(value) {
  return typeof value === "string" && value.length > 0 && !/\s/.test(value);
}

function secureBridge(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ProvisioningRefusal("BRIDGE_URL_INVALID");
  }
  need(
    url.protocol === "https:" &&
      url.hostname === "script.google.com" &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.search &&
      !url.hash &&
      /^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname),
    "BRIDGE_URL_INVALID"
  );
  return url.href;
}

async function request(fetcher, url, token, failureCode, method = "GET", body) {
  try {
    const response = await fetcher(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {})
      },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    need(response.ok, "PROVIDER_REQUEST_REFUSED");
    const result = await response.json();
    need(result && typeof result === "object", "PROVIDER_RESPONSE_INVALID");
    return result;
  } catch {
    throw new ProvisioningRefusal(failureCode);
  }
}

function cfClient(env, fetcher) {
  need(env.CLOUDFLARE_ACCOUNT_ID === ACCOUNT && defined(env.CLOUDFLARE_API_TOKEN), "CLOUDFLARE_IDENTITY_REFUSED");
  need(/^[a-f0-9-]{36}$/.test(env.RCAT_PRODUCTION_D1_DATABASE_ID || ""), "D1_IDENTITY_REFUSED");
  const base = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/scripts/${WORKER}`;
  return async (path, method, body) => {
    const failureCode =
      path === "/settings"
        ? "CF_SETTINGS_REQUEST_REFUSED"
        : path === "/secrets"
          ? "CF_SECRETS_REQUEST_REFUSED"
          : "CF_PROVISION_REQUEST_REFUSED";
    const response = await request(fetcher, base + path, env.CLOUDFLARE_API_TOKEN, failureCode, method, body);
    need(response.success === true, "CLOUDFLARE_REFUSED");
    return response.result;
  };
}

async function workerGuard(cf, env) {
  const settings = await cf("/settings");
  const bindings = settings?.bindings;
  need(Array.isArray(bindings), "WORKER_BINDINGS_MISSING");
  need(
    bindings.some((b) => b.name === "DB" && b.type === "d1" && b.database_id === env.RCAT_PRODUCTION_D1_DATABASE_ID),
    "D1_IDENTITY_REFUSED"
  );
  need(
    bindings.some((b) => b.name === "ENVIRONMENT" && b.type === "plain_text" && b.text === "production"),
    "WORKER_ENVIRONMENT_REFUSED"
  );
  need(
    bindings.some((b) => b.name === "FACEBOOK_IMPORT_RATE_LIMITER" && b.type === "ratelimit"),
    "IMPORT_RELEASE_REQUIRED"
  );
  const enabled = bindings.filter((b) => b.name === "FACEBOOK_IMPORT_ENABLED");
  need(
    enabled.length === 0 || (enabled.length === 1 && enabled[0].type === "plain_text" && enabled[0].text === "false"),
    "IMPORT_NOT_DISABLED"
  );
  const secretNames = await cf("/secrets");
  need(Array.isArray(secretNames), "SECRET_METADATA_MISSING");
  return new Set(secretNames.map((b) => b.name));
}

async function graphVerify(fetcher, token) {
  const me = await request(fetcher, GRAPH + "/me?fields=id", token, "GRAPH_ME_REQUEST_REFUSED");
  need(me.id === PAGE_ID, "GRAPH_PAGE_IDENTITY_REFUSED");
  const url = new URL(`${GRAPH}/${PAGE_ID}_${POST_ID}`);
  url.searchParams.set(
    "fields",
    "id,from{id},is_published,privacy,targeting,permalink_url,attachments{type,media,subattachments{type,media}}"
  );
  const post = await request(fetcher, url.href, token, "GRAPH_POST_REQUEST_REFUSED");
  need(post.id === `${PAGE_ID}_${POST_ID}` && post.from?.id === PAGE_ID, "GRAPH_POST_IDENTITY_REFUSED");
  need(
    post.is_published === true &&
      post.privacy?.value === "EVERYONE" &&
      (!post.targeting || Object.keys(post.targeting).length === 0),
    "GRAPH_POST_VISIBILITY_REFUSED"
  );
  need(
    post.permalink_url === `https://www.facebook.com/1609435494524655/posts/${POST_ID}`,
    "GRAPH_POST_PERMALINK_REFUSED"
  );
  need(
    Array.isArray(post.attachments?.data) &&
      post.attachments.data.some((a) => a.type === "photo" || a.type === "album"),
    "GRAPH_POST_MEDIA_REFUSED"
  );
}

function graphValues(env, now) {
  need(defined(env.FACEBOOK_IMPORT_GRAPH_TOKEN), "GRAPH_TOKEN_MISSING");
  need(/^[A-Za-z0-9_-]{43,128}$/.test(env.FACEBOOK_IMPORT_AUTOMATION_TOKEN || ""), "SERVICE_TOKEN_INVALID");
  const expires = env.FACEBOOK_IMPORT_EXPIRY;
  need(typeof expires === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(expires), "EXPIRY_INVALID");
  const ttl = Date.parse(expires) - now;
  need(Number.isFinite(ttl) && ttl >= 10 * 60 * 1000 && ttl <= MAX_TTL, "EXPIRY_OUT_OF_BOUNDS");
  return {
    FACEBOOK_IMPORT_GRAPH_TOKEN: env.FACEBOOK_IMPORT_GRAPH_TOKEN,
    FACEBOOK_IMPORT_TOKEN_SHA256: createHash("sha256").update(env.FACEBOOK_IMPORT_AUTOMATION_TOKEN).digest("hex"),
    FACEBOOK_IMPORT_EXPIRES_AT: expires
  };
}

function mediaValues(env) {
  need(defined(env.APPS_SCRIPT_BRIDGE_TOKEN), "BRIDGE_TOKEN_MISSING");
  return {
    FACEBOOK_IMPORT_MEDIA_BRIDGE_URL: secureBridge(env.GOOGLE_APPS_SCRIPT_URL),
    FACEBOOK_IMPORT_MEDIA_BRIDGE_TOKEN: env.APPS_SCRIPT_BRIDGE_TOKEN
  };
}

async function provision(cf, env, values, expectedExisting) {
  const existing = await workerGuard(cf, env);
  need(
    ALL_KEYS.every((key) => existing.has(key) === expectedExisting.includes(key)),
    "IMPORT_SECRET_STATE_REFUSED"
  );
  const secrets = Object.fromEntries(
    Object.entries(values).map(([name, text]) => [name, { name, type: "secret_text", text }])
  );
  await cf("/secrets-bulk", "PATCH", { secrets });
  const after = await workerGuard(cf, env);
  need(
    ALL_KEYS.every((key) => after.has(key) === (expectedExisting.includes(key) || Object.hasOwn(values, key))),
    "IMPORT_SECRET_READBACK_REFUSED"
  );
  need(
    [...existing].every((key) => after.has(key)) &&
      [...after].every((key) => existing.has(key) || Object.hasOwn(values, key)),
    "UNRELATED_SECRET_STATE_CHANGED"
  );
}

export async function runProvisioning(stage, operation, env, fetcher = fetch, now = Date.now()) {
  need(operation === "preflight" || operation === "provision-disabled", "OPERATION_REFUSED");
  need(["media-preflight", "graph", "media"].includes(stage), "STAGE_REFUSED");
  need(
    env.GITHUB_REF === "refs/heads/main" &&
      /^[a-f0-9]{40}$/.test(env.EXPECTED_SHA || "") &&
      env.GITHUB_SHA === env.EXPECTED_SHA,
    "SOURCE_IDENTITY_REFUSED"
  );
  const cf = cfClient(env, fetcher);
  if (stage === "media-preflight") {
    mediaValues(env);
    const existing = await workerGuard(cf, env);
    need(
      ALL_KEYS.every((name) => !existing.has(name)),
      "IMPORT_SECRET_STATE_REFUSED"
    );
    return "MEDIA_PREFLIGHT_PASS";
  }
  if (stage === "graph") {
    const values = graphValues(env, now);
    const existing = await workerGuard(cf, env);
    need(
      ALL_KEYS.every((name) => !existing.has(name)),
      "IMPORT_SECRET_STATE_REFUSED"
    );
    await graphVerify(fetcher, values.FACEBOOK_IMPORT_GRAPH_TOKEN);
    if (operation === "provision-disabled") await provision(cf, env, values, []);
    return operation === "preflight" ? "GRAPH_PREFLIGHT_PASS" : "GRAPH_SECRETS_PROVISIONED_DISABLED";
  }
  need(operation === "provision-disabled", "MEDIA_MUTATION_REFUSED");
  await provision(cf, env, mediaValues(env), GRAPH_KEYS);
  return "MEDIA_SECRETS_PROVISIONED_DISABLED";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await runProvisioning(process.argv[2], process.env.FACEBOOK_IMPORT_OPERATION, process.env));
  } catch (error) {
    // Only an internal, static refusal identifier is safe. Never print provider responses or exception details.
    console.error(
      `FACEBOOK_IMPORT_PROVISIONING_REFUSED: ${safeProvisioningFailure(error)}; no enablement; inspect restricted metadata before any retry`
    );
    process.exitCode = 1;
  }
}
