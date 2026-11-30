// F3a offline candidate only. No deployed Worker or gateway imports this module.
// The Vercel adapter remains authoritative until separately reviewed activation.
import {
  buildSitemapUrls,
  createSitemapXml,
  createStaticSitemapXml,
  loadSitemapData
} from "../../server/publicSitemap/core.mjs";

const CANONICAL_ORIGIN = "https://www.rcat.ac.th";
const PUBLIC_API_ORIGIN = "https://rcat-public-api-preview.rcat-digital.workers.dev";
// Conservative candidate budgets; measure actual public snapshots before activation.
const MAX_ANNOUNCEMENT_PAGES = 12;
const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;

function createResponse(request, xml, mode) {
  // ASVS 3.2.1: context-specific XML, no upstream headers/cookies or HTML fallback.
  return new Response(request.method === "HEAD" ? null : xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-RCAT-Sitemap-Mode": mode,
      "Content-Security-Policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; sandbox",
      "Referrer-Policy": "no-referrer"
    }
  });
}

function rejected(status, allow = false) {
  return new Response(null, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      ...(allow ? { Allow: "GET, HEAD" } : {})
    }
  });
}

function createReadOptions(publicApi) {
  let totalBytes = 0;
  let announcementPageCount;
  return {
    maxAnnouncementPages: MAX_ANNOUNCEMENT_PAGES,
    awaitAll: true,
    async fetchImpl(url, init) {
      const parsed = new URL(url);
      // ASVS 1.2.2 / 2.2.1: only the shared public snapshot paths may reach the binding.
      if (
        parsed.origin !== PUBLIC_API_ORIGIN ||
        !["/api/public/content", "/api/public/organization"].includes(parsed.pathname)
      ) {
        throw new Error("Unexpected sitemap upstream path");
      }
      // A fresh GET is constructed, never forwarding caller credentials, host, query, or other headers.
      const response = await publicApi.fetch(
        new Request(parsed, {
          method: "GET",
          headers: { Accept: "application/json" },
          redirect: "manual",
          signal: init.signal
        })
      );
      if (!response.ok) await response.body?.cancel();
      return response;
    },
    async readJson(response, url) {
      // ASVS 2.2.1: bound real bytes rather than trusting Content-Length.
      if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get("Content-Type") || "") || !response.body) {
        await response.body?.cancel();
        throw new Error("Invalid sitemap snapshot type");
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let bytes = 0;
      let text = "";
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          totalBytes += value.byteLength;
          if (bytes > MAX_SNAPSHOT_BYTES || totalBytes > MAX_TOTAL_BYTES)
            throw new Error("Sitemap byte budget exceeded");
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
      } catch (error) {
        await reader.cancel().catch(() => undefined);
        throw error;
      } finally {
        reader.releaseLock();
      }
      const payload = JSON.parse(text);
      if (!Array.isArray(payload?.items)) throw new Error("Invalid sitemap snapshot items");
      const requested = new URL(url);
      if (requested.searchParams.get("kind") === "announcements") {
        const pagination = payload.pageItemsPagination;
        if (
          !Array.isArray(payload.pageItems) ||
          !Number.isSafeInteger(pagination?.totalPages) ||
          pagination.totalPages < 1 ||
          pagination.page !== Number(requested.searchParams.get("pagesPage"))
        ) {
          throw new Error("Invalid announcement page contract");
        }
        if (pagination.page === 1) announcementPageCount = pagination.totalPages;
        else if (pagination.totalPages !== announcementPageCount)
          throw new Error("Announcement pagination changed during read");
      }
      return payload;
    }
  };
}

export async function handleSitemapCandidate(request, env) {
  const url = new URL(request.url);
  // Never publish a public sitemap on a workers.dev/test hostname or accept a forwarded host.
  if (url.origin !== CANONICAL_ORIGIN || url.pathname !== "/sitemap.xml") return rejected(404);
  if (request.method !== "GET" && request.method !== "HEAD") return rejected(405, true);

  try {
    if (typeof env?.PUBLIC_API?.fetch !== "function") throw new Error("Public binding unavailable");
    // All state and outstanding promises are request-local (no cross-request I/O or cache).
    const data = await loadSitemapData(PUBLIC_API_ORIGIN, createReadOptions(env.PUBLIC_API));
    const xml = createSitemapXml(buildSitemapUrls({ siteUrl: CANONICAL_ORIGIN, ...data }));
    return createResponse(request, xml, "live");
  } catch {
    // Same explicit degraded XML contract as Vercel; never mislabel partial data as live.
    return createResponse(request, createStaticSitemapXml(CANONICAL_ORIGIN), "static-fallback");
  }
}
