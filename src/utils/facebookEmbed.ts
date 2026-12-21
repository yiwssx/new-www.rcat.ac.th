import { isValidFacebookEmbedPermalink } from "../../shared/cmsLinkValidation";

const allowedFacebookHosts = new Set(["facebook.com", "www.facebook.com", "web.facebook.com", "m.facebook.com"]);
const facebookPostPluginBaseUrl = "https://www.facebook.com/plugins/post.php";
const defaultFacebookPostWidth = 500;
const minimumFacebookPostWidth = 350;
const maximumFacebookPostWidth = 750;

export type FacebookEmbedKind = "post" | "reel";

function hasUnsafeUrlCharacter(value: string) {
  for (const char of value) {
    const code = char.charCodeAt(0);

    if (code <= 31 || code === 127 || char === "\\" || /\s/.test(char)) {
      return true;
    }
  }

  return false;
}

/**
 * Checks if a Facebook URL is supported by the embedded post plugin.
 */
function parseAllowedFacebookUrl(value: string): URL | null {
  const input = String(value || "").trim();
  if (!input || input === "#" || hasUnsafeUrlCharacter(input)) {
    return null;
  }

  try {
    const parsed = new URL(input);
    // ASVS 1.2.2: require HTTPS, exact host membership, no userinfo or non-default port.
    if (
      parsed.protocol !== "https:" ||
      !allowedFacebookHosts.has(parsed.hostname.toLowerCase()) ||
      parsed.username ||
      parsed.password ||
      parsed.port
    ) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

function isSupportedFacebookPostPath(pathname: string, searchParams: URLSearchParams) {
  const normalizedPath = pathname.toLowerCase();
  const segments = normalizedPath.split("/").filter(Boolean);

  // Support permalink.php?story_fbid=...&id=...
  if (normalizedPath === "/permalink.php") {
    return Boolean(searchParams.get("story_fbid") && searchParams.get("id"));
  }

  // Support story.php?story_fbid=...&id=...
  if (normalizedPath === "/story.php") {
    return Boolean(searchParams.get("story_fbid") && searchParams.get("id"));
  }

  // Support /{page}/posts/{postId}. The post id is required; /{page}/posts/ alone
  // is a collection path and must never be treated as an embeddable permalink.
  if (segments.length === 3 && segments[1] === "posts") {
    return Boolean(segments[0] && segments[2]);
  }

  return false;
}

/**
 * Checks if a Facebook URL is a direct Reel permalink that can be rendered by
 * the Meta SDK/XFBML video path. Share redirect URLs are intentionally excluded.
 */
function isSupportedFacebookReelPath(pathname: string) {
  const segments = pathname.toLowerCase().split("/").filter(Boolean);

  return segments.length === 2 && segments[0] === "reel" && Boolean(segments[1]);
}

function getSupportedFacebookEmbedKind(pathname: string, searchParams: URLSearchParams): FacebookEmbedKind | "" {
  if (isSupportedFacebookReelPath(pathname)) {
    return "reel";
  }

  return isSupportedFacebookPostPath(pathname, searchParams) ? "post" : "";
}

/**
 * Checks if a URL is a valid Facebook URL but not supported for direct embedding.
 * These URLs should show a fallback message instead of an embed.
 */
function isValidButUnsupportedFacebookPath(pathname: string, searchParams: URLSearchParams) {
  const normalizedPath = pathname.toLowerCase();
  const segments = normalizedPath.split("/").filter(Boolean);

  // /share/p/... paths
  if (segments[0] === "share" && segments[1] === "p" && segments.length >= 3) {
    return true;
  }

  // /share/v/... paths
  if (segments[0] === "share" && segments[1] === "v" && segments.length >= 3) {
    return true;
  }

  // /share/r/... Reel redirect paths are not stable plugin permalinks.
  if (segments[0] === "share" && segments[1] === "r" && segments.length >= 3) {
    return true;
  }

  // /watch/... paths (videos)
  if (segments[0] === "watch" && (segments.length >= 2 || Boolean(searchParams.get("v")))) {
    return true;
  }

  // /photo.php paths (photos)
  if (normalizedPath === "/photo.php" && Boolean(searchParams.get("fbid"))) {
    return true;
  }

  // Group URLs
  if (segments.length >= 2 && (segments[1] === "groups" || normalizedPath.includes("groups"))) {
    return true;
  }

  return false;
}

/**
 * Backward-compatible normalizer for Facebook content embeds.
 * It accepts public post permalinks and direct /reel/{id} permalinks.
 */
export function normalizeFacebookPostUrl(value: string): string {
  const parsed = parseAllowedFacebookUrl(value);
  return parsed && getSupportedFacebookEmbedKind(parsed.pathname, parsed.searchParams) ? parsed.toString() : "";
}

export function getFacebookEmbedKind(value: string): FacebookEmbedKind | "" {
  const url = normalizeFacebookPostUrl(value);

  if (!url) {
    return "";
  }

  try {
    const parsed = new URL(url);
    return getSupportedFacebookEmbedKind(parsed.pathname, parsed.searchParams);
  } catch {
    return "";
  }
}

export function isFacebookReelUrl(value: string): boolean {
  return getFacebookEmbedKind(value) === "reel";
}

// These imports are confirmed Reels whose original Facebook permalink was
// persisted as /{page}/posts/{id}. Only explicit identities belong here.
// Every other /posts/ URL must remain a post and must never be promoted to a
// Reel by runtime probing.
const confirmedLegacyReelPosts = new Set<string>(["1609435494524655:1639846248150246"]);

function facebookPostKey(normalizedPostUrl: string) {
  try {
    const parsed = new URL(normalizedPostUrl);
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length < 3 || segments[1]?.toLowerCase() !== "posts") return "";
    return `${segments[0]}:${segments[2]}`;
  } catch {
    return "";
  }
}

function confirmedLegacyReelUrl(normalizedPostUrl: string) {
  const key = facebookPostKey(normalizedPostUrl);
  if (!key || !confirmedLegacyReelPosts.has(key)) return "";

  const postId = key.split(":")[1];
  return postId ? `https://www.facebook.com/reel/${encodeURIComponent(postId)}/` : "";
}

export function resolveFacebookReelEmbedUrl(normalizedPostUrl: string): string {
  const legacyReelUrl = normalizedPostUrl ? confirmedLegacyReelUrl(normalizedPostUrl) : "";
  // Preserve the PR #312 player contract for confirmed legacy Reels only.
  // Ordinary /posts/ URLs stay permanently on the post-plugin path.
  return legacyReelUrl || (normalizedPostUrl && isFacebookReelUrl(normalizedPostUrl) ? normalizedPostUrl : "");
}

/**
 * Checks if a URL is a valid but unsupported Facebook URL.
 * These URLs should render a fallback message instead of an embed.
 */
export function isUnsupportedFacebookUrl(value: string): boolean {
  const parsed = parseAllowedFacebookUrl(value);
  return parsed ? isValidButUnsupportedFacebookPath(parsed.pathname, parsed.searchParams) : false;
}

export function isFacebookUrl(value: string): boolean {
  return parseAllowedFacebookUrl(value) !== null;
}

export function isValidFacebookPostUrl(value: string): boolean {
  return isValidFacebookEmbedPermalink(value);
}

export function clampFacebookPostPluginWidth(value: number): number {
  return Math.min(
    maximumFacebookPostWidth,
    Math.max(minimumFacebookPostWidth, Math.round(Number.isFinite(value) ? value : defaultFacebookPostWidth))
  );
}

/**
 * Builds the iframe URL for regular Facebook posts only.
 * Reels intentionally fail closed here because their canonical renderer is the
 * Meta SDK/XFBML video path (`FacebookReelSdkEmbed`).
 */
export function buildFacebookPostPluginUrl(input: { href: string; showText: boolean; width: number }): string {
  const href = normalizeFacebookPostUrl(input.href);

  if (!href || getFacebookEmbedKind(href) !== "post") {
    return "";
  }

  const pluginUrl = new URL(facebookPostPluginBaseUrl);
  pluginUrl.searchParams.set("href", href);
  pluginUrl.searchParams.set("show_text", input.showText ? "true" : "false");
  pluginUrl.searchParams.set("width", String(clampFacebookPostPluginWidth(input.width)));

  return pluginUrl.toString();
}
