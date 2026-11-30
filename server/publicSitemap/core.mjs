import registryConfig from "../../config/public-routes.json" with { type: "json" };

const CONTENT_KINDS = ["news", "announcements", "blog"];
const SITEMAP_PAGE_SIZE = 100;
const SITEMAP_PAGE_FETCH_CONCURRENCY = 4;
const SITEMAP_FETCH_TIMEOUT_MS = 4_000;

const PUBLIC_ROUTE_REGISTRY = Array.isArray(registryConfig?.routes) ? registryConfig.routes : [];
const SYSTEM_RESERVED_ROOT_SLUGS = new Set(
  Array.isArray(registryConfig?.systemReservedRootSlugs)
    ? registryConfig.systemReservedRootSlugs
        .map((slug) =>
          String(slug || "")
            .trim()
            .toLowerCase()
        )
        .filter(Boolean)
    : []
);
const NON_INDEXABLE_PUBLIC_ROUTES = new Set(
  PUBLIC_ROUTE_REGISTRY.filter((route) => route?.indexable === false).map((route) => String(route.path || "").trim())
);

export const STATIC_INDEXABLE_ROUTES = PUBLIC_ROUTE_REGISTRY.filter(
  (route) => route?.indexable === true && route?.sitemap === true
).map((route) => String(route.path || "").trim());

export function trimTrailingSlash(value) {
  return String(value || "")
    .trim()
    .replace(/\/+$/, "");
}

function hasProtocol(value) {
  return /^[a-z][a-z\d+.-]*:\/\//i.test(value);
}

export function normalizeSiteUrl(value, fallback = "https://www.rcat.ac.th") {
  const normalized = trimTrailingSlash(value);
  if (!normalized) return normalizeSiteUrl(fallback, "");
  return hasProtocol(normalized) ? normalized : `https://${normalized}`;
}

function normalizeHostname(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
}

function decodePathSegment(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function encodeRoute(route) {
  if (route === "/") return "/";
  return `/${String(route || "")
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(decodePathSegment(segment)))
    .join("/")}`;
}

export function normalizeInternalRoute(href, siteUrl) {
  const value = String(href || "").trim();
  if (!value || value.startsWith("#") || /^(mailto|tel|javascript|data):/i.test(value)) {
    return "";
  }

  let url;
  let site;
  try {
    site = new URL(normalizeSiteUrl(siteUrl));
    url = new URL(value, `${site.origin}/`);
  } catch {
    return "";
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    normalizeHostname(url.hostname) !== normalizeHostname(site.hostname)
  ) {
    return "";
  }

  const pathname = url.pathname.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
  const rootSlug = pathname.replace(/^\/+/, "").split("/")[0]?.toLowerCase();

  if (NON_INDEXABLE_PUBLIC_ROUTES.has(pathname) || (rootSlug && SYSTEM_RESERVED_ROOT_SLUGS.has(rootSlug))) {
    return "";
  }

  return encodeRoute(pathname);
}

function normalizeSlug(value) {
  return String(value || "")
    .trim()
    .replace(/^\/+|\/+$/g, "");
}

function routeToUrl(siteUrl, route) {
  return route === "/" ? `${siteUrl}/` : `${siteUrl}${route}`;
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function isPublishedContent(item) {
  return Boolean(item?.slug) && item.status === "published";
}

function hasExternalCanonical(item, siteUrl) {
  const canonicalUrl = String(item?.canonicalUrl || "").trim();
  if (!/^https?:\/\//i.test(canonicalUrl)) return false;

  try {
    const site = new URL(normalizeSiteUrl(siteUrl));
    const canonical = new URL(canonicalUrl);
    return normalizeHostname(canonical.hostname) !== normalizeHostname(site.hostname);
  } catch {
    return false;
  }
}

export function getPublishedContentSitemapRoute(item, siteUrl) {
  if (!isPublishedContent(item) || item?.type === "organization" || hasExternalCanonical(item, siteUrl)) {
    return "";
  }

  const slug = normalizeSlug(item.slug);
  if (!slug) return "";

  const encodedSlug = slug
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(decodePathSegment(segment)))
    .join("/");

  return `/content/${encodedSlug}`;
}

export function getPublishedOrganizationSitemapRoute(unit) {
  const slug = String(unit?.slug || "").trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:-[\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*$/u.test(slug)) return "";
  return `/organization/${encodeURIComponent(slug)}`;
}

export function buildSitemapUrls({ siteUrl, content = [], organization = [] }) {
  const normalizedSiteUrl = normalizeSiteUrl(siteUrl);
  const routes = new Set(STATIC_INDEXABLE_ROUTES);

  for (const unit of organization) {
    const route = getPublishedOrganizationSitemapRoute(unit);
    if (route) routes.add(route);
  }

  for (const item of content) {
    const route = getPublishedContentSitemapRoute(item, normalizedSiteUrl);
    if (route) routes.add(route);
  }

  return [...routes]
    .map((route) => routeToUrl(normalizedSiteUrl, route))
    .sort((left, right) => left.localeCompare(right, "en"));
}

export function createSitemapXml(urls) {
  const entries = [...new Set(urls)].map((url) => `  <url>\n    <loc>${escapeXml(url)}</loc>\n  </url>`).join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

export function createStaticSitemapXml(siteUrl) {
  return createSitemapXml(buildSitemapUrls({ siteUrl, content: [] }));
}

async function fetchJson(url, { fetchImpl = fetch, readJson = (response) => response.json() } = {}) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SITEMAP_FETCH_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      headers: { Accept: "application/json" },
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`Public API returned HTTP ${response.status}`);
    const payload = await readJson(response, url);
    if (payload?.error || (Number.isFinite(payload?.statusCode) && payload.statusCode >= 400)) {
      throw new Error("Public API returned an application error");
    }
    return payload;
  } finally {
    clearTimeout(timeoutId);
  }
}

function getSnapshotItems(snapshot) {
  return Array.isArray(snapshot?.items) ? snapshot.items : [];
}

function getSnapshotPageItems(snapshot) {
  return Array.isArray(snapshot?.pageItems) ? snapshot.pageItems : [];
}

async function joinReads(tasks, awaitAll) {
  if (!awaitAll) return Promise.all(tasks);
  // Request-local runtime: finish all started reads, even if one fails.
  const results = await Promise.allSettled(tasks);
  const failure = results.find((result) => result.status === "rejected");
  if (failure) throw failure.reason;
  return results.map((result) => result.value);
}

async function loadPagesInBatches(firstPage, totalPages, getPage, awaitAll) {
  const snapshots = [firstPage];

  for (let first = 2; first <= totalPages; first += SITEMAP_PAGE_FETCH_CONCURRENCY) {
    const batchSize = Math.min(SITEMAP_PAGE_FETCH_CONCURRENCY, totalPages - first + 1);
    const batch = await joinReads(
      Array.from({ length: batchSize }, (_, index) => getPage(first + index)),
      awaitAll
    );
    snapshots.push(...batch);
  }

  return snapshots;
}

async function loadAnnouncementSnapshot(baseUrl, getJson, { maxAnnouncementPages = Infinity, awaitAll = false } = {}) {
  const getPage = (page) =>
    getJson(`${baseUrl}/api/public/content?kind=announcements&pagesPage=${page}&pagesPageSize=${SITEMAP_PAGE_SIZE}`);

  const firstSnapshot = await getPage(1);
  const totalPages = Math.max(1, Number(firstSnapshot?.pageItemsPagination?.totalPages) || 1);
  // ASVS 2.2.1: runtime-specific bounded pagination fails as a whole, not truncated success.
  if (
    Number.isFinite(maxAnnouncementPages) &&
    (!Number.isSafeInteger(totalPages) || totalPages > maxAnnouncementPages)
  ) {
    throw new Error("Sitemap page budget exceeded");
  }
  const snapshots = await loadPagesInBatches(firstSnapshot, totalPages, getPage, awaitAll);

  return {
    items: getSnapshotItems(firstSnapshot),
    pageItems: snapshots.flatMap(getSnapshotPageItems)
  };
}

export async function loadSitemapData(apiBaseUrl, options = {}) {
  const baseUrl = trimTrailingSlash(apiBaseUrl);
  if (!baseUrl) throw new Error("Cloudflare Public API URL is not configured");

  const getJson = (url) => fetchJson(url, options);

  // Programs currently have a listing route (/departments) but no public detail route.
  // Only real content records may be emitted under the canonical /content/:slug namespace.
  const [newsSnapshot, announcementsSnapshot, blogSnapshot, organizationSnapshot] = await joinReads(
    [
      getJson(`${baseUrl}/api/public/content?kind=${encodeURIComponent(CONTENT_KINDS[0])}`),
      loadAnnouncementSnapshot(baseUrl, getJson, options),
      getJson(`${baseUrl}/api/public/content?kind=${encodeURIComponent(CONTENT_KINDS[2])}`),
      getJson(`${baseUrl}/api/public/organization?view=index`)
    ],
    options.awaitAll
  );

  const content = [
    ...getSnapshotItems(newsSnapshot),
    ...announcementsSnapshot.items,
    ...announcementsSnapshot.pageItems,
    ...getSnapshotItems(blogSnapshot)
  ];

  return { content, organization: getSnapshotItems(organizationSnapshot) };
}
