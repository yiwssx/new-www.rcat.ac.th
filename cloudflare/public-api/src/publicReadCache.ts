import { ESERVICE_STATUS_PATH } from "../../../shared/eserviceReachability";
import { getPublishedContentCacheIdentityBySlug, type PublishedContentCacheIdentity } from "./db/contentRepository";
import { getContentRedirectTarget } from "./db/contentRedirectRepository";
import { ACHIEVEMENT_PAGE_SIZE, parseAchievementArchivePage } from "./db/achievementArchive";
import type { Env } from "./env";

const DEFAULT_PUBLIC_READ_TTL_SECONDS = 300;
const HOME_PUBLIC_READ_TTL_SECONDS = 15 * 60;
const VISITOR_STATS_TTL_SECONDS = 5 * 60;
const SEARCH_TTL_SECONDS = 120;
const CONTENT_NOT_FOUND_TTL_SECONDS = 60;
// Only exact paths whose handlers ignore the query.
const QUERY_INDEPENDENT_PUBLIC_PATHS = new Set([
  "/api/public/home",
  "/api/public/shell",
  "/api/public/programs",
  "/api/public/documents",
  "/api/public/events",
  "/api/public/visitor-stats",
  ESERVICE_STATUS_PATH
]);
const SEARCH_PARAMS = ["q", "page", "pageSize"];
const ACHIEVEMENT_PARAMS = [...SEARCH_PARAMS, "archive"];
const CONTENT_LIST_PARAMS = ["kind", "page", "pageSize", "tag", "category"];
const ANNOUNCEMENT_LIST_PARAMS = [...CONTENT_LIST_PARAMS, "pagesPage", "pagesPageSize"];
// Internal-only envelope metadata; never forward it to the caller or trust a request header.
const CONTENT_CACHE_IDENTITY_HEADER = "X-RCAT-Internal-Content-Cache-Identity";

function getContentDetailSlug(request: Request) {
  const match = /^\/api\/public\/content\/([^/]+)$/.exec(new URL(request.url).pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

function encodeContentCacheIdentity(row: PublishedContentCacheIdentity) {
  if (!row.id || !row.slug || !Number.isSafeInteger(row.revision) || typeof row.updated_at !== "string") return null;
  return encodeURIComponent(JSON.stringify([row.id, row.slug, row.revision, row.updated_at]));
}

export function stampContentCacheIdentity(response: Response, row: PublishedContentCacheIdentity) {
  const identity = encodeContentCacheIdentity(row);
  if (identity) response.headers.set(CONTENT_CACHE_IDENTITY_HEADER, identity);
  return response;
}

export type PublicReadCacheStatus = "HIT" | "MISS" | "BYPASS";

function getPublicReadCacheTtlSeconds(request: Request) {
  if (request.method !== "GET") {
    return 0;
  }

  const { pathname } = new URL(request.url);

  if (pathname === "/api/public/home" || pathname === "/api/public/shell" || pathname === "/api/public/programs") {
    return HOME_PUBLIC_READ_TTL_SECONDS;
  }

  if (pathname === ESERVICE_STATUS_PATH) return 60;

  if (pathname === "/api/public/visitor-stats") {
    return VISITOR_STATS_TTL_SECONDS;
  }

  if (pathname === "/api/public/search") {
    return SEARCH_TTL_SECONDS;
  }

  if (
    pathname === "/api/public/documents" ||
    pathname === "/api/public/events" ||
    pathname === "/api/public/content" ||
    getContentDetailSlug(request) !== null
  ) {
    return DEFAULT_PUBLIC_READ_TTL_SECONDS;
  }

  return 0;
}

function getStoredResponseTtlSeconds(request: Request, response: Response) {
  if (new URL(request.url).pathname === ESERVICE_STATUS_PATH && response.headers.get("Cache-Control") === "no-store")
    return 0;
  if (response.status === 200) {
    return getPublicReadCacheTtlSeconds(request);
  }

  if (response.status === 404 && getContentDetailSlug(request) !== null) {
    return CONTENT_NOT_FOUND_TTL_SECONDS;
  }

  return 0;
}

function getDefaultCache() {
  return typeof caches === "undefined" ? null : caches.default;
}

function canonicalQuery(params: URLSearchParams, names: readonly string[]) {
  // ASVS 2.2.1, 15.3.7: allowlist in fixed order and use the first value, as both handlers do.
  // Keep case, empty values and pagination inputs intact. Only an absent field is omitted.
  const query = new URLSearchParams();
  for (const name of names) {
    const value = params.get(name);
    if (value !== null) query.set(name, value);
  }
  return query.toString();
}

export function createPublicReadCacheKey(request: Request) {
  const url = new URL(request.url);
  if (url.pathname === "/api/public/search") {
    const achievementPage = parseAchievementArchivePage(url.searchParams);
    url.search =
      achievementPage === null
        ? canonicalQuery(
            url.searchParams,
            url.searchParams.get("archive") === "achievements" ? ACHIEVEMENT_PARAMS : SEARCH_PARAMS
          )
        : new URLSearchParams({
            page: String(achievementPage),
            pageSize: String(ACHIEVEMENT_PAGE_SIZE),
            archive: "achievements"
          }).toString();
  } else if (url.pathname === "/api/public/content") {
    // Match publicContentList's mode selection without rewriting the supplied kind.
    const announcements = url.searchParams.get("kind")?.trim().toLowerCase() === "announcements";
    url.search = canonicalQuery(url.searchParams, announcements ? ANNOUNCEMENT_LIST_PARAMS : CONTENT_LIST_PARAMS);
  } else if (QUERY_INDEPENDENT_PUBLIC_PATHS.has(url.pathname) || getContentDetailSlug(request) !== null) {
    url.search = "";
  }
  return new Request(url, {
    method: "GET",
    headers: {
      Accept: "application/json"
    }
  });
}

export function isPublicReadCacheEligible(request: Request, env: Env) {
  // Client Cache-Control/Pragma headers are deliberately ignored here. These are
  // anonymous public reads, so allowing callers to force cache misses would let a
  // crawler or bot bypass the shared edge cache and amplify D1 reads on demand.
  return env.ENVIRONMENT === "production" && getPublicReadCacheTtlSeconds(request) > 0;
}

export async function readPublicReadCache(request: Request, env: Env): Promise<Response | null> {
  if (!isPublicReadCacheEligible(request, env)) {
    return null;
  }

  const cache = getDefaultCache();
  if (!cache) {
    return null;
  }

  const cached = await cache.match(createPublicReadCacheKey(request));
  if (!cached) return null;
  const slug = getContentDetailSlug(request);
  if (slug === null) return cached;

  // Cache API deletion only affects the local data center. Before reusing any
  // detail entry, consult canonical D1 (no replica session). A positive hit costs one
  // indexed identity query, not the expensive detail/media/related queries.
  // Older deployments' unversioned entries must not be served.
  const cachedIdentity = cached.headers.get(CONTENT_CACHE_IDENTITY_HEADER);
  if (cached.status === 200 && !cachedIdentity) return null;
  if (cached.status !== 200 && cached.status !== 404) return null;

  const current = await getPublishedContentCacheIdentityBySlug(env, slug);
  if (cached.status === 200) {
    return current && encodeContentCacheIdentity(current) === cachedIdentity ? cached : null;
  }
  // A cached 404 may become a published item or a valid redirect. Never let
  // negative caching delay either transition, including scheduled publication.
  return !current && !(await getContentRedirectTarget(env, slug)) ? cached : null;
}

export function storePublicReadCache(request: Request, env: Env, response: Response, context?: ExecutionContext) {
  const ttlSeconds = getStoredResponseTtlSeconds(request, response);

  if (!isPublicReadCacheEligible(request, env) || ttlSeconds <= 0) {
    return;
  }

  if (
    getContentDetailSlug(request) !== null &&
    response.status === 200 &&
    !response.headers.has(CONTENT_CACHE_IDENTITY_HEADER)
  ) {
    return;
  }

  const cache = getDefaultCache();
  if (!cache) {
    return;
  }

  const cachedResponse = new Response(response.clone().body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers
  });
  cachedResponse.headers.set("Cache-Control", `public, s-maxage=${ttlSeconds}`);

  const write = cache.put(createPublicReadCacheKey(request), cachedResponse).catch((error) => {
    console.warn("public read cache write failed", error);
  });

  if (context) {
    context.waitUntil(write);
  }
}

export function withPublicReadCacheStatus(response: Response, status: PublicReadCacheStatus, request: Request) {
  const headers = new Headers(response.headers);
  headers.set("X-RCAT-Public-Cache", status);
  headers.delete(CONTENT_CACHE_IDENTITY_HEADER);
  // Cached detail copies have an internal TTL; external caches must run
  // the publication check again rather than serving that copy independently.
  if (getContentDetailSlug(request) !== null && (response.status === 200 || response.status === 404)) {
    headers.set("Cache-Control", "no-store");
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}
