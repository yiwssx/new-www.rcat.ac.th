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
