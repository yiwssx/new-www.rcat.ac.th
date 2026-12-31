import { isValidOrganizationPublicSlug } from "../shared/organizationContracts";
import { isPublicSsrPath, renderPublicSsrDocument } from "./publicSsr";

export { isPublicSsrPath } from "./publicSsr";

export const SSR_REWRITE_PATH_PARAM = "_rcatPath";
export const PUBLIC_SSR_BROWSER_CACHE_CONTROL = "public, max-age=0, must-revalidate";
export const PUBLIC_HOME_SSR_CDN_CACHE_CONTROL = "public, max-age=60";
export const PUBLIC_SSR_CDN_CACHE_CONTROL = "public, max-age=600, stale-while-revalidate=3600";
export const PUBLIC_REDIRECT_CDN_CACHE_CONTROL = "public, max-age=86400, stale-while-revalidate=604800";
export const PUBLIC_NOT_FOUND_CDN_CACHE_CONTROL = "public, max-age=60, stale-while-revalidate=300";

function normalizeRewritePath(value: string | null) {
  const normalized = String(value || "").trim();
  if (!normalized.startsWith("/") || normalized.includes("?") || normalized.includes("#")) {
    return "";
  }

  return normalized.replace(/\/{2,}/g, "/");
}

export function reconstructPublicSsrRequest(request: Request) {
  const rewrittenUrl = new URL(request.url);
  const pathname = normalizeRewritePath(rewrittenUrl.searchParams.get(SSR_REWRITE_PATH_PARAM));

  if (!pathname || !isPublicSsrPath(pathname)) {
    return null;
  }

  const originalUrl = new URL(pathname, rewrittenUrl.origin);
  rewrittenUrl.searchParams.forEach((value, key) => {
    if (key !== SSR_REWRITE_PATH_PARAM) {
      originalUrl.searchParams.append(key, value);
    }
  });

  return new Request(originalUrl, {
    method: request.method,
    headers: request.headers,
    signal: request.signal
  });
}

function withResponseHeaders(response: Response, headers: Headers, body: BodyInit | null = response.body) {
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export function applyVercelPublicSsrCachePolicy(request: Request, response: Response) {
  const url = new URL(request.url);
  const headers = new Headers(response.headers);
  const isDynamicDetail = /^\/(?:content|organization)\/[^/]+$/.test(url.pathname);
  const contentType = headers.get("Content-Type") || "";
  const isHtmlDocument = /^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(contentType);
  const hasNoncePolicy = /'nonce-/i.test(headers.get("Content-Security-Policy") || "");

  // CSP nonces are per-response: never share a rendered document or nonce through a CDN.
  // HEAD has the same policy before its body is removed. Cacheable non-document redirects
  // and independent static assets / public JSON retain their existing ownership.
  if (isHtmlDocument || hasNoncePolicy) {
    headers.set("Cache-Control", "no-store");
    for (const name of [
      "Vercel-CDN-Cache-Control",
      "CDN-Cache-Control",
      "Cloudflare-CDN-Cache-Control",
      "Surrogate-Control"
    ]) {
      headers.delete(name);
    }
    if (response.status === 404) headers.set("X-Robots-Tag", "noindex, nofollow");
  } else if (isDynamicDetail && (response.status === 200 || response.status === 404)) {
    headers.set("Cache-Control", "no-store");
    headers.delete("Vercel-CDN-Cache-Control");
    if (response.status === 404) headers.set("X-Robots-Tag", "noindex, nofollow");
  } else if (response.status === 200 && url.pathname === "/") {
    headers.set("Cache-Control", PUBLIC_SSR_BROWSER_CACHE_CONTROL);
    headers.set("Vercel-CDN-Cache-Control", PUBLIC_HOME_SSR_CDN_CACHE_CONTROL);
  } else if (response.status === 200 && url.pathname !== "/search") {
    headers.set("Cache-Control", PUBLIC_SSR_BROWSER_CACHE_CONTROL);
    headers.set("Vercel-CDN-Cache-Control", PUBLIC_SSR_CDN_CACHE_CONTROL);
  } else if (response.status >= 300 && response.status < 400) {
    headers.set("Cache-Control", PUBLIC_SSR_BROWSER_CACHE_CONTROL);
    headers.set("Vercel-CDN-Cache-Control", PUBLIC_REDIRECT_CDN_CACHE_CONTROL);
  } else if (response.status === 404) {
    headers.set("Cache-Control", PUBLIC_SSR_BROWSER_CACHE_CONTROL);
    headers.set("Vercel-CDN-Cache-Control", PUBLIC_NOT_FOUND_CDN_CACHE_CONTROL);
    headers.set("X-Robots-Tag", "noindex, nofollow");
  } else {
    headers.set("Cache-Control", "no-store");
    headers.delete("Vercel-CDN-Cache-Control");
  }

  return withResponseHeaders(response, headers);
}

function createUnavailableResponse() {
  return new Response("Service Unavailable", {
    status: 503,
    statusText: "Service Unavailable",
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "Retry-After": "300",
      "X-Robots-Tag": "noindex, nofollow"
    }
  });
}

function createMethodNotAllowedResponse() {
  return new Response("Method Not Allowed", {
    status: 405,
    headers: {
      Allow: "GET, HEAD",
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "X-Robots-Tag": "noindex, nofollow"
    }
  });
}

function createInvalidRewriteResponse(method: string) {
  return new Response(method === "HEAD" ? null : "Not Found", {
    status: 404,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "X-Robots-Tag": "noindex, nofollow"
    }
  });
}

export async function renderVercelPublicSsrRequest(request: Request) {
  const publicRequest = reconstructPublicSsrRequest(request);
  if (!publicRequest) {
    return createInvalidRewriteResponse(request.method);
  }

  // ASVS 2.2.1: use the same organization slug contract as the Public API.
  // Impossible organization details cannot produce a published document.
  const organizationMatch = /^\/organization\/([^/]+)$/.exec(new URL(publicRequest.url).pathname);
  if (organizationMatch) {
    let slug: string;
    try {
      slug = decodeURIComponent(organizationMatch[1]);
    } catch {
      return createInvalidRewriteResponse(request.method);
    }
    if (!isValidOrganizationPublicSlug(slug)) {
      return createInvalidRewriteResponse(request.method);
    }
  }

  const rendered = await renderPublicSsrDocument(publicRequest);
  const cached = applyVercelPublicSsrCachePolicy(publicRequest, rendered);

  if (request.method === "HEAD") {
    return withResponseHeaders(cached, new Headers(cached.headers), null);
  }

  return cached;
}

export async function handleVercelPublicSsrRequest(request: Request) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return createMethodNotAllowedResponse();
  }

  try {
    return await renderVercelPublicSsrRequest(request);
  } catch (error) {
    console.error("Public SSR render failed", {
      message: error instanceof Error ? error.message : String(error)
    });
    return createUnavailableResponse();
  }
}
