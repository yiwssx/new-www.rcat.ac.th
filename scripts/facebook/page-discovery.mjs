import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  canonicalFacebookPermalink,
  canonicalFacebookReel,
  FACEBOOK_ID,
  facebookImportTitle
} from "../../shared/facebookImportScope.ts";
import { reconcileFacebookCandidates, validateFacebookSnapshot } from "./bulk-reconciliation.mjs";
import {
  CALLER_FIELDS,
  PAGE_LIMIT,
  exactPost,
  graphRead,
  publicSource,
  reviewedScope,
  types
} from "./graph-read-probe.mjs";

const POSTS = CALLER_FIELDS + ",attachments{type,target{id,url},subattachments{type}}";
// The Page video_reels edge returns Video fields, not Page Post fields.
const REELS = "id,from{id},published,privacy,permalink_url,description,picture,created_time";
const MAX_PAGES = 3;

function preview(raw) {
  if (typeof raw !== "string" || raw.length > 4096) return false;
  try {
    const url = new URL(raw);
    return (
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.hash &&
      (url.hostname === "fbcdn.net" || url.hostname.endsWith(".fbcdn.net")) &&
      url.pathname !== "/"
    );
  } catch {
    return false;
  }
}

function source(scope, row, reels, token) {
  const id = typeof row?.id === "string" ? row.id : "";
  const postId = reels ? id : id.split("_")[1];
  if (!FACEBOOK_ID.test(postId || "")) return null;
  let permalink;
  if (reels) {
    if (!publicSource(scope, row, row.published) || !preview(row.picture)) return null;
    try {
      permalink = canonicalFacebookReel(postId, row.permalink_url);
    } catch {
      return null;
    }
  } else {
    permalink = exactPost(scope, row, postId);
    if (!permalink) return null;
    // Video attachment types alone do not establish Reel identity.
    if (
      types(row).includes("reel") ||
      (Array.isArray(row.attachments?.data) && row.attachments.data.some((a) => /\/reel\//i.test(a?.target?.url)))
    )
      return null;
  }
  const date = typeof row.created_time === "string" ? Date.parse(row.created_time) : NaN;
  const message = reels ? row.description : row.message;
  if (
    !Number.isFinite(date) ||
    date > Date.now() + 60000 ||
    typeof message !== "string" ||
    !message.trim() ||
    message.length > 12000 ||
    message.includes(token) ||
    /EA[A-Za-z0-9_-]{25,}|access_token|##\[|::/i.test(message)
  )
    return null;
  const compact = message.normalize("NFKC").replace(/[\s\p{Cf}_-]/gu, "");
  if (/จดหมายข่าว|newsletter/i.test(compact)) return null;
  const title = facebookImportTitle(message);
  if (!title || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(title)) return null;
  return {
    kind: reels ? "reel" : "post",
    postId,
    permalink,
    createdAt: new Date(date).toISOString(),
    title,
    ...(reels ? { preview: "FB_CDN_URL_ONLY" } : { mediaTypes: types(row) }),
    newsletterReviewRequired: /ฉบับที่|ข่าวสารประจำ|วารสาร|bulletin/i.test(compact),
    editorialReviewRequired: true
  };
}

// A broad historic reconciliation match is only a review signal. Suppress a
// candidate only when the complete identifier or a validated canonical alias
// proves that the snapshot has reserved the same source.
function confirmedMatch(scope, item, row) {
  const { postId, kind } = item;
  for (const pageId of scope.permalinkIds) {
    if (row.id === "facebook-post-" + pageId + "-" + postId || row.slug === "facebook-" + pageId + "-" + postId)
      return true;
  }
  try {
    if (kind === "reel") {
      canonicalFacebookReel(postId, row.canonical_url);
      return true;
    }
    const canonical = canonicalFacebookPermalink(scope, postId, row.canonical_url);
    const url = new URL(canonical);
    return url.pathname.endsWith(".php") ? url.searchParams.size === 2 : !url.search;
  } catch {
    return false;
  }
}

// Resume at the same second and require the exact boundary item. Never expose a
// provider URL, opaque cursor, access token or signed preview in a workflow log.
function boundaryKey(row, scope, reels) {
  const id = typeof row?.id === "string" ? row.id : "";
  const postId = reels ? id : id.split("_")[1];
  if (!FACEBOOK_ID.test(postId || "") || (!reels && id !== scope.pageId + "_" + postId)) return null;
  // The last row can be excluded. Keep its identity out of the report.
  return createHash("sha256")
    .update(scope.pageId + ":" + id)
    .digest("hex")
    .slice(0, 32);
}
function continuation(raw, reels) {
  if (!raw) return {};
  const match = /^(post|reel)-(\d{10})-([a-f0-9]{32})$/.exec(raw);
  if (!match || match[1] !== (reels ? "reel" : "post") || Number(match[2]) > Date.now() / 1000)
    throw new Error("DISCOVERY_CONTINUATION_REFUSED");
  return { until: Number(match[2]) + 1, boundary: match[3] };
}

export async function discoverPage(env, snapshot, fetcher = fetch, log = console.log) {
  const scope = reviewedScope(env);
  const reels = env.FACEBOOK_IMPORT_OPERATION === "reels-probe";
  const token = env.FACEBOOK_IMPORT_GRAPH_TOKEN;
  if ((!reels && env.FACEBOOK_IMPORT_OPERATION !== "discovery") || !/^\S+$/.test(token || ""))
    throw new Error("DISCOVERY_REFUSED");
  validateFacebookSnapshot(snapshot);
  const { until, boundary } = continuation(env.FACEBOOK_IMPORT_CONTINUATION, reels);
  const me = await graphRead(fetcher, token, "me", "id", "ME");
  log(me.diagnostic);
  if (me.value?.id !== scope.pageId) throw new Error("GRAPH_PAGE_IDENTITY_REFUSED");

  const records = new Map();
  const cursors = new Set();
  let after,
    next = null,
    excluded = 0,
    duplicates = 0,
    waiting = Boolean(boundary);
  for (let page = 1; page <= MAX_PAGES; page++) {
    const result = await graphRead(
      fetcher,
      token,
      scope.pageId + (reels ? "/video_reels" : "/posts"),
      reels ? REELS : POSTS,
      reels ? "PAGE_REELS" : "PAGE_POSTS",
      PAGE_LIMIT,
      { after, until }
    );
    log(result.diagnostic);
    const data = result.value?.data;
    if (!Array.isArray(data) || data.length > PAGE_LIMIT) {
      if (reels) log("REELS_UNSUPPORTED_OR_UNAVAILABLE; NO_WRITES");
      throw new Error("DISCOVERY_RESPONSE_REFUSED");
    }
    for (const row of data) {
      if (waiting) {
        if (
          boundaryKey(row, scope, reels) === boundary &&
          Math.floor(Date.parse(row.created_time) / 1000) === until - 1
        )
          waiting = false;
        continue;
      }
      const record = source(scope, row, reels, token);
      if (!record) excluded++;
      else if (records.has(record.postId)) duplicates++;
      else records.set(record.postId, record);
    }
    const paging = result.value.paging;
    if (!paging?.next) break;
    after = paging.cursors?.after;
    if (typeof paging.next !== "string" || cursors.has(after)) throw new Error("DISCOVERY_PAGING_REFUSED");
    cursors.add(after);
    // Some Page edges return a time-based next URL without cursors.
    if (page === MAX_PAGES || after == null) {
      const last = data.at(-1);
      const seconds = Math.floor(Date.parse(last?.created_time) / 1000);
      const key = boundaryKey(last, scope, reels);
      if (!key || !Number.isFinite(seconds) || waiting) throw new Error("DISCOVERY_BOUNDARY_REFUSED");
      next = [reels ? "reel" : "post", seconds, key].join("-");
      continuation(next, reels);
      if (next === env.FACEBOOK_IMPORT_CONTINUATION) throw new Error("DISCOVERY_STALLED");
      break;
    }
  }
  if (waiting) throw new Error("DISCOVERY_BOUNDARY_MISSING");
  const items = [...records.values()];
  const candidates = items.map(({ postId, permalink }) => ({
    id: "facebook-post-" + scope.pageId + "-" + postId,
    slug: "facebook-" + scope.pageId + "-" + postId,
    postId,
    canonicalUrls: [permalink]
  }));
  const results = candidates.length ? reconcileFacebookCandidates(snapshot, candidates) : [];
  const reviews = [];
  let ambiguous = 0;
  for (const [index, item] of items.entries()) {
    const matches = results[index].matches;
    const confirmed = matches.filter((row) => confirmedMatch(scope, item, row)).length;
    if (matches.length && confirmed === matches.length) {
      duplicates++;
      continue;
    }
    const dedupReviewRequired = matches.length > 0;
    let dedupState = "NO_MATCH_IN_SNAPSHOT";
    if (dedupReviewRequired) {
      ambiguous++;
      dedupState = confirmed ? "CONFIRMED_AND_AMBIGUOUS" : "AMBIGUOUS";
    }
    reviews.push({ ...item, dedupReviewRequired, dedupState });
  }
  if (reels && excluded) log("REELS_EXCLUDED_UNVERIFIED_OR_EDITORIAL=" + excluded);
  // ASVS 16.2.5, 16.4.1: only verified public fields, never the raw Graph/D1 responses.
  for (const review of reviews) log("REVIEW=" + JSON.stringify(review));
  log(
    "DISCOVERY=" + JSON.stringify({ reviews: reviews.length, duplicates, ambiguous, excluded, next }) + "; NO_WRITES"
  );
  return { reviews, duplicates, ambiguous, excluded, next };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const snapshot = JSON.parse(await readFile(join(process.env.RUNNER_TEMP, "facebook-snapshot.json"), "utf8"));
    await discoverPage(process.env, snapshot);
  } catch {
    console.error("DISCOVERY_REFUSED; NO_WRITES");
    process.exitCode = 1;
  }
}
