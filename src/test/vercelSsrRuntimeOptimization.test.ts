// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handlePublicSsrCandidate } from "../../cloudflare/web-parity/ssr-candidate";
import {
  PUBLIC_NOT_FOUND_CDN_CACHE_CONTROL,
  PUBLIC_REDIRECT_CDN_CACHE_CONTROL,
  handleVercelPublicSsrRequest
} from "../vercelSsr";

const generatedAt = "2026-09-13T05:00:00.000Z";
const publicOrigin = "https://www.rcat.ac.th";

function legacyVercelRequest(pathname: string, method = "GET") {
  const search = new URLSearchParams({ _rcatPath: pathname });
  return new Request(`${publicOrigin}/api/ssr?${search}`, { method });
}

function detailFixture(slug: string) {
  return Response.json({
    item: { id: "content-1", slug, title: "Published", status: "published" },
    media: [],
    relatedItems: [],
    generatedAt
  });
}

describe("Vercel Public SSR runtime optimization", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_CLOUDFLARE_PUBLIC_API_URL", "https://public-api.example.edu");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("rejects obvious single-segment probes without touching the public API or React SSR", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleVercelPublicSsrRequest(new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/null"));

    expect(response.status).toBe(404);
    expect(response.headers.get("Vercel-CDN-Cache-Control")).toBe(PUBLIC_NOT_FOUND_CDN_CACHE_CONTROL);
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("resolves a valid legacy permalink with one detail lookup and no shell render", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      expect(url.pathname).toBe("/api/public/content/published-news");
      return Response.json({
        item: { id: "content-1", slug: "published-news", title: "Published", status: "published" },
        media: [],
        relatedItems: [],
        generatedAt
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleVercelPublicSsrRequest(
      new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/published-news")
    );

    expect(response.status).toBe(301);
    expect(response.headers.get("Location")).toBe("/content/published-news");
    expect(response.headers.get("Vercel-CDN-Cache-Control")).toBe(PUBLIC_REDIRECT_CDN_CACHE_CONTROL);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("short-circuits unknown legacy permalinks to a short-lived CDN 404", async () => {
    const fetchMock = vi.fn(async () => Response.json({ error: "Not found" }, { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleVercelPublicSsrRequest(
      new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/missing-public-slug")
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("Vercel-CDN-Cache-Control")).toBe(PUBLIC_NOT_FOUND_CDN_CACHE_CONTROL);
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(["ก".repeat(17), "ก".repeat(18), "ก".repeat(32), "ก".repeat(160), "ข่าว-rcat-๒๕๗๐-é", "12345"])(
    "accepts the decoded permalink %s in both runtimes with one public content read",
    async (slug) => {
      const segment = encodeURIComponent(slug);
      const path = `/${segment}`;
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        expect(url.pathname).toBe(`/api/public/content/${segment}`);
        return detailFixture(slug);
      });
      vi.stubGlobal("fetch", fetchMock);

      const vercel = await handleVercelPublicSsrRequest(legacyVercelRequest(path));
      expect(vercel.status).toBe(301);
      expect(vercel.headers.get("Location")).toBe(`/content/${segment}`);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const binding = vi.fn(async (request: Request) => {
        expect(new URL(request.url).pathname).toBe(`/api/public/content/${segment}`);
        expect(request.method).toBe("GET");
        return detailFixture(slug);
      });
      const candidate = await handlePublicSsrCandidate(new Request(publicOrigin + path), {
        PUBLIC_API: { fetch: binding }
      });
      expect(candidate.status).toBe(301);
      expect(candidate.headers.get("Location")).toBe(`/content/${segment}`);
      expect(candidate.headers.get("Cache-Control")).toBe("no-store");
      expect(binding).toHaveBeenCalledTimes(1);
    }
  );

  it.each([
    "/" + encodeURIComponent("ก".repeat(161)),
    "/" + "a".repeat(161),
    "/%E0%A1",
    "/%ZZ",
    "/a%2Fb",
    "/a%5Cb",
    "/a%252Fb",
    "/a%00b",
    "/%2Eenv",
    "/probe.php",
    "/%69p",
    "/%6Eull",
    "/%75ndefined",
    "/%61dmin",
    "/%6Eews",
    "/UPPER",
    "/two--dashes",
    "/" + encodeURIComponent("e\u0301"),
    "/" + encodeURIComponent("\u0301ก")
  ])("refuses invalid legacy input without a public read: %s", async (path) => {
    const fetchMock = vi.fn();
    const binding = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const vercel = await handleVercelPublicSsrRequest(legacyVercelRequest(path));
    const candidate = await handlePublicSsrCandidate(new Request(publicOrigin + path), {
      PUBLIC_API: { fetch: binding }
    });
    for (const response of [vercel, candidate]) {
      expect(response.status).toBe(404);
      expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(binding).not.toHaveBeenCalled();
  });

  it("does not redirect unknown or unpublished Thai content and preserves HEAD semantics", async () => {
    const slug = "ก".repeat(32);
    const path = `/${encodeURIComponent(slug)}`;
    const fetchMock = vi.fn(async () => Response.json({ error: "Not found" }, { status: 404 }));
    const binding = vi.fn(async () => Response.json({ error: "Not found" }, { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    const vercel = await handleVercelPublicSsrRequest(legacyVercelRequest(path, "HEAD"));
    const candidate = await handlePublicSsrCandidate(new Request(publicOrigin + path, { method: "HEAD" }), {
      PUBLIC_API: { fetch: binding }
    });
    for (const response of [vercel, candidate]) {
      expect(response.status).toBe(404);
      expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
      expect(response.headers.get("Location")).toBeNull();
      expect(await response.text()).toBe("");
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(binding).toHaveBeenCalledTimes(1);
  });

  it("redirects legacy aliases directly to the current canonical content slug", async () => {
    const oldSlug = "old-news";
    const newSlug = "ข่าว-ใหม่";
    const target = `/content/${encodeURIComponent(newSlug)}`;
    const fetchMock = vi.fn(async () => detailFixture(newSlug));
    vi.stubGlobal("fetch", fetchMock);
    const vercel = await handleVercelPublicSsrRequest(legacyVercelRequest(`/${oldSlug}`));
    expect(vercel.status).toBe(301);
    expect(vercel.headers.get("Location")).toBe(target);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const binding = vi.fn(async (request: Request) =>
      new URL(request.url).pathname.endsWith(`/${oldSlug}`)
        ? new Response(null, {
            status: 308,
            headers: { Location: `/api/public/content/${encodeURIComponent(newSlug)}` }
          })
        : detailFixture(newSlug)
    );
    const candidate = await handlePublicSsrCandidate(new Request(publicOrigin + "/" + oldSlug), {
      PUBLIC_API: { fetch: binding }
    });
    expect(candidate.status).toBe(301);
    expect(candidate.headers.get("Location")).toBe(target);
    expect(candidate.headers.get("Cache-Control")).toBe("no-store");
    expect(binding).toHaveBeenCalledTimes(2);
  });
});
