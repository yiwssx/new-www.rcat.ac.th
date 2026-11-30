import {
  buildSitemapUrls,
  createSitemapXml,
  createStaticSitemapXml,
  loadSitemapData,
  normalizeSiteUrl,
  trimTrailingSlash
} from "../server/publicSitemap/core.mjs";

// Preserve the existing public helper API for consumers and tests.
export {
  STATIC_INDEXABLE_ROUTES,
  buildSitemapUrls,
  createSitemapXml,
  createStaticSitemapXml,
  getPublishedContentSitemapRoute,
  getPublishedOrganizationSitemapRoute,
  loadSitemapData,
  normalizeInternalRoute,
  normalizeSiteUrl
} from "../server/publicSitemap/core.mjs";

const SITEMAP_MEMORY_TTL_MS = 5 * 60 * 1000;
const SITEMAP_BROWSER_CACHE_CONTROL = "public, max-age=0, must-revalidate";
const SITEMAP_LIVE_CDN_CACHE_CONTROL = "public, max-age=600, stale-while-revalidate=86400, stale-if-error=86400";
const SITEMAP_FALLBACK_CDN_CACHE_CONTROL = "public, max-age=60, stale-while-revalidate=300, stale-if-error=86400";

// These caches remain Vercel/Node-owned; the Workers candidate never imports them.
let lastKnownGoodSitemap = null;
let liveSitemapCache = null;
let liveSitemapRefresh = null;

function inferSiteUrl(request) {
  const forwardedProto = String(request.headers?.["x-forwarded-proto"] || "https")
    .split(",")[0]
    .trim();
  const forwardedHost = String(request.headers?.["x-forwarded-host"] || request.headers?.host || "")
    .split(",")[0]
    .trim();
  return forwardedHost ? `${forwardedProto}://${forwardedHost}` : "https://www.rcat.ac.th";
}

function createLiveCacheKey(siteUrl, apiBaseUrl) {
  return `${siteUrl}\n${trimTrailingSlash(apiBaseUrl)}`;
}

async function getLiveSitemap(siteUrl, apiBaseUrl) {
  const key = createLiveCacheKey(siteUrl, apiBaseUrl);
  const now = Date.now();

  if (liveSitemapCache?.key === key && liveSitemapCache.expiresAt > now) {
    return { xml: liveSitemapCache.xml, mode: "memory-cache" };
  }

  if (liveSitemapRefresh?.key === key) {
    return { xml: await liveSitemapRefresh.promise, mode: "live" };
  }

  const promise = (async () => {
    const data = await loadSitemapData(apiBaseUrl);
    const urls = buildSitemapUrls({ siteUrl, content: data.content, organization: data.organization });
    const xml = createSitemapXml(urls);

    lastKnownGoodSitemap = { siteUrl, xml };
    liveSitemapCache = {
      key,
      xml,
      expiresAt: Date.now() + SITEMAP_MEMORY_TTL_MS
    };

    return xml;
  })();

  liveSitemapRefresh = { key, promise };

  try {
    return { xml: await promise, mode: "live" };
  } finally {
    if (liveSitemapRefresh?.promise === promise) {
      liveSitemapRefresh = null;
    }
  }
}

function sendSitemapResponse(request, response, xml, mode, cdnCacheControl) {
  response.setHeader("Content-Type", "application/xml; charset=utf-8");
  response.setHeader("Cache-Control", SITEMAP_BROWSER_CACHE_CONTROL);
  response.setHeader("Vercel-CDN-Cache-Control", cdnCacheControl);
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-RCAT-Sitemap-Mode", mode);
  response.status(200);

  if (request.method === "HEAD") {
    response.end();
    return;
  }

  response.end(xml);
}

export function resetSitemapRuntimeCacheForTests() {
  lastKnownGoodSitemap = null;
  liveSitemapCache = null;
  liveSitemapRefresh = null;
}

export default async function sitemap(request, response) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.setHeader("Allow", "GET, HEAD");
    response.status(405).end();
    return;
  }

  const siteUrl = normalizeSiteUrl(
    process.env.PUBLIC_SITE_URL || process.env.VITE_PUBLIC_SITE_URL || inferSiteUrl(request)
  );
  const apiBaseUrl = process.env.CLOUDFLARE_PUBLIC_API_URL || process.env.VITE_CLOUDFLARE_PUBLIC_API_URL;

  try {
    const result = await getLiveSitemap(siteUrl, apiBaseUrl);
    sendSitemapResponse(request, response, result.xml, result.mode, SITEMAP_LIVE_CDN_CACHE_CONTROL);
  } catch (error) {
    const hasCompatibleLastKnownGood = lastKnownGoodSitemap?.siteUrl === siteUrl;
    const xml = hasCompatibleLastKnownGood ? lastKnownGoodSitemap.xml : createStaticSitemapXml(siteUrl);
    const mode = hasCompatibleLastKnownGood ? "last-known-good" : "static-fallback";

    console.error("Runtime sitemap generation degraded", {
      message: error instanceof Error ? error.message : String(error),
      mode
    });

    sendSitemapResponse(request, response, xml, mode, SITEMAP_FALLBACK_CDN_CACHE_CONTROL);
  }
}
