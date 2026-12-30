import { pathToFileURL } from "node:url";
import {
  canonicalFacebookPermalink,
  facebookImportTitle,
  FACEBOOK_ID,
  FACEBOOK_IMPORT_GRAPH,
  parseFacebookImportScope
} from "../../shared/facebookImportScope.ts";

export const CALLER_FIELDS = "id,from{id},message,created_time,permalink_url,is_published,privacy,targeting";
export const PREFLIGHT_FIELDS =
  "id,from{id},is_published,privacy,targeting,permalink_url,attachments{type,media,subattachments{type,media}}";
const RECENT_FIELDS = CALLER_FIELDS + ",attachments{type,subattachments{type}}";
const HTTP = new Set([200, 400, 401, 403, 404, 408, 409, 422, 429, 500, 502, 503, 504]);
const CODES = new Set([1, 2, 3, 4, 10, 17, 32, 100, 102, 104, 190, 341, 368, 613, 2500]);
const SUBCODES = new Set([458, 459, 460, 463, 464, 467, 492]);
const LABELS = new Set([
  "ME",
  "PREFLIGHT_FIELDS",
  "CALLER_FIELDS",
  "RECENT_POSTS",
  "PAGE_POSTS",
  "PAGE_REELS",
  "REEL_DETAIL",
  "SHARED_POSTS",
  "SHARED_FEED",
  "SHARED_ORIGIN_POST",
  "SHARED_ORIGIN_VIDEO"
]);
const MAX_BYTES = 1024 * 1024;
export const PAGE_LIMIT = 10;

function safe(value, allow) {
  return Number.isInteger(value) && allow.has(value) ? String(value) : "UNAVAILABLE_OR_OTHER";
}
export async function boundedJson(response, maximum = MAX_BYTES) {
  const reader = response.body?.getReader();
  if (!reader || Number(response.headers.get("content-length") || 0) > maximum) throw new Error("RESPONSE_LIMIT");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "",
    bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maximum) throw new Error("RESPONSE_LIMIT");
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
export async function graphRead(fetcher, token, path, fields, label, limit, paging = {}) {
  const discovery = ["PAGE_REELS", "PAGE_POSTS", "SHARED_POSTS", "SHARED_FEED"].includes(label);
  const allowed =
    label === "PAGE_REELS"
      ? /^\d{8,25}\/video_reels$/
      : label === "PAGE_POSTS" || label === "SHARED_POSTS"
        ? /^\d{8,25}\/posts$/
        : label === "REEL_DETAIL" || label === "SHARED_ORIGIN_VIDEO"
          ? /^\d{8,25}$/
          : label === "SHARED_ORIGIN_POST"
            ? /^\d{8,25}_\d{8,25}$/
            : label === "SHARED_FEED"
              ? /^\d{8,25}\/feed$/
              : /^(?:me|\d{8,25}(?:_\d{8,25}|\/posts))$/;
  if (!LABELS.has(label) || !allowed.test(path) || (discovery && limit !== PAGE_LIMIT))
    throw new Error("GRAPH_PROBE_REFUSED");
  const url = new URL(FACEBOOK_IMPORT_GRAPH + "/" + path);
  url.searchParams.set("fields", fields);
  if (limit === PAGE_LIMIT) url.searchParams.set("limit", String(limit));
  // ASVS 1.2.2: rebuild on the pinned origin, never follow a provider paging URL.
  if (discovery) {
    if (paging.after != null) {
      if (typeof paging.after !== "string" || !/^[a-zA-Z0-9_+/-]{1,2048}={0,2}$/.test(paging.after))
        throw new Error("GRAPH_CURSOR_REFUSED");
      url.searchParams.set("after", paging.after);
    }
    if (paging.until != null) {
      if (!Number.isSafeInteger(paging.until) || paging.until <= 0) throw new Error("GRAPH_CURSOR_REFUSED");
      url.searchParams.set("until", String(paging.until));
    }
  }
  let response;
  try {
    response = await fetcher(url.href, {
      method: "GET",
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    return { diagnostic: `GRAPH_${label}; KIND=TRANSPORT; HTTP=UNAVAILABLE_OR_OTHER`, value: null };
  }
  let value;
  try {
    value = await boundedJson(response);
  } catch {
    return { diagnostic: `GRAPH_${label}; KIND=RESPONSE_INVALID; HTTP=${safe(response.status, HTTP)}`, value: null };
  }
  if (!response.ok || value?.error) {
    return {
      diagnostic: `GRAPH_${label}; KIND=HTTP; HTTP=${safe(response.status, HTTP)}; META_CODE=${safe(value?.error?.code, CODES)}; META_SUBCODE=${safe(value?.error?.error_subcode, SUBCODES)}`,
      value: null
    };
  }
  return { diagnostic: `GRAPH_${label}; KIND=OK; HTTP=${safe(response.status, HTTP)}`, value };
}
export function publicSource(scope, value, published) {
  return (
    scope.pageIds.has(value?.from?.id) &&
    published === true &&
    value.privacy?.value === "EVERYONE" &&
    !value.privacy.allow &&
    !value.privacy.deny &&
    (value.targeting == null ||
      (typeof value.targeting === "object" && !Array.isArray(value.targeting) && !Object.keys(value.targeting).length))
  );
}
export function exactPost(scope, value, postId) {
  if (value?.id !== scope.pageId + "_" + postId || !publicSource(scope, value, value.is_published)) return null;
  try {
    const canonical = canonicalFacebookPermalink(scope, postId, value.permalink_url);
    const url = new URL(canonical);
    // Never log extraneous query parameters, which can contain provider tokens.
    if (url.pathname.endsWith(".php") ? url.searchParams.size !== 2 : url.search) return null;
    return canonical;
  } catch {
    return null;
  }
}
export function types(value) {
  const allowed = new Set([
    "photo",
    "album",
    "video",
    "video_inline",
    "video_autoplay",
    "share",
    "reel",
    "link",
    "status"
  ]);
  const top = Array.isArray(value?.attachments?.data) ? value.attachments.data : [];
  return [
    ...new Set(
      top
        .slice(0, 20)
        .flatMap((a) => [
          a?.type,
          ...(Array.isArray(a?.subattachments?.data) ? a.subattachments.data.slice(0, 20).map((x) => x?.type) : [])
        ])
        .map((x) => (allowed.has(x) ? x : "other"))
    )
  ].sort();
}
function publicOrigin(raw) {
  const url = new URL(raw);
  if (
    url.origin !== raw ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(url.hostname)
  )
    throw new Error("GRAPH_PROBE_REFUSED");
  return url.origin;
}
async function publicCheck(fetcher, origin, scope, postId) {
  const codes = [];
  for (const page of scope.permalinkIds) {
    try {
      const response = await fetcher(origin + "/api/public/content/facebook-" + page + "-" + postId, {
        method: "GET",
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(10000)
      });
      codes.push(response.status);
      await response.body?.cancel().catch(() => undefined);
    } catch {
      codes.push(0);
    }
  }
  if (codes.some((code) => code === 200 || code === 301 || code === 302 || code === 308))
    return "PUBLIC_RECORD_OR_ALIAS_FOUND";
  return codes.every((code) => code === 404) ? "PUBLIC_SLUG_NOT_FOUND_DEDUP_NOT_PROVEN" : "PUBLIC_CHECK_INCONCLUSIVE";
}
export function reviewedScope(env) {
  if (
    env.GITHUB_REF !== "refs/heads/main" ||
    env.GITHUB_SHA !== env.EXPECTED_SHA ||
    !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA || "")
  )
    throw new Error("GRAPH_PROBE_REFUSED");
  return parseFacebookImportScope(env.FACEBOOK_IMPORT_SCOPE);
}
export async function runGraphProbe(env, fetcher = fetch, log = console.log) {
  if (
    env.FACEBOOK_IMPORT_OPERATION !== "graph-probe" ||
    !FACEBOOK_ID.test(env.FACEBOOK_IMPORT_POST_ID || "") ||
    !/^[^\s]+$/.test(env.FACEBOOK_IMPORT_GRAPH_TOKEN || "")
  )
    throw new Error("GRAPH_PROBE_REFUSED");
  const scope = reviewedScope(env),
    origin = publicOrigin(env.FACEBOOK_IMPORT_PUBLIC_ORIGIN),
    post = env.FACEBOOK_IMPORT_POST_ID;
  const graph = async (path, fields, label, limit) => {
    const r = await graphRead(fetcher, env.FACEBOOK_IMPORT_GRAPH_TOKEN, path, fields, label, limit);
    log(r.diagnostic);
    return r.value;
  };
  const me = await graph("me", "id,name", "ME");
  const identity = me?.id === scope.pageId;
  log(identity ? "PAGE_IDENTITY=PASS" : "PAGE_IDENTITY=REFUSED");
  if (!identity) throw new Error("GRAPH_PAGE_IDENTITY_REFUSED");
  const preflight = await graph(scope.pageId + "_" + post, PREFLIGHT_FIELDS, "PREFLIGHT_FIELDS");
  const caller = await graph(scope.pageId + "_" + post, CALLER_FIELDS, "CALLER_FIELDS");
  const p = Boolean(exactPost(scope, preflight, post)),
    c = Boolean(
      exactPost(scope, caller, post) &&
      typeof caller.message === "string" &&
      caller.message.trim() &&
      Number.isFinite(Date.parse(caller.created_time))
    );
  log("PREFLIGHT_CONTRACT=" + (p ? "PASS" : "REFUSED"));
  log("CALLER_CONTRACT=" + (c ? "PASS" : "REFUSED"));
  const recent = await graph(scope.pageId + "/posts", RECENT_FIELDS, "RECENT_POSTS", PAGE_LIMIT);
  if (!Array.isArray(recent?.data)) throw new Error("GRAPH_DISCOVERY_REFUSED");
  let candidates = 0,
    excluded = 0;
  for (const item of recent.data.slice(0, PAGE_LIMIT)) {
    const postId = typeof item?.id === "string" ? item.id.split("_")[1] : "";
    const date = Date.parse(item?.created_time);
    const url = FACEBOOK_ID.test(postId || "") ? exactPost(scope, item, postId) : null;
    if (
      !url ||
      !Number.isFinite(date) ||
      typeof item.message !== "string" ||
      !item.message.trim() ||
      /จดหมายข่าว|newsletter/i.test(item.message)
    ) {
      excluded++;
      continue;
    }
    const title = facebookImportTitle(item.message);
    if (
      !title ||
      [...title].some((ch) => ch.codePointAt(0) < 32 || (ch.codePointAt(0) >= 127 && ch.codePointAt(0) <= 159)) ||
      /EA[A-Za-z0-9_-]{25,}/.test(title)
    ) {
      excluded++;
      continue;
    }
    const publicState = await publicCheck(fetcher, origin, scope, postId);
    log(
      "OFFICIAL_POST=" +
        JSON.stringify({
          postId,
          createdAt: new Date(date).toISOString(),
          title,
          permalink: url,
          mediaTypes: types(item),
          publicState,
          editorialReviewRequired: true
        })
    );
    candidates++;
  }
  log(`GRAPH_DISCOVERY; CANDIDATES=${candidates}; EXCLUDED_OR_UNSUPPORTED=${excluded}; NO_WRITES`);
  if (!p || !c) throw new Error("GRAPH_POST_CONTRACT_REFUSED");
  log("GRAPH_PROBE=PASS; NO_WRITES");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await runGraphProbe(process.env);
  } catch {
    console.error("GRAPH_PROBE=REFUSED; NO_WRITES");
    process.exitCode = 1;
  }
}
