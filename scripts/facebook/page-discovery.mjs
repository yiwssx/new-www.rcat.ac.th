import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  canonicalFacebookPermalink,
  canonicalFacebookReel,
  providerFacebookReelPermalink,
  FACEBOOK_REEL_FIELDS,
  FACEBOOK_REEL_IMPORT_FIELDS,
  parseFacebookReelLegacyPostId,
  verifiedFacebookReelSource,
  facebookReelSourceDigest,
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
const REELS = FACEBOOK_REEL_IMPORT_FIELDS;
const MAX_PAGES = 3;
const MAX_REEL_DETAIL_PROBES = 5;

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

function relativeReelRejection(raw) {
  if (
    !/^\/[A-Za-z0-9_./-]+$/.test(raw) ||
    /\s/.test(raw) ||
    raw.includes("//") ||
    raw.split("/").some((segment) => segment === "." || segment === "..")
  )
    return "PERMALINK_RELATIVE_UNSAFE";
  return /^\/reel\/\d{8,25}\/?$/.test(raw) ? "PERMALINK_ID_MISMATCH" : "PERMALINK_PATH_UNSUPPORTED";
}

// Diagnostics only: the source() gate remains the sole acceptance decision.
// Count fixed rejection labels, never provider data or excluded identities.
function reelRejectionReasons(scope, row, token) {
  const reasons = [];
  const id = typeof row?.id === "string" ? row.id : "";
  const validId = FACEBOOK_ID.test(id);
  if (!validId) reasons.push(row?.id == null ? "ID_MISSING" : "ID_INVALID");
  if (row?.from?.id == null) reasons.push("OWNER_MISSING");
  else if (!scope.pageIds.has(row.from.id)) reasons.push("OWNER_NOT_IN_SCOPE");
  if (row?.published == null) reasons.push("PUBLISHED_MISSING");
  else if (row.published !== true) reasons.push("PUBLISHED_NOT_TRUE");
  const privacy = row?.privacy;
  if (privacy == null) reasons.push("PRIVACY_MISSING");
  else if (typeof privacy !== "object" || Array.isArray(privacy)) reasons.push("PRIVACY_SHAPE_INVALID");
  else if (privacy.value == null) reasons.push("PRIVACY_VALUE_MISSING");
  else if (privacy.value !== "EVERYONE") reasons.push("PRIVACY_NOT_PUBLIC");
  if (privacy?.allow || privacy?.deny) reasons.push("PRIVACY_RESTRICTED");
  if (
    row?.targeting != null &&
    (typeof row.targeting !== "object" || Array.isArray(row.targeting) || Object.keys(row.targeting).length)
  )
    reasons.push("TARGETING_RESTRICTED");
  if (!preview(row?.picture)) {
    if (row?.picture == null || row.picture === "") reasons.push("PREVIEW_MISSING");
    else if (typeof row.picture !== "string" || row.picture.length > 4096) reasons.push("PREVIEW_FORMAT_INVALID");
    else {
      try {
        const url = new URL(row.picture);
        reasons.push(
          url.hostname !== "fbcdn.net" && !url.hostname.endsWith(".fbcdn.net")
            ? "PREVIEW_HOST_INVALID"
            : "PREVIEW_FORMAT_INVALID"
        );
      } catch {
        reasons.push("PREVIEW_FORMAT_INVALID");
      }
    }
  }
  const permalink = row?.permalink_url;
  if (permalink == null || permalink === "") reasons.push("PERMALINK_MISSING");
  else if (typeof permalink !== "string" || permalink.length > 4096) reasons.push("PERMALINK_FORMAT_INVALID");
  else if (validId) {
    try {
      providerFacebookReelPermalink(id, permalink);
    } catch {
      if (permalink.startsWith("/")) reasons.push(relativeReelRejection(permalink));
      else {
        try {
          const url = new URL(permalink);
          if (
            url.protocol !== "https:" ||
            url.username ||
            url.password ||
            url.port ||
            url.hash ||
            !["www.facebook.com", "facebook.com", "m.facebook.com", "web.facebook.com"].includes(url.hostname)
          )
            reasons.push("PERMALINK_UNSAFE");
          else if (url.search) reasons.push("PERMALINK_QUERY");
          else if (/^\/reel\/\d{8,25}\/?$/.test(url.pathname)) reasons.push("PERMALINK_ID_MISMATCH");
          else reasons.push("PERMALINK_PATH_UNSUPPORTED");
        } catch {
          reasons.push("PERMALINK_FORMAT_INVALID");
        }
      }
    }
  }
  const date = typeof row?.created_time === "string" ? Date.parse(row.created_time) : NaN;
  if (row?.created_time == null) reasons.push("DATE_MISSING");
  else if (!Number.isFinite(date) || date > Date.now() + 60000) reasons.push("DATE_INVALID");
  const message = row?.description;
  if (message == null) reasons.push("DESCRIPTION_MISSING");
  else if (typeof message !== "string" || !message.trim()) reasons.push("DESCRIPTION_INVALID");
  else if (message.length > 12000) reasons.push("DESCRIPTION_TOO_LONG");
  else if (message.includes(token) || /EA[A-Za-z0-9_-]{25,}|access_token|##\[|::/i.test(message))
    reasons.push("DESCRIPTION_UNSAFE");
  else {
    const compact = message.normalize("NFKC").replace(/[\s\p{Cf}_-]/gu, "");
    if (/จดหมายข่าว|newsletter/i.test(compact)) reasons.push("NEWSLETTER");
    const title = facebookImportTitle(message);
    if (!title || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(title)) reasons.push("TITLE_INVALID");
  }
  return reasons.length ? reasons : ["UNCLASSIFIED"];
}

function source(scope, row, reels, token) {
  const id = typeof row?.id === "string" ? row.id : "";
  const postId = reels ? id : id.split("_")[1];
  if (!FACEBOOK_ID.test(postId || "")) return null;
  let permalink;
  if (reels) {
    if (!publicSource(scope, row, row.published) || !preview(row.picture)) return null;
    try {
      permalink = providerFacebookReelPermalink(postId, row.permalink_url);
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
function stableMatch(scope, postId, row) {
  for (const pageId of scope.permalinkIds) {
    if (row.id === "facebook-post-" + pageId + "-" + postId || row.slug === "facebook-" + pageId + "-" + postId)
      return true;
  }
  return false;
}
function confirmedPostPermalink(scope, postId, raw) {
  try {
    const canonical = canonicalFacebookPermalink(scope, postId, raw);
    const url = new URL(canonical);
    return url.pathname.endsWith(".php") ? url.searchParams.size === 2 : !url.search;
  } catch {
    return false;
  }
}
function confirmedMatch(scope, item, row) {
  const { postId, kind, legacyPostId } = item;
  if (stableMatch(scope, postId, row)) return true;
  if (kind !== "reel") return confirmedPostPermalink(scope, postId, row.canonical_url);
  try {
    canonicalFacebookReel(postId, row.canonical_url);
    return true;
  } catch {
    return Boolean(
      legacyPostId &&
      (stableMatch(scope, legacyPostId, row) || confirmedPostPermalink(scope, legacyPostId, row.canonical_url))
    );
  }
}
function candidate(scope, item, includeLegacy = false) {
  return {
    id: "facebook-post-" + scope.pageId + "-" + item.postId,
    slug: "facebook-" + scope.pageId + "-" + item.postId,
    postId: item.postId,
    canonicalUrls: [item.permalink],
    ...(includeLegacy && item.legacyPostId && item.legacyPostId !== item.postId ? { postKey: item.legacyPostId } : {})
  };
}
function edgeLegacy(scope, item, row, token) {
  try {
    const legacyPostId = parseFacebookReelLegacyPostId(scope, row.post_id);
    if (!legacyPostId) return { legacyVerification: "EDGE_MISSING" };
    // Use the exact same stricter source/alias contract as the Worker.
    verifiedFacebookReelSource(scope, item.postId, row, token);
    return { legacyPostId, legacyVerification: "VERIFIED_EDGE" };
  } catch {
    return { legacyVerification: "EDGE_REFUSED" };
  }
}
async function detailLegacy(scope, item, token, fetcher, log) {
  const detail = await graphRead(fetcher, token, item.postId, REELS, "REEL_DETAIL");
  log(detail.diagnostic);
  if (!detail.value) return { legacyVerification: "DETAIL_UNAVAILABLE" };
  try {
    const proof = verifiedFacebookReelSource(scope, item.postId, detail.value, token);
    if (
      (await facebookReelSourceDigest(item.postId, proof.canonical, proof.message, proof.timestamp)) !==
      item.sourceDigest
    )
      return { legacyVerification: "DETAIL_SOURCE_MISMATCH" };
    return proof.legacyPostId
      ? { legacyPostId: proof.legacyPostId, legacyVerification: "VERIFIED_DETAIL" }
      : { legacyVerification: "DETAIL_MISSING" };
  } catch {
    return { legacyVerification: "DETAIL_REFUSED" };
  }
}
function overlappingReelIds(items) {
  const owners = new Map();
  const collisions = new Set();
  for (const item of items) {
    for (const id of new Set([item.postId, ...(item.legacyPostId ? [item.legacyPostId] : [])])) {
      if (owners.has(id)) {
        collisions.add(owners.get(id));
        collisions.add(item.postId);
      } else owners.set(id, item.postId);
    }
  }
  return collisions;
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
  const primaryReasons = {},
    overlappingReasons = {};
  let reelFields = REELS;
  let after,
    next = null,
    excluded = 0,
    duplicates = 0,
    waiting = Boolean(boundary);
  for (let page = 1; page <= MAX_PAGES; page++) {
    let result = await graphRead(
      fetcher,
      token,
      scope.pageId + (reels ? "/video_reels" : "/posts"),
      reels ? reelFields : POSTS,
      reels ? "PAGE_REELS" : "PAGE_POSTS",
      PAGE_LIMIT,
      { after, until }
    );
    log(result.diagnostic);
    // Only one field-compatibility fallback, never a retry on authorization or
    // transport errors. Missing legacy evidence stays review-only.
    if (reels && page === 1 && !result.value && result.diagnostic.includes("KIND=HTTP; HTTP=400; META_CODE=100;")) {
      reelFields = FACEBOOK_REEL_FIELDS;
      log("REELS_EDGE_FIELD_FALLBACK; LEGACY_PROOF_REQUIRED");
      result = await graphRead(fetcher, token, scope.pageId + "/video_reels", reelFields, "PAGE_REELS", PAGE_LIMIT, {
        after,
        until
      });
      log(result.diagnostic);
    }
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
      if (!record) {
        excluded++;
        if (reels) {
          const reasons = reelRejectionReasons(scope, row, token);
          const primary = reasons[0];
          primaryReasons[primary] = (primaryReasons[primary] || 0) + 1;
          for (const reason of reasons) overlappingReasons[reason] = (overlappingReasons[reason] || 0) + 1;
        }
      } else if (records.has(record.postId)) duplicates++;
      else {
        if (reels) {
          record.sourceDigest = await facebookReelSourceDigest(
            record.postId,
            record.permalink,
            row.description,
            record.createdAt
          );
          Object.assign(record, edgeLegacy(scope, record, row, token));
        }
        records.set(record.postId, record);
      }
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
  const candidates = items.map((item) => candidate(scope, item));
  const results = candidates.length ? reconcileFacebookCandidates(snapshot, candidates) : [];
  let detailProbes = 0;
  if (reels) {
    for (const [index, item] of items.entries()) {
      // A primary exact duplicate is already reserved; do not spend a detail
      // GET on it. A malformed relationship must never be laundered by fallback.
      const matches = results[index].matches;
      if (
        item.legacyVerification !== "EDGE_MISSING" ||
        (matches.length && matches.every((row) => confirmedMatch(scope, item, row)))
      )
        continue;
      if (detailProbes >= MAX_REEL_DETAIL_PROBES) {
        item.legacyVerification = "DETAIL_BUDGET_EXHAUSTED";
        continue;
      }
      detailProbes++;
      Object.assign(item, await detailLegacy(scope, item, token, fetcher, log));
    }
  }
  const collisions = reels ? overlappingReelIds(items) : new Set();
  const reviews = [];
  let ambiguous = 0,
    legacyUnverified = 0;
  for (const [index, item] of items.entries()) {
    // Reconcile each Reel independently: shared post_id values must produce a
    // review conflict rather than abort the entire bounded scan or hide rows.
    const matches =
      reels && item.legacyPostId && item.legacyPostId !== item.postId
        ? reconcileFacebookCandidates(snapshot, [candidate(scope, item, true)])[0].matches
        : results[index].matches;
    const confirmed = matches.filter((row) => confirmedMatch(scope, item, row)).length;
    const collision = collisions.has(item.postId);
    if (matches.length && confirmed === matches.length && !collision) {
      duplicates++;
      continue;
    }
    const unknownLegacy = reels && !item.legacyPostId;
    if (unknownLegacy) legacyUnverified++;
    const dedupReviewRequired = matches.length > 0 || collision || unknownLegacy;
    let dedupState = "NO_MATCH_IN_SNAPSHOT";
    if (collision) {
      ambiguous++;
      dedupState = "BATCH_ALIAS_CONFLICT";
    } else if (matches.length) {
      ambiguous++;
      dedupState = confirmed ? "CONFIRMED_AND_AMBIGUOUS" : "AMBIGUOUS";
    } else if (unknownLegacy) dedupState = "LEGACY_ID_UNVERIFIED";
    if (reels && dedupReviewRequired) {
      // A review-only result is not a reviewed publication selection. Never
      // emit its digest, or any raw provider/D1 evidence.
      const review = { ...item };
      delete review.sourceDigest;
      reviews.push({ ...review, dedupReviewRequired, dedupState });
    } else reviews.push({ ...item, dedupReviewRequired, dedupState });
  }
  if (reels) {
    if (excluded) log("REELS_EXCLUDED_UNVERIFIED_OR_EDITORIAL=" + excluded);
    log(
      "REELS_EXCLUSION_REASONS=" +
        JSON.stringify({ excluded, primary: primaryReasons, overlapping: overlappingReasons }) +
        "; NO_WRITES"
    );
  }
  // ASVS 16.2.5, 16.4.1: only verified public fields, never the raw Graph/D1 responses.
  for (const review of reviews) log("REVIEW=" + JSON.stringify(review));
  const reelStats = reels ? { legacyUnverified, detailProbes } : {};
  log(
    "DISCOVERY=" +
      JSON.stringify({ reviews: reviews.length, duplicates, ambiguous, excluded, next, ...reelStats }) +
      "; NO_WRITES"
  );
  return { reviews, duplicates, ambiguous, excluded, next, ...reelStats };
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
