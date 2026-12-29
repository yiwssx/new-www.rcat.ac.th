// Trusted deployment configuration; never accept scope or destination from request data.
export const FACEBOOK_IMPORT_CATEGORIES = new Set([
  "ข่าวประชาสัมพันธ์",
  "กิจกรรม",
  "อบรม/โครงการ",
  "ผลงานและรางวัล",
  "ผลงานและความภาคภูมิใจ"
]);
export const FACEBOOK_IMPORT_PATH = "/api/automation/facebook-import";
export const FACEBOOK_IMPORT_GRAPH = "https://graph.facebook.com/v25.0";
export const FACEBOOK_ID = /^\d{8,25}$/;
const FACEBOOK_HOSTS = new Set(["www.facebook.com", "facebook.com", "m.facebook.com", "web.facebook.com"]);
export function parseFacebookImportScope(raw: unknown) {
  if (typeof raw !== "string" || raw.length > 2048) throw new Error("IMPORT_SCOPE_INVALID");
  const value = JSON.parse(raw) as Record<string, unknown>;
  if (
    !value ||
    Object.keys(value).sort().join(",") !== "accessAud,pageId,permalinkAliases,sourceAliases" ||
    typeof value.accessAud !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.accessAud) ||
    typeof value.pageId !== "string" ||
    !FACEBOOK_ID.test(value.pageId)
  )
    throw new Error("IMPORT_SCOPE_INVALID");
  const ids = (aliases: unknown) => {
    if (
      !Array.isArray(aliases) ||
      aliases.length > 10 ||
      aliases.some((id) => typeof id !== "string" || !FACEBOOK_ID.test(id)) ||
      new Set(aliases).size !== aliases.length
    )
      throw new Error("IMPORT_SCOPE_INVALID");
    return aliases as string[];
  };
  const source = [value.pageId, ...ids(value.sourceAliases)];
  const permalink = [...source, ...ids(value.permalinkAliases)];
  if (new Set(permalink).size !== permalink.length) throw new Error("IMPORT_SCOPE_INVALID");
  return {
    accessAud: value.accessAud,
    pageId: value.pageId,
    pageIds: new Set(source),
    permalinkIds: new Set(permalink)
  };
}
export type FacebookImportScope = ReturnType<typeof parseFacebookImportScope>;
function facebookUrl(postId: string, raw: unknown) {
  if (typeof raw !== "string" || raw.length > 4096 || !FACEBOOK_ID.test(postId))
    throw new Error("IMPORT_PERMALINK_INVALID");
  const url = new URL(raw);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    !FACEBOOK_HOSTS.has(url.hostname)
  )
    throw new Error("IMPORT_PERMALINK_INVALID");
  return url;
}

export function canonicalFacebookReel(videoId: string, raw: unknown) {
  const url = facebookUrl(videoId, raw);
  if (url.search || (url.pathname !== "/reel/" + videoId && url.pathname !== "/reel/" + videoId + "/"))
    throw new Error("IMPORT_PERMALINK_INVALID");
  return url.href;
}

export function canonicalFacebookPermalink(scope: FacebookImportScope, postId: string, raw: unknown) {
  const url = facebookUrl(postId, raw);
  const p = url.pathname.split("/").filter(Boolean);
  const path = p.length === 3 && p[1] === "posts" && p[2] === postId && scope.permalinkIds.has(p[0]);
  const query =
    ["/permalink.php", "/story.php"].includes(url.pathname) &&
    url.searchParams.getAll("story_fbid").length === 1 &&
    url.searchParams.getAll("id").length === 1 &&
    url.searchParams.get("story_fbid") === postId &&
    scope.permalinkIds.has(url.searchParams.get("id") || "");
  if (!path && !query) throw new Error("IMPORT_PERMALINK_INVALID");
  return url.href;
}
export function facebookImportTitle(message: string) {
  return [
    ...(message
      .split(/\r?\n/)
      .map((part) => part.trim())
      .find(Boolean) || "")
  ]
    .slice(0, 160)
    .join("");
}

// A provider Video may return a root-relative Reel path; validate its exact
// identity before adding a fixed origin. No URL guessing or general resolution.
export function providerFacebookReelPermalink(videoId: string, raw: unknown) {
  if (typeof raw === "string" && raw.startsWith("/")) {
    const path = "/reel/" + videoId;
    if (raw !== path && raw !== path + "/") throw new Error("IMPORT_PERMALINK_INVALID");
    return canonicalFacebookReel(videoId, "https://www.facebook.com" + raw);
  }
  return canonicalFacebookReel(videoId, raw);
}

export const FACEBOOK_REEL_FIELDS = "id,from{id},published,privacy,permalink_url,description,picture,created_time";
export const FACEBOOK_REEL_IMPORT_FIELDS = FACEBOOK_REEL_FIELDS + ",post_id";
function reelObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
export function verifiedFacebookReelSource(
  scope: FacebookImportScope,
  videoId: string,
  raw: unknown,
  graphToken: string,
  now = Date.now()
) {
  const value = reelObject(raw);
  const author = reelObject(value?.from);
  const privacy = reelObject(value?.privacy);
  const targeting = reelObject(value?.targeting);
  if (
    !value ||
    !FACEBOOK_ID.test(videoId) ||
    value.id !== videoId ||
    typeof author?.id !== "string" ||
    !scope.pageIds.has(author.id) ||
    value.published !== true ||
    privacy?.value !== "EVERYONE" ||
    privacy.allow ||
    privacy.deny ||
    (value.targeting != null && (!targeting || Object.keys(targeting).length))
  )
    throw new Error("REEL_SOURCE_REFUSED");
  let canonical: string;
  try {
    canonical = providerFacebookReelPermalink(videoId, value.permalink_url);
    // A write accepts only exact provider paths, not an absolute URL that
    // becomes valid after URL-parser traversal/escape normalization.
    const url = new URL(canonical);
    if (
      typeof value.permalink_url !== "string" ||
      (!value.permalink_url.startsWith("/") && value.permalink_url !== url.origin + url.pathname)
    )
      throw new Error("IMPORT_PERMALINK_INVALID");
  } catch {
    throw new Error("REEL_SOURCE_REFUSED");
  }
  const message = value.description;
  if (
    typeof message !== "string" ||
    !message.trim() ||
    message.length > 12000 ||
    !graphToken ||
    message.includes(graphToken) ||
    /EA[A-Za-z0-9_-]{25,}|access_token|##\[|::/i.test(message) ||
    /จดหมายข่าว|newsletter/i.test(message.normalize("NFKC").replace(/[\s\p{Cf}_-]/gu, ""))
  )
    throw new Error("REEL_TEXT_REFUSED");
  const title = facebookImportTitle(message);
  if (!title || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(title)) throw new Error("REEL_TEXT_REFUSED");
  const date = typeof value.created_time === "string" ? Date.parse(value.created_time) : NaN;
  if (!Number.isFinite(date) || date > now + 60000) throw new Error("REEL_TIMESTAMP_REFUSED");
  let imageUrl: URL;
  try {
    if (typeof value.picture !== "string" || value.picture.length > 4096) throw new Error("INVALID");
    imageUrl = new URL(value.picture);
    if (
      imageUrl.protocol !== "https:" ||
      imageUrl.username ||
      imageUrl.password ||
      imageUrl.port ||
      imageUrl.hash ||
      imageUrl.pathname === "/" ||
      (imageUrl.hostname !== "fbcdn.net" && !imageUrl.hostname.endsWith(".fbcdn.net"))
    )
      throw new Error("INVALID");
  } catch {
    throw new Error("REEL_PREVIEW_REFUSED");
  }
  const legacyPostId = parseFacebookReelLegacyPostId(scope, value.post_id);
  return { canonical, message, title, timestamp: new Date(date).toISOString(), imageUrl, legacyPostId };
}

// Optional Video.post_id is a secondary dedup identity, never publishing
// authority. Missing and malformed are distinct: do not invent a relationship.
export function parseFacebookReelLegacyPostId(scope: FacebookImportScope, raw: unknown): string | undefined {
  if (raw == null || raw === "") return undefined;
  if (typeof raw !== "string" || /\s/.test(raw)) throw new Error("REEL_SOURCE_REFUSED");
  const parts = raw.split("_");
  if (parts.length === 1 && FACEBOOK_ID.test(parts[0])) return parts[0];
  if (parts.length === 2 && scope.pageIds.has(parts[0]) && FACEBOOK_ID.test(parts[1])) return parts[1];
  throw new Error("REEL_SOURCE_REFUSED");
}

// Bind the protected reviewer selection to source-derived, non-secret public
// identity and text. Signed preview URLs can legitimately rotate.
export async function facebookReelSourceDigest(videoId: string, canonical: string, message: string, timestamp: string) {
  const bytes = new TextEncoder().encode(JSON.stringify([videoId, canonical, message, timestamp]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
