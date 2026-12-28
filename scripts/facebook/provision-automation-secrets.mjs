import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

import {
  canonicalFacebookPermalink,
  FACEBOOK_ID,
  FACEBOOK_IMPORT_GRAPH,
  parseFacebookImportScope
} from "../../shared/facebookImportScope.ts";
const GRAPH_KEYS = ["FACEBOOK_IMPORT_GRAPH_TOKEN", "FACEBOOK_IMPORT_TOKEN_SHA256", "FACEBOOK_IMPORT_EXPIRES_AT"];
const MEDIA_KEYS = ["FACEBOOK_IMPORT_MEDIA_BRIDGE_URL", "FACEBOOK_IMPORT_MEDIA_BRIDGE_TOKEN"];
const ALL_KEYS = [...GRAPH_KEYS, ...MEDIA_KEYS];
const GRAPH = FACEBOOK_IMPORT_GRAPH;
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
  "IMPORT_SCOPE_INVALID",
  "IMPORT_SCOPE_READBACK_REFUSED",
  "IMPORT_SELECTION_REFUSED",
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

// Only documented numeric categories, never the provider message/body, URL, trace ID, or exception.
const GRAPH_HTTP = new Set([400, 401, 403, 404, 408, 409, 422, 429, 500, 502, 503, 504]);
const GRAPH_CODES = new Set([1, 2, 3, 4, 10, 17, 32, 100, 102, 104, 190, 341, 368, 613, 2500]);
const GRAPH_SUBCODES = new Set([458, 459, 460, 463, 464, 467, 492]);
const GRAPH_REQUEST_CODES = new Set(["GRAPH_ME_REQUEST_REFUSED", "GRAPH_POST_REQUEST_REFUSED"]);
const GRAPH_FAILURE_KINDS = new Set(["TRANSPORT", "HTTP", "RESPONSE_INVALID"]);

class GraphRequestRefusal extends ProvisioningRefusal {
  constructor(code, kind, status, metaCode, metaSubcode) {
    super(code);
    this.kind = kind;
    this.status = Number.isInteger(status) ? status : undefined;
    this.metaCode = Number.isInteger(metaCode) ? metaCode : undefined;
    this.metaSubcode = Number.isInteger(metaSubcode) ? metaSubcode : undefined;
  }
}

function safeNumber(value, allowed) {
  return Number.isInteger(value) && allowed.has(value) ? String(value) : "UNAVAILABLE_OR_OTHER";
}

export function safeProvisioningFailure(error) {
  if (!(error instanceof ProvisioningRefusal) || !SAFE_FAILURE_CODES.has(error.message)) return "UNCLASSIFIED";
  if (
    error instanceof GraphRequestRefusal &&
    GRAPH_REQUEST_CODES.has(error.message) &&
    GRAPH_FAILURE_KINDS.has(error.kind)
  ) {
    const code =
      Number.isInteger(error.metaCode) && error.metaCode >= 200 && error.metaCode <= 299
        ? String(error.metaCode)
        : safeNumber(error.metaCode, GRAPH_CODES);
    return `${error.message}; KIND=${error.kind}; HTTP=${safeNumber(error.status, GRAPH_HTTP)}; META_CODE=${code}; META_SUBCODE=${safeNumber(error.metaSubcode, GRAPH_SUBCODES)}`;
  }
  return error.message;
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
    if (!response.ok && GRAPH_REQUEST_CODES.has(failureCode)) {
      // Parse only the two documented numeric error fields. Never persist or print raw response data.
      const providerError = await response.json().catch(() => null);
      throw new GraphRequestRefusal(
        failureCode,
        "HTTP",
        response.status,
        providerError?.error?.code,
        providerError?.error?.error_subcode
      );
    }
    need(response.ok, "PROVIDER_REQUEST_REFUSED");
    let result;
    try {
      result = await response.json();
      need(result && typeof result === "object", "PROVIDER_RESPONSE_INVALID");
    } catch {
      if (GRAPH_REQUEST_CODES.has(failureCode)) throw new GraphRequestRefusal(failureCode, "RESPONSE_INVALID");
      throw new ProvisioningRefusal(failureCode);
    }
    return result;
  } catch (error) {
    if (error instanceof GraphRequestRefusal) throw error;
    if (GRAPH_REQUEST_CODES.has(failureCode)) throw new GraphRequestRefusal(failureCode, "TRANSPORT");
    throw new ProvisioningRefusal(failureCode);
  }
}

function cfClient(env, fetcher) {
  const account = env.FACEBOOK_IMPORT_ACCOUNT_ID;
  const worker = env.FACEBOOK_IMPORT_WORKER_NAME;
  need(
    /^[a-f0-9]{32}$/.test(account || "") &&
      env.CLOUDFLARE_ACCOUNT_ID === account &&
      /^[a-z0-9][a-z0-9-]{0,62}$/.test(worker || "") &&
      defined(env.CLOUDFLARE_API_TOKEN),
    "CLOUDFLARE_IDENTITY_REFUSED"
  );
  need(/^[a-f0-9-]{36}$/.test(env.RCAT_PRODUCTION_D1_DATABASE_ID || ""), "D1_IDENTITY_REFUSED");
  const base = `https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/${worker}`;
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
  const scopeBindings = bindings.filter((b) => b.name === "FACEBOOK_IMPORT_SCOPE");
  need(
    scopeBindings.length === 1 &&
      scopeBindings[0].type === "plain_text" &&
      scopeBindings[0].text === env.FACEBOOK_IMPORT_SCOPE,
    "IMPORT_SCOPE_READBACK_REFUSED"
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

async function graphVerify(fetcher, token, scope, postId) {
  const me = await request(fetcher, GRAPH + "/me?fields=id", token, "GRAPH_ME_REQUEST_REFUSED");
  need(me.id === scope.pageId, "GRAPH_PAGE_IDENTITY_REFUSED");
  const url = new URL(`${GRAPH}/${scope.pageId}_${postId}`);
  url.searchParams.set(
    "fields",
    "id,from{id},is_published,privacy,targeting,permalink_url,attachments{type,media,subattachments{type,media}}"
  );
  const post = await request(fetcher, url.href, token, "GRAPH_POST_REQUEST_REFUSED");
  need(post.id === `${scope.pageId}_${postId}` && scope.pageIds.has(post.from?.id), "GRAPH_POST_IDENTITY_REFUSED");
  need(
    post.is_published === true &&
      post.privacy?.value === "EVERYONE" &&
      (!post.targeting || Object.keys(post.targeting).length === 0),
    "GRAPH_POST_VISIBILITY_REFUSED"
  );
  try {
    canonicalFacebookPermalink(scope, postId, post.permalink_url);
  } catch {
    throw new ProvisioningRefusal("GRAPH_POST_PERMALINK_REFUSED");
  }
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
  let scope;
  try {
    scope = parseFacebookImportScope(env.FACEBOOK_IMPORT_SCOPE);
  } catch {
    throw new ProvisioningRefusal("IMPORT_SCOPE_INVALID");
  }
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
    const postId = env.FACEBOOK_IMPORT_POST_ID;
    need(typeof postId === "string" && FACEBOOK_ID.test(postId), "IMPORT_SELECTION_REFUSED");
    await graphVerify(fetcher, values.FACEBOOK_IMPORT_GRAPH_TOKEN, scope, postId);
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
