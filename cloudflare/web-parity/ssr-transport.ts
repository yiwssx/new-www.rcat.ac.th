import { isIP } from "node:net";
import type { PublicReadTransport } from "../../src/features/public-read/request";

const PUBLIC_API_ORIGIN = "https://rcat-public-api-preview.rcat-digital.workers.dev";
// Narrow positive allowlist: only the existing SSR public data readers, never a write endpoint.
const STATIC_READ_PATHS = new Set([
  "/api/public/shell",
  "/api/public/home",
  "/api/public/content",
  "/api/public/search",
  "/api/public/programs",
  "/api/public/documents",
  "/api/public/events",
  "/api/public/organization",
  "/api/public/visitor-stats",
  "/api/public/eservice-status"
]);
const MAX_READS = 16;
const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;

export interface PublicApiServiceBinding {
  fetch(request: Request): Promise<Response>;
}

function isDetailRead(pathname: string) {
  const match = /^\/api\/public\/(?:content|organization)\/([^/]+)$/.exec(pathname);
  if (!match) return false;
  try {
    const slug = decodeURIComponent(match[1]);
    return slug.length <= 160 && /^[\p{L}\p{N}][\p{L}\p{N}\p{M}-]*$/u.test(slug);
  } catch {
    return false;
  }
}

export function isPublicReadPath(pathname: string) {
  return STATIC_READ_PATHS.has(pathname) || isDetailRead(pathname);
}

// Only the canonical published-content endpoint has a documented 308 alias contract.
// ASVS 1.2.2 / 2.2.1: allow one exact relative content-detail target, never general redirect following.
function contentAliasTarget(source: URL, response: Response) {
  if (response.status !== 308 || response.redirected || source.search) return null;
  const sourceMatch = /^\/api\/public\/content\/([^/]+)$/.exec(source.pathname);
  const location = response.headers.get("Location");
  if (!sourceMatch || !location || location.length > 4096) return null;
  const targetMatch = /^\/api\/public\/content\/([^/?#]+)$/.exec(location);
  if (!targetMatch || !isDetailRead(location)) return null;

  const targetSlug = decodeURIComponent(targetMatch[1]);
  if (
    /[^\p{L}\p{N}\p{M}-]/u.test(targetSlug) ||
    targetMatch[1] !== encodeURIComponent(targetSlug) ||
    targetSlug === decodeURIComponent(sourceMatch[1])
  ) {
    return null;
  }

  return new URL(location, PUBLIC_API_ORIGIN);
}

export function createSsrPublicReadTransport(
  publicApi: PublicApiServiceBinding,
  requestSignal: AbortSignal,
  observeLimit?: (value: string) => void
): PublicReadTransport {
  let totalBytes = 0;
  let reads = 0;
  return async (path, signal) => {
    // ASVS 1.2.2 / 2.2.1: accept only canonical relative API paths, not an arbitrary fetch target.
    if (!path.startsWith("/api/public/") || path.length > 4096 || path.includes("#") || path.includes("\\"))
      throw new Error("Invalid SSR read path");
    const url = new URL(path, PUBLIC_API_ORIGIN);
    if (url.origin !== PUBLIC_API_ORIGIN || url.pathname !== path.split("?", 1)[0] || !isPublicReadPath(url.pathname))
      throw new Error("Unsupported SSR read path");
    const combinedSignal = AbortSignal.any([requestSignal, signal]);
    const read = (target: URL) => {
      if (++reads > MAX_READS) {
        observeLimit?.("ssr-read-count");
        throw new Error("SSR read budget exceeded");
      }
      combinedSignal.throwIfAborted();
      return publicApi.fetch(
        new Request(target, {
          method: "GET",
          headers: { Accept: "application/json" },
          redirect: "manual",
          signal: combinedSignal
        })
      );
    };
    let response = await read(url);
    const alias = contentAliasTarget(url, response);
    if (alias) {
      await response.body?.cancel();
      // The second read consumes the same request-local budget and deadline.
      response = await read(alias);
    }
    if (response.redirected || (response.status >= 300 && response.status < 400)) {
      await response.body?.cancel();
      throw new Error("Unexpected public API redirect");
    }
    const contentType = response.headers.get("content-type") || "";
    if (!/^application\/json(?:\s*;|$)/i.test(contentType) || !response.body) {
      await response.body?.cancel();
      if (!response.ok) return new Response(null, { status: response.status });
      throw new Error("Invalid SSR snapshot response type");
    }
    let bytes = 0;
    // ASVS 2.2.1: cap actual streamed bytes before the shared JSON decoder.
    const body = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          bytes += chunk.byteLength;
          totalBytes += chunk.byteLength;
          if (bytes > MAX_SNAPSHOT_BYTES || totalBytes > MAX_TOTAL_BYTES) {
            observeLimit?.(bytes > MAX_SNAPSHOT_BYTES ? "ssr-snapshot-bytes" : "ssr-total-bytes");
            throw new Error("SSR snapshot byte budget exceeded");
          }
          controller.enqueue(chunk);
        }
      })
    );
    return new Response(body, { status: response.status, headers: { "Content-Type": contentType } });
  };
}

// Browser-facing candidate: the canonical Worker still owns all validation, rate
// limiting, analytics and persistence. No direct D1 access or alternate runtime.
const SITE_ORIGIN = "https://www.rcat.ac.th";
const ANALYTICS_PATHS = new Set([
  "/api/public/site-view",
  "/api/public/presence",
  "/api/public/content-view",
  "/api/public/runtime-incident"
]);
const MAX_ANALYTICS_BYTES = 16 * 1024;

export function isPublicAnalyticsPath(pathname: string) {
  return ANALYTICS_PATHS.has(pathname);
}

function publicApiError(status: number, error: string, headers?: Record<string, string>) {
  return Response.json(
    { error },
    {
      status,
      headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers }
    }
  );
}

async function boundedAnalyticsBody(request: Request) {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_ANALYTICS_BYTES)) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_ANALYTICS_BYTES);
  let used = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return bytes.slice(0, used);
      if (used + value.byteLength > bytes.length) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, used);
      used += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
}

export async function handlePublicApiCandidate(
  request: Request,
  env: { PUBLIC_API?: PublicApiServiceBinding },
  trustedClientIp?: string,
  observeLimit?: (value: string) => void
): Promise<Response> {
  const url = new URL(request.url);
  const write = isPublicAnalyticsPath(url.pathname);
  const read = isPublicReadPath(url.pathname);
  if (
    url.origin !== SITE_ORIGIN ||
    url.username ||
    url.password ||
    (!write && !read) ||
    url.pathname.length + url.search.length > 4096 ||
    [...url.searchParams.keys()].some((key) => key.startsWith("_rcat") || key === "_vercel_share") ||
    (write && url.search)
  )
    return publicApiError(404, "Public API route unavailable");
  const origin = request.headers.get("Origin");
  if (origin !== null && origin !== SITE_ORIGIN) return publicApiError(403, "origin is not allowed");
  const allow = write ? "POST, OPTIONS" : "GET, HEAD, OPTIONS";
  if (request.method === "OPTIONS")
    return new Response(null, { status: 204, headers: { Allow: allow, "Cache-Control": "no-store" } });
  if (write ? request.method !== "POST" : !["GET", "HEAD"].includes(request.method))
    return publicApiError(405, "method not allowed", { Allow: allow });
  if (!env.PUBLIC_API || typeof env.PUBLIC_API.fetch !== "function")
    return publicApiError(503, "Public API binding unavailable");

  const headers = new Headers({ Accept: "application/json" });
  let body: Uint8Array<ArrayBuffer> | undefined;
  if (write) {
    // ASVS 4.1.3: the caller must supply trusted provider context, never a
    // browser header. Missing IP cannot silently disable canonical rate limiting.
    if (!trustedClientIp || !isIP(trustedClientIp)) return publicApiError(503, "Analytics client identity unavailable");
    const contentType = request.headers.get("content-type") || "";
    if (!/^application\/json(?:\s*;|$)/i.test(contentType)) return publicApiError(415, "JSON required");
    const data = await boundedAnalyticsBody(request).catch(() => null);
    if (!data) return publicApiError(413, "Analytics request body exceeds budget or is unavailable");
    body = data;
    headers.set("Content-Type", contentType);
    headers.set("CF-Connecting-IP", trustedClientIp);
    if (origin !== null) headers.set("Origin", origin);
  }

  try {
    request.signal.throwIfAborted();
    // Writes still dispatch exactly once; only verified content-alias reads may dispatch once more.
    // HEAD maps to the canonical GET-only read routes.
    let response = await env.PUBLIC_API.fetch(
      new Request(PUBLIC_API_ORIGIN + url.pathname + url.search, {
        method: write ? "POST" : "GET",
        headers,
        body,
        redirect: "manual",
        signal: request.signal
      })
    );
    const alias = write ? null : contentAliasTarget(url, response);
    if (alias) {
      await response.body?.cancel();
      request.signal.throwIfAborted();
      response = await env.PUBLIC_API.fetch(
        new Request(alias, {
          method: "GET",
          headers: { Accept: "application/json" },
          redirect: "manual",
          signal: request.signal
        })
      );
    }
    const contentType = response.headers.get("content-type") || "";
    if (
      response.redirected ||
      (response.status >= 300 && response.status < 400) ||
      !/^application\/json(?:\s*;|$)/i.test(contentType) ||
      !response.body
    ) {
      await response.body?.cancel().catch(() => undefined);
      return publicApiError(502, "Public API outcome unavailable; do not automatically retry");
    }
    const safeHeaders = new Headers({
      "Content-Type": contentType,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow"
    });
    for (const name of ["X-RCAT-Request-ID", "Retry-After"]) {
      const value = response.headers.get(name);
      if (value !== null) safeHeaders.set(name, value);
    }
    if (request.method === "HEAD") {
      await response.body.cancel();
      return new Response(null, { status: response.status, headers: safeHeaders });
    }
    let bytes = 0;
    const bounded = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          bytes += chunk.byteLength;
          if (bytes > MAX_TOTAL_BYTES) {
            observeLimit?.("public-api-response-bytes");
            throw new Error("Public API response budget exceeded");
          }
          controller.enqueue(chunk);
        }
      })
    );
    return new Response(bounded, { status: response.status, headers: safeHeaders });
  } catch {
    return publicApiError(502, "Public API outcome unavailable; do not automatically retry");
  }
}
