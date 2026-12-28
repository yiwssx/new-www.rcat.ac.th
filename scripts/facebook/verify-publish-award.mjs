import { pathToFileURL } from "node:url";

const ORIGIN = "https://rcat-public-api-preview.rcat-digital.workers.dev";
const IMPORT = ORIGIN + "/api/automation/facebook-import";
const BOUNDARY_PROBE = ORIGIN + "/api/automation/rcat-boundary-probe";
const PAGE = "1737015713245394";
const POST = "1797916425676560";
const CATEGORY = "ผลงานและความภาคภูมิใจ";
const CANONICAL = `https://www.facebook.com/1609435494524655/posts/${POST}`;
const ID = `facebook-post-${PAGE}-${POST}`;
const SLUG = `facebook-${PAGE}-${POST}`;
const DETAIL = `${ORIGIN}/api/public/content/${SLUG}`;
const PUBLIC_PAGE = `https://www.rcat.ac.th/content/${SLUG}`;
const MAX_RESPONSE = 1024 * 1024;
const BODY = JSON.stringify({ pageId: PAGE, postId: POST, category: CATEGORY });

class Refused extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
const SAFE_BOUNDARY_HTTP = new Set([
  200, 201, 204, 301, 302, 303, 307, 308, 400, 401, 403, 404, 405, 409, 415, 422, 429, 500, 502, 503, 504
]);
const SAFE_BOUNDARY_KINDS = new Set([
  "ACCESS_LOGIN_REDIRECT",
  "WORKER_INTERACTIVE_GUARD",
  "WORKER_ORIGIN_GUARD",
  "WORKER_QUERY_GUARD",
  "WORKER_COOKIE_GUARD",
  "WORKER_ACCESS_CONTEXT_GUARD",
  "WORKER_ACCESS_ASSERTION_GUARD",
  "WORKER_ACCESS_IDENTITY_GUARD",
  "WORKER_JWT_FORMAT_REFUSED",
  "WORKER_JWT_ISSUER_REFUSED",
  "WORKER_JWT_AUDIENCE_REFUSED",
  "WORKER_JWT_IDENTITY_REFUSED",
  "WORKER_JWT_TIME_REFUSED",
  "WORKER_JWT_JWKS_TRANSPORT_REFUSED",
  "WORKER_JWT_JWKS_RESPONSE_REFUSED",
  "WORKER_JWT_KID_REFUSED",
  "WORKER_JWT_SIGNATURE_REFUSED",
  "WORKER_DISABLED",
  "WORKER_BEARER_GUARD",
  "WORKER_METHOD_GUARD",
  "OTHER_JSON",
  "NON_JSON",
  "JSON_UNREADABLE"
]);

class WorkerBoundaryRefused extends Refused {
  constructor(status, kind) {
    super("WORKER_AUTH_BOUNDARY_REFUSED");
    this.status = SAFE_BOUNDARY_HTTP.has(status) ? status : "OTHER";
    this.kind = SAFE_BOUNDARY_KINDS.has(kind) ? kind : "OTHER";
  }
}

export function safeAwardFailure(error) {
  if (error instanceof WorkerBoundaryRefused) {
    const status = SAFE_BOUNDARY_HTTP.has(error.status) ? String(error.status) : "OTHER";
    const kind = SAFE_BOUNDARY_KINDS.has(error.kind) ? error.kind : "OTHER";
    return `WORKER_AUTH_BOUNDARY_REFUSED; HTTP=${status}; KIND=${kind}`;
  }
  return error instanceof Refused ? error.code : "AWARD_TEST_REFUSED";
}

function need(value, code) {
  if (!value) throw new Refused(code);
}
function secretPresent(value) {
  return typeof value === "string" && value.length > 0 && !/\s/.test(value);
}
async function fetchExact(fetcher, url, options = {}, timeout = 15000) {
  try {
    return await fetcher(url, {
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(timeout),
      ...options
    });
  } catch {
    throw new Refused("NETWORK_REFUSED");
  }
}
async function textBounded(response) {
  need(Number(response.headers.get("content-length") || 0) <= MAX_RESPONSE, "RESPONSE_LIMIT");
  const reader = response.body?.getReader();
  need(reader, "RESPONSE_MISSING");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let result = "";
  let count = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      count += value.byteLength;
      need(count <= MAX_RESPONSE, "RESPONSE_LIMIT");
      result += decoder.decode(value, { stream: true });
    }
    return result + decoder.decode();
  } catch {
    throw new Refused("RESPONSE_REFUSED");
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
async function jsonBody(response) {
  try {
    need((response.headers.get("content-type") || "").split(";")[0] === "application/json", "JSON_REQUIRED");
    return JSON.parse(await textBounded(response));
  } catch {
    throw new Refused("JSON_REFUSED");
  }
}
function accessDenied(response) {
  if (response.status === 401 || response.status === 403) return true;
  if (response.status !== 302) return false;
  try {
    const location = new URL(response.headers.get("location") || "");
    return location.protocol === "https:" && location.hostname === "rcat-101.cloudflareaccess.com";
  } catch {
    return false;
  }
}
async function classifyWorkerBoundary(response) {
  if (response.status === 302 && accessDenied(response)) return "ACCESS_LOGIN_REDIRECT";
  if ((response.headers.get("content-type") || "").split(";")[0] !== "application/json") return "NON_JSON";
  try {
    const body = await jsonBody(response);
    if (body?.error === "interactive or query authentication forbidden") return "WORKER_INTERACTIVE_GUARD";
    if (body?.error === "request origin forbidden") return "WORKER_ORIGIN_GUARD";
    if (body?.error === "query authentication forbidden") return "WORKER_QUERY_GUARD";
    if (body?.error === "interactive cookie forbidden") return "WORKER_COOKIE_GUARD";
    if (["Access context refused", "Access cookie context refused"].includes(body?.error))
      return "WORKER_ACCESS_CONTEXT_GUARD";
    if (body?.error === "Access cookie assertion refused") return "WORKER_ACCESS_ASSERTION_GUARD";
    if (body?.error === "Access cookie identity refused") {
      const diagnostic = typeof body.diagnostic === "string" ? "WORKER_" + body.diagnostic : "";
      return diagnostic.startsWith("WORKER_JWT_") && SAFE_BOUNDARY_KINDS.has(diagnostic)
        ? diagnostic
        : "WORKER_ACCESS_IDENTITY_GUARD";
    }
    if (body?.error === "Facebook import unavailable") return "WORKER_DISABLED";
    if (body?.error === "invalid service authorization") return "WORKER_BEARER_GUARD";
    if (body?.error === "method not allowed") return "WORKER_METHOD_GUARD";
    return "OTHER_JSON";
  } catch {
    return "JSON_UNREADABLE";
  }
}
async function accessProof(fetcher, access, expectedStatus, expectedError) {
  const options = { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" };
  const denied = await fetchExact(fetcher, IMPORT, options);
  need(accessDenied(denied), "ACCESS_UNAUTH_BOUNDARY_REFUSED");
  const sibling = await fetchExact(fetcher, BOUNDARY_PROBE, { headers: access });
  need(accessDenied(sibling), "ACCESS_SCOPE_BOUNDARY_REFUSED");
  const worker = await fetchExact(fetcher, IMPORT, { ...options, headers: { ...options.headers, ...access } });
  if (worker.status !== expectedStatus)
    throw new WorkerBoundaryRefused(worker.status, await classifyWorkerBoundary(worker));
  const error = await jsonBody(worker);
  need(error?.error === expectedError, "WORKER_AUTH_CONTRACT_REFUSED");
}
async function graphProof(fetcher, token) {
  const url = new URL(`https://graph.facebook.com/v25.0/${PAGE}_${POST}`);
  url.searchParams.set("fields", "id,from{id},message,created_time,permalink_url,is_published,privacy,targeting");
  const response = await fetchExact(fetcher, url.href, { headers: { Authorization: `Bearer ${token}` } });
  need(response.ok, "GRAPH_READ_REFUSED");
  const result = await jsonBody(response);
  need(
    result.id === `${PAGE}_${POST}` &&
      result.from?.id === PAGE &&
      result.is_published === true &&
      result.privacy?.value === "EVERYONE" &&
      (!result.targeting || Object.keys(result.targeting).length === 0) &&
      result.permalink_url === CANONICAL &&
      typeof result.message === "string" &&
      result.message.trim().length > 0 &&
      result.message.length <= 12000 &&
      Number.isFinite(Date.parse(result.created_time)),
    "GRAPH_IDENTITY_REFUSED"
  );
  return { message: result.message, timestamp: new Date(Date.parse(result.created_time)).toISOString() };
}
async function verifyPublic(fetcher, graph, pause) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetchExact(fetcher, DETAIL, { headers: { "Cache-Control": "no-cache" } });
    if (response.status === 404 && attempt < 2) {
      await pause(5000);
      continue;
    }
    need(response.status === 200, "PUBLIC_DETAIL_NOT_READY");
    const snapshot = await jsonBody(response);
    const item = snapshot.item;
    need(
      item?.id === ID &&
        item.slug === SLUG &&
        item.type === "news" &&
        item.status === "published" &&
        item.owner === "facebook-import" &&
        item.template === "facebook-embed" &&
        item.category === CATEGORY &&
        item.canonicalUrl === CANONICAL &&
        item.body === graph.message &&
        item.publishAt === graph.timestamp &&
        typeof item.featuredMediaId === "string" &&
        new RegExp(`^facebook-graph-${POST}-[a-f0-9]{32}$`).test(item.featuredMediaId) &&
        Array.isArray(item.mediaIds) &&
        item.mediaIds.length === 1 &&
        item.mediaIds[0] === item.featuredMediaId,
      "PUBLIC_SOURCE_MISMATCH"
    );
    const media = snapshot.media?.find((entry) => entry.id === item.featuredMediaId);
    need(
      media?.type === "image" &&
        media.owner === "facebook-import" &&
        ["image/png", "image/jpeg"].includes(media.mimeType) &&
        /^[A-Za-z0-9_-]{10,200}$/.test(media.fileId || ""),
      "PUBLIC_MEDIA_MISMATCH"
    );
    return { media: item.featuredMediaId, updatedAt: item.updatedAt };
  }
  throw new Refused("PUBLIC_DETAIL_NOT_READY");
}
export async function runAwardTest(operation, env, fetcher = fetch, options = {}) {
  const {
    now = Date.now(),
    pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    report = () => {}
  } = options;
  need(["verify-disabled", "publish-one"].includes(operation), "OPERATION_REFUSED");
  need(
    env.GITHUB_REF === "refs/heads/main" &&
      /^[a-f0-9]{40}$/.test(env.EXPECTED_SHA || "") &&
      env.GITHUB_SHA === env.EXPECTED_SHA,
    "SOURCE_IDENTITY_REFUSED"
  );
  need(
    secretPresent(env.FACEBOOK_IMPORT_ACCESS_CLIENT_ID) && secretPresent(env.FACEBOOK_IMPORT_ACCESS_CLIENT_SECRET),
    "ACCESS_CREDENTIALS_MISSING"
  );
  const access = {
    "CF-Access-Client-Id": env.FACEBOOK_IMPORT_ACCESS_CLIENT_ID,
    "CF-Access-Client-Secret": env.FACEBOOK_IMPORT_ACCESS_CLIENT_SECRET
  };
  if (operation === "verify-disabled") {
    await accessProof(fetcher, access, 503, "Facebook import unavailable");
    return "ACCESS_EXACT_AND_IMPORT_DISABLED";
  }
  need(
    /^[A-Za-z0-9_-]{43,128}$/.test(env.FACEBOOK_IMPORT_AUTOMATION_TOKEN || "") &&
      secretPresent(env.FACEBOOK_IMPORT_GRAPH_TOKEN),
    "IMPORT_CREDENTIALS_MISSING"
  );
  const ttl = Date.parse(env.FACEBOOK_IMPORT_EXPIRY || "") - now;
  need(Number.isFinite(ttl) && ttl > 0 && ttl <= 24 * 60 * 60 * 1000, "TEST_EXPIRY_REFUSED");
  await accessProof(fetcher, access, 401, "invalid service authorization");
  const graph = await graphProof(fetcher, env.FACEBOOK_IMPORT_GRAPH_TOKEN);
  const existing = await fetchExact(fetcher, DETAIL, { headers: { "Cache-Control": "no-cache" } });
  need(existing.status === 404, "PUBLIC_EXISTING_OR_UNAVAILABLE");
  const headers = {
    ...access,
    Authorization: `Bearer ${env.FACEBOOK_IMPORT_AUTOMATION_TOKEN}`,
    "Content-Type": "application/json"
  };
  const request = { method: "POST", headers, body: BODY };
  // A network failure here is ambiguous. Never replay publication automatically.
  report("PUBLISH_REQUEST_STARTED; DO_NOT_REPLAY_IF_UNCERTAIN");
  const published = await fetchExact(fetcher, IMPORT, request, 120000);
  need(published.status === 201, "PUBLISH_REFUSED_OR_UNCERTAIN");
  const receipt = await jsonBody(published);
  need(receipt?.id === ID && receipt.slug === SLUG && receipt.revision === 1, "PUBLISH_RECEIPT_MISMATCH");
  report("PUBLISH_RECEIPT_EXACT");
  const before = await verifyPublic(fetcher, graph, pause);
  const duplicate = await fetchExact(fetcher, IMPORT, request, 120000);
  need(
    duplicate.status === 409 && (await jsonBody(duplicate))?.error === "source already exists or conflicts",
    "DEDUPE_REFUSED"
  );
  const after = await verifyPublic(fetcher, graph, pause);
  need(before.media === after.media && before.updatedAt === after.updatedAt, "DEDUPE_PUBLIC_STATE_CHANGED");
  const page = await fetchExact(fetcher, PUBLIC_PAGE, { headers: { "Cache-Control": "no-cache" } });
  need(
    page.status === 200 && (page.headers.get("content-type") || "").toLowerCase().startsWith("text/html"),
    "PUBLIC_PAGE_NOT_READY"
  );
  const html = await textBounded(page);
  need(html.includes("อดิศร") && html.includes("โนนนอก"), "PUBLIC_PAGE_SOURCE_NOT_READY");
  return "EXACT_AWARD_PUBLISHED; PUBLIC_SOURCE_MEDIA_AND_DEDUPE_PASS";
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(
      await runAwardTest(process.env.FACEBOOK_IMPORT_OPERATION, process.env, fetch, {
        report: (marker) => console.log(marker)
      })
    );
  } catch (error) {
    // Only fixed internal markers; no provider payload, response header, URL, or credential.
    console.error(safeAwardFailure(error));
    console.error("STOP_NO_REPLAY; CHECK_PUBLIC_AND_AUDIT_BEFORE_ANY_RECOVERY");
    process.exitCode = 1;
  }
}
