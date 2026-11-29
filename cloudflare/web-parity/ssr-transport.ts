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
  "/api/public/visitor-stats"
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

export function createSsrPublicReadTransport(
  publicApi: PublicApiServiceBinding,
  requestSignal: AbortSignal
): PublicReadTransport {
  let totalBytes = 0;
  let reads = 0;
  return async (path, signal) => {
    // ASVS 1.2.2 / 2.2.1: accept only canonical relative API paths, not an arbitrary fetch target.
    if (!path.startsWith("/api/public/") || path.length > 4096 || path.includes("#") || path.includes("\\"))
      throw new Error("Invalid SSR read path");
    const url = new URL(path, PUBLIC_API_ORIGIN);
    if (
      url.origin !== PUBLIC_API_ORIGIN ||
      url.pathname !== path.split("?", 1)[0] ||
      (!STATIC_READ_PATHS.has(url.pathname) && !isDetailRead(url.pathname))
    )
      throw new Error("Unsupported SSR read path");
    if (++reads > MAX_READS) throw new Error("SSR read budget exceeded");
    const combinedSignal = AbortSignal.any([requestSignal, signal]);
    combinedSignal.throwIfAborted();
    const response = await publicApi.fetch(
      new Request(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        redirect: "manual",
        signal: combinedSignal
      })
    );
    if (response.status >= 300 && response.status < 400) {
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
          if (bytes > MAX_SNAPSHOT_BYTES || totalBytes > MAX_TOTAL_BYTES)
            throw new Error("SSR snapshot byte budget exceeded");
          controller.enqueue(chunk);
        }
      })
    );
    return new Response(body, { status: response.status, headers: { "Content-Type": contentType } });
  };
}
