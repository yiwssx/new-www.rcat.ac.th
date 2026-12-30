// F3b offline source candidate. No live Worker, route or gateway imports this module.
import { isPublicSsrPath, renderPublicSsrDocument } from "../../src/publicSsr";
import { isReservedPublicRootSlug, PUBLIC_ROUTE_REGISTRY } from "../../src/public/routing/publicRouteRegistry";
import { createSsrPublicReadTransport, type PublicApiServiceBinding } from "./ssr-transport";

const MAXIMUM_HTML_BYTES = 2 * 1024 * 1024; // provisional, enforced before and after Emotion extraction
const CANONICAL_ORIGIN = "https://www.rcat.ac.th";
const LEGACY_ENTRY_PATHS = new Set(["/home", "/index", "/index.html"]);
const STATIC_NAMESPACE = new Set(["assets", "fonts", "_rcat"]);
const INTERNAL_MARKERS = ["_rcatPath", "_rcatFacebookOembed", "_vercel_share"];

function safeError(status: 404 | 405 | 503) {
  return new Response(null, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
      ...(status === 405 ? { Allow: "GET, HEAD" } : {}),
      ...(status === 503 ? { "Retry-After": "300" } : {})
    }
  });
}

function supportsDirectPath(pathname: string) {
  if (PUBLIC_ROUTE_REGISTRY.some((route) => route.path === pathname)) return true;
  // Explicit detail namespaces continue through the existing shared renderer's HTTP semantics.
  if (/^\/(?:content|organization)\/[^/]+$/.test(pathname)) {
    try {
      const slug = decodeURIComponent(pathname.split("/")[2]);
      return slug.length <= 160 && /^[\p{L}\p{N}][\p{L}\p{N}\p{M}-]*$/u.test(slug);
    } catch {
      return false;
    }
  }
  if (!isPublicSsrPath(pathname)) return false;
  try {
    const slug = decodeURIComponent(pathname.slice(1));
    return !isReservedPublicRootSlug(slug) && !STATIC_NAMESPACE.has(slug.toLowerCase()) && !/[\\/]/.test(slug);
  } catch {
    return false;
  }
}

function finalizeCandidate(request: Request, response: Response) {
  const headers = new Headers(response.headers);
  headers.delete("Set-Cookie");
  // Do not store nonce-bearing documents or let a provider-specific directive override no-store.
  for (const name of [
    "Vercel-CDN-Cache-Control",
    "CDN-Cache-Control",
    "Cloudflare-CDN-Cache-Control",
    "Surrogate-Control"
  ])
    headers.delete(name);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-RCAT-SSR-Mode", "candidate");
  if (response.status >= 400) headers.set("X-Robots-Tag", "noindex, nofollow");
  if (response.status >= 300 && response.status < 400) {
    const location = headers.get("location");
    if (!location) throw new Error("Missing SSR redirect target");
    const target = new URL(location, CANONICAL_ORIGIN);
    if (target.origin !== CANONICAL_ORIGIN || target.username || target.password)
      throw new Error("Unsafe SSR redirect target");
  }
  const html = /text\/html/i.test(headers.get("content-type") || "");
  if ((response.status === 200 && !html) || (html && !headers.get("content-security-policy")?.includes("'nonce-")))
    throw new Error("SSR HTML/CSP witness missing");
  return new Response(request.method === "HEAD" ? null : response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export async function handlePublicSsrCandidate(
  request: Request,
  env: { PUBLIC_API?: PublicApiServiceBinding },
  observeLimit?: (value: string) => void
) {
  const url = new URL(request.url);
  // ASVS 2.2.1 / 4.2: direct canonical URL only; never interpret Vercel rewrite or proxy markers.
  if (url.origin !== CANONICAL_ORIGIN || INTERNAL_MARKERS.some((name) => url.searchParams.has(name)))
    return safeError(404);
  if (request.method !== "GET" && request.method !== "HEAD") return safeError(405);
  if (LEGACY_ENTRY_PATHS.has(url.pathname))
    return new Response(null, { status: 308, headers: { Location: `/${url.search}`, "Cache-Control": "no-store" } });
  if (!supportsDirectPath(url.pathname)) return safeError(404);
  if (typeof env.PUBLIC_API?.fetch !== "function") return safeError(503);
  try {
    // No caller auth/cookie/forwarding headers enter the renderer or public service binding.
    const publicRequest = new Request(url, {
      method: request.method,
      headers: { Accept: "text/html" },
      signal: request.signal
    });
    const transport = createSsrPublicReadTransport(env.PUBLIC_API, request.signal, observeLimit);
    const rendered = await renderPublicSsrDocument(publicRequest, {
      publicReadTransport: transport,
      maximumHtmlBytes: MAXIMUM_HTML_BYTES
    });
    return finalizeCandidate(publicRequest, rendered);
  } catch (error) {
    if (
      error instanceof RangeError &&
      ["SSR HTML byte budget exceeded", "Final SSR HTML byte budget exceeded"].includes(error.message)
    )
      observeLimit?.("ssr-html-bytes");
    return safeError(503);
  }
}
