import type { PublicReadTransport } from "./features/public-read/request";
import { isReservedPublicRootSlug, PUBLIC_ROUTE_REGISTRY } from "./public/routing/publicRouteRegistry";
import { finalizeSlug } from "./utils/slug";

// The public registry is authoritative for static SSR routes and reserved slugs.
const STATIC_PUBLIC_SSR_PATHS = new Set(PUBLIC_ROUTE_REGISTRY.map(({ path }) => path));

const RESERVED_SINGLE_SEGMENT_PATHS = new Set([
  "/admin",
  "/api",
  "/login",
  "/activate-account",
  "/reset-password",
  "/sitemap.xml",
  "/robots.txt"
]);

const BLOCKED_LEGACY_PERMALINK_PATHS = new Set(["/ip", "/null", "/undefined"]);
const LEGACY_FILE_PROBE_PATTERN = /\.(?:asp|aspx|bak|cgi|css|env|git|gz|ico|ini|js|json|map|php|sql|tar|txt|xml|zip)$/i;
const MAX_LEGACY_SLUG_LENGTH = 160;
// Each UTF-16 code unit needs at most nine percent-encoded characters (three UTF-8 bytes).
const MAX_ENCODED_LEGACY_SLUG_LENGTH = MAX_LEGACY_SLUG_LENGTH * 9;

function isLegacyPermalinkPath(pathname: string) {
  return (
    /^\/[^/]+$/.test(pathname) && !STATIC_PUBLIC_SSR_PATHS.has(pathname) && !RESERVED_SINGLE_SEGMENT_PATHS.has(pathname)
  );
}

function readLegacyPermalinkSlug(pathname: string) {
  const segment = pathname.slice(1);
  // ASVS 2.2.1: bound the encoded input before decoding; URL encoding must not reduce the slug limit.
  if (
    !segment ||
    segment.length > MAX_ENCODED_LEGACY_SLUG_LENGTH ||
    segment.startsWith(".") ||
    LEGACY_FILE_PROBE_PATTERN.test(segment)
  ) {
    return null;
  }

  // ASVS 1.1.1: decode once; malformed input is never a content identifier.
  let slug: string;
  try {
    slug = decodeURIComponent(segment);
  } catch {
    return null;
  }

  if (
    slug.length > MAX_LEGACY_SLUG_LENGTH ||
    !/^[\p{L}\p{N}][\p{L}\p{N}\p{M}-]*$/u.test(slug) ||
    slug !== finalizeSlug(slug) ||
    isReservedPublicRootSlug(slug) ||
    BLOCKED_LEGACY_PERMALINK_PATHS.has(`/${slug}`)
  ) {
    return null;
  }

  return slug;
}

export function isPublicSsrPath(pathname: string) {
  if (STATIC_PUBLIC_SSR_PATHS.has(pathname)) {
    return true;
  }

  if (/^\/(?:content|organization)\/[^/]+$/.test(pathname)) {
    return true;
  }

  return isLegacyPermalinkPath(pathname);
}

function createPublicNotFoundResponse() {
  return new Response("Not Found", {
    status: 404,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Robots-Tag": "noindex, nofollow"
    }
  });
}

async function resolveLegacyPermalinkResponse(request: Request, publicReadTransport?: PublicReadTransport) {
  const url = new URL(request.url);
  if (!isLegacyPermalinkPath(url.pathname)) {
    return null;
  }

  const slug = readLegacyPermalinkSlug(url.pathname);
  if (!slug) {
    return createPublicNotFoundResponse();
  }

  const { getPublicContentDetailSnapshot, isPublicContentNotFoundError } =
    await import("./features/public-content/api");

  let canonicalSlug: string;
  try {
    const snapshot = await getPublicContentDetailSnapshot(
      { slug },
      { signal: request.signal, transport: publicReadTransport }
    );
    const target = snapshot.item.slug;
    if (
      typeof target !== "string" ||
      target.length > MAX_LEGACY_SLUG_LENGTH ||
      !/^[\p{L}\p{N}][\p{L}\p{N}\p{M}-]*$/u.test(target) ||
      /[^\p{L}\p{N}\p{M}-]/u.test(target)
    ) {
      throw new Error("Invalid canonical content slug");
    }
    canonicalSlug = target;
  } catch (error) {
    if (isPublicContentNotFoundError(error)) {
      return createPublicNotFoundResponse();
    }
    throw error;
  }

  return new Response(null, {
    status: 301,
    headers: {
      Location: `/content/${encodeURIComponent(canonicalSlug)}`
    }
  });
}

export async function renderPublicSsrDocument(
  request: Request,
  {
    publicReadTransport,
    maximumHtmlBytes
  }: { publicReadTransport?: PublicReadTransport; maximumHtmlBytes?: number } = {}
) {
  const legacyPermalinkResponse = await resolveLegacyPermalinkResponse(request, publicReadTransport);
  if (legacyPermalinkResponse) {
    return legacyPermalinkResponse;
  }

  // Legacy redirects and probe 404s do not need to initialize the React SSR graph.
  const { renderSsrResponse } = await import("./entry-server");
  return renderSsrResponse(request, { publicReadTransport, maximumHtmlBytes });
}
