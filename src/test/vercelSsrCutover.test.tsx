// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handlePublicSsrCandidate } from "../../cloudflare/web-parity/ssr-candidate";
import {
  PUBLIC_HOME_SSR_CDN_CACHE_CONTROL,
  PUBLIC_REDIRECT_CDN_CACHE_CONTROL,
  PUBLIC_SSR_BROWSER_CACHE_CONTROL,
  PUBLIC_SSR_CDN_CACHE_CONTROL,
  applyVercelPublicSsrCachePolicy,
  handleVercelPublicSsrRequest,
  reconstructPublicSsrRequest,
  renderVercelPublicSsrRequest
} from "../vercelSsr";

const generatedAt = "2026-08-04T06:00:00.000Z";
const representativeSsrDocumentBudgetBytes = 192 * 1024;
const siteSettings = {
  siteName: "วิทยาลัยเกษตรและเทคโนโลยีร้อยเอ็ด",
  eyebrow: "RCAT",
  intro: "สถานศึกษาอาชีวศึกษาเกษตรเพื่อผู้เรียนและชุมชน",
  campus: "ร้อยเอ็ด",
  phone: "043-000-000",
  fax: "",
  email: "contact@rcat.ac.th",
  address: "จังหวัดร้อยเอ็ด ประเทศไทย",
  admissionUrl: "",
  facebookUrl: "",
  youtubeUrl: "",
  tiktokUrl: "",
  heroTitle: "RCAT",
  heroDescription: "เว็บไซต์สถานศึกษา",
  heroChip: "RCAT",
  heroImageUrl: "",
  directorName: "",
  directorTitle: "",
  directorDescription: "",
  directorImageUrl: "",
  mapUrl: "",
  mapEmbedUrl: "",
  footerTitle: "RCAT",
  footerDescription: "",
  footerDirectoryGroups: [],
  messengerUrl: "",
  messengerLabel: "",
  messengerEnabled: false,
  mourningModeEnabled: false,
  mourningModeLabel: "",
  mourningModeNotice: ""
};

const homepageSettings = {
  carousel: {
    autoplayEnabled: false,
    autoplayIntervalSeconds: 5,
    showArrows: true,
    showDots: true,
    pauseOnHover: true,
    pauseOnFocus: true,
    transition: "slide"
  },
  introGate: {
    enabled: false,
    imageUrl: "",
    imageAlt: "",
    primaryButtonLabel: "เข้าสู่เว็บไซต์",
    secondaryButtonLabel: "",
    secondaryButtonUrl: "",
    storageKey: "rcat.intro.dismissed"
  },
  marquee: { enabled: false, label: "", text: "", speedSeconds: 20 },
  introVideo: { enabled: false, title: "", youtubeEmbedUrl: "" }
};

const publishedSummary = {
  id: "content-published",
  title: "ข่าว SSR Production",
  slug: "published-news",
  type: "news",
  status: "published",
  owner: "งานประชาสัมพันธ์",
  summary: "ข่าวสำหรับตรวจ production SSR cutover",
  publishAt: "2026-08-04T05:00:00.000Z"
};

const publishedItem = {
  ...publishedSummary,
  updatedAt: "2026-08-04T05:30:00.000Z",
  body: "เนื้อหาที่ crawler ต้องเห็นโดยไม่ใช้ JavaScript"
};

function createShellPayload() {
  return {
    siteSettings,
    homepageSettings,
    displaySettings: { dateFormat: "D MMMM BBBB", timeMode: "24h" },
    menu: [],
    generatedAt
  };
}

function createHomePayload() {
  return {
    carouselSlides: [],
    externalServices: [],
    visitorStats: {
      enabled: false,
      usersToday: 0,
      usersYesterday: 0,
      usersThisMonth: 0,
      usersThisYear: 0,
      totalUsers: 0,
      totalViews: 0,
      onlineUsers: 0,
      updatedAt: generatedAt
    },
    latestNews: [publishedSummary],
    latestAnnouncements: [],
    procurementItems: [],
    jobOpportunityItems: [],
    achievementItems: [],
    programItems: [],
    documentItems: [],
    eventItems: [],
    media: [],
    generatedAt
  };
}

function stubPublicApi() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input));

      if (url.pathname === "/api/public/shell") {
        return Response.json(createShellPayload());
      }

      if (url.pathname === "/api/public/home") {
        return Response.json(createHomePayload());
      }

      if (url.pathname === "/api/public/content/published-news") {
        return Response.json({ item: publishedItem, media: [], relatedItems: [], generatedAt });
      }

      if (url.pathname === "/api/public/organization/rcat-2569-business") {
        const unit = {
          contentId: "org-business",
          parentContentId: null,
          unitKind: "department",
          sortOrder: 0,
          slug: "rcat-2569-business",
          title: "แผนกวิชาบริหารธุรกิจ",
          summary: "ผังองค์กรแผนกวิชา",
          depth: 0
        };
        return Response.json({ unit, ancestors: [], units: [unit], positions: [], media: [] });
      }

      if (url.pathname === "/api/public/search") {
        return Response.json({
          query: url.searchParams.get("q") || "",
          items: [],
          menu: [],
          siteSettings,
          homepageSettings,
          displaySettings: { dateFormat: "D MMMM BBBB", timeMode: "24h" },
          pagination: { page: 1, pageSize: 12, totalItems: 0, totalPages: 0 },
          generatedAt
        });
      }

      return Response.json({ error: `Unexpected request: ${url.pathname}${url.search}` }, { status: 404 });
    })
  );
}

describe("Vercel Public SSR production cutover", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_CLOUDFLARE_PUBLIC_API_URL", "https://public-api.example.edu");
    stubPublicApi();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("reconstructs the original public URL and preserves its search parameters", () => {
    const request = new Request(
      "https://www.rcat.ac.th/api/ssr?_rcatPath=/news&page=2&tag=%E0%B9%80%E0%B8%81%E0%B8%A9%E0%B8%95%E0%B8%A3"
    );
    const reconstructed = reconstructPublicSsrRequest(request);

    expect(reconstructed?.url).toBe(
      "https://www.rcat.ac.th/news?page=2&tag=%E0%B9%80%E0%B8%81%E0%B8%A9%E0%B8%95%E0%B8%A3"
    );
  });

  it("serves both legal pages as 200 SEO-indexable SSR documents, not legacy content permalinks", async () => {
    for (const [path, heading] of [
      ["/privacy-policy", "ประกาศเกี่ยวกับความเป็นส่วนตัวในการใช้เว็บไซต์"],
      ["/cookie-policy", "นโยบายการใช้คุกกี้ (Cookie Policy)"]
    ] as const) {
      const request = new Request(`https://www.rcat.ac.th/api/ssr?_rcatPath=${path}`);
      expect(reconstructPublicSsrRequest(request)?.url).toBe(`https://www.rcat.ac.th${path}`);

      const response = await renderVercelPublicSsrRequest(request);
      const html = await response.text();

      expect(response.status, `SSR response for ${path}`).toBe(200);
      expect(html).toContain(heading);
      expect(html).toContain("<!DOCTYPE html>");
      expect(html).toContain(`https://www.rcat.ac.th${path}`);
      expect(response.headers.get("X-Robots-Tag")).not.toBe("noindex, nofollow");
      expect(response.headers.get("Cache-Control")).toBe(PUBLIC_SSR_BROWSER_CACHE_CONTROL);
    }

    const requestedPaths = vi
      .mocked(globalThis.fetch)
      .mock.calls.map(([input]) => new URL(input instanceof Request ? input.url : String(input)).pathname);
    expect(requestedPaths).not.toContain("/api/public/content/privacy-policy");
    expect(requestedPaths).not.toContain("/api/public/content/cookie-policy");
  });

  it("reconstructs an organization permalink without admitting unrelated nested paths", () => {
    const request = new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/organization/rcat-2569-business");
    expect(reconstructPublicSsrRequest(request)?.url).toBe("https://www.rcat.ac.th/organization/rcat-2569-business");
    expect(
      reconstructPublicSsrRequest(new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/admin/organization"))
    ).toBeNull();
    expect(
      reconstructPublicSsrRequest(new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/organization/one/two"))
    ).toBeNull();
  });

  it("renders a published organization permalink via SSR without caching its detail", async () => {
    const response = await renderVercelPublicSsrRequest(
      new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/organization/rcat-2569-business")
    );
    const html = await response.text();
    const requestedPaths = vi
      .mocked(globalThis.fetch)
      .mock.calls.map(([input]) => new URL(input instanceof Request ? input.url : String(input)).pathname);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Vercel-CDN-Cache-Control")).toBeNull();
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("แผนกวิชาบริหารธุรกิจ");
    expect(requestedPaths).toContain("/api/public/organization/rcat-2569-business");
    expect(requestedPaths).not.toContain("/api/public/home");
  });

  it("does not cache or index an unpublished or missing organization permalink", async () => {
    const response = await renderVercelPublicSsrRequest(
      new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/organization/draft-unit")
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Vercel-CDN-Cache-Control")).toBeNull();
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  });

  it("returns a bounded no-JavaScript detail document without loading the home snapshot", async () => {
    const response = await renderVercelPublicSsrRequest(
      new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/content/published-news")
    );
    const html = await response.text();
    const requestedPaths = vi
      .mocked(globalThis.fetch)
      .mock.calls.map(([input]) => new URL(input instanceof Request ? input.url : String(input)).pathname);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Vercel-CDN-Cache-Control")).toBeNull();
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain('<html lang="th" data-rcat-ssr="true">');
    expect(html).toContain("<head>");
    expect(html).toContain("/assets/index-vitest-a1b2c3.css");
    expect(html).toContain('data-rcat-client-stylesheet="true"');
    expect(html).toContain('<div id="root">');
    expect(html).toContain("ข่าว SSR Production");
    expect(html).toContain("เนื้อหาที่ crawler ต้องเห็นโดยไม่ใช้ JavaScript");
    expect(html).toContain("/assets/index-vitest-a1b2c3.js");
    expect(html).toContain('data-rcat-client-entry="true"');
    expect(html).toContain("application/ld+json");
    expect(Buffer.byteLength(html, "utf8")).toBeLessThanOrEqual(representativeSsrDocumentBudgetBytes);
    expect(requestedPaths).toContain("/api/public/shell");
    expect(requestedPaths).toContain("/api/public/content/published-news");
    expect(requestedPaths).not.toContain("/api/public/home");
  });

  it("caps the homepage CDN cache at 60 seconds without stale-while-revalidate", async () => {
    const response = await renderVercelPublicSsrRequest(new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/"));

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe(PUBLIC_SSR_BROWSER_CACHE_CONTROL);
    expect(response.headers.get("Vercel-CDN-Cache-Control")).toBe(PUBLIC_HOME_SSR_CDN_CACHE_CONTROL);
    expect(PUBLIC_HOME_SSR_CDN_CACHE_CONTROL).toBe("public, max-age=60");
  });

  it("keeps other stable public index pages on the standard CDN policy", () => {
    const response = applyVercelPublicSsrCachePolicy(
      new Request("https://www.rcat.ac.th/news"),
      new Response("ok", { status: 200 })
    );

    expect(response.headers.get("Cache-Control")).toBe(PUBLIC_SSR_BROWSER_CACHE_CONTROL);
    expect(response.headers.get("Vercel-CDN-Cache-Control")).toBe(PUBLIC_SSR_CDN_CACHE_CONTROL);
  });

  it("keeps Search out of CDN cache and index", async () => {
    const response = await renderVercelPublicSsrRequest(
      new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/search&q=rice")
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Vercel-CDN-Cache-Control")).toBeNull();
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, follow");
  });

  it("caches permanent legacy redirects at the CDN while browsers revalidate", async () => {
    const response = await renderVercelPublicSsrRequest(
      new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/published-news")
    );

    expect(response.status).toBe(301);
    expect(response.headers.get("Location")).toContain("/content/published-news");
    expect(response.headers.get("Cache-Control")).toBe(PUBLIC_SSR_BROWSER_CACHE_CONTROL);
    expect(response.headers.get("Vercel-CDN-Cache-Control")).toBe(PUBLIC_REDIRECT_CDN_CACHE_CONTROL);
  });

  it("returns no body for HEAD and rejects non-page methods", async () => {
    const headResponse = await renderVercelPublicSsrRequest(
      new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/content/published-news", { method: "HEAD" })
    );
    const postResponse = await handleVercelPublicSsrRequest(
      new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/content/published-news", { method: "POST" })
    );

    expect(headResponse.status).toBe(200);
    expect(await headResponse.text()).toBe("");
    expect(postResponse.status).toBe(405);
    expect(postResponse.headers.get("Allow")).toBe("GET, HEAD");
  });

  it("returns a protected 404 when the rewrite target is not a supported public route", async () => {
    const response = await handleVercelPublicSsrRequest(
      new Request("https://www.rcat.ac.th/api/ssr?_rcatPath=/admin/settings")
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  });
});

describe("Cloudflare public SSR source candidate, same React renderer (no live deployment)", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_CLOUDFLARE_PUBLIC_API_URL", "https://public-api.example.edu");
    stubPublicApi();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function candidateBinding() {
    const fixture = vi.mocked(globalThis.fetch);
    const globalFetch = vi.fn(async () => {
      throw new Error("No unbound SSR fetch");
    });
    vi.stubGlobal("fetch", globalFetch);
    const binding = vi.fn(async (request: Request) => {
      expect(new URL(request.url).origin).toBe("https://rcat-public-api-preview.rcat-digital.workers.dev");
      expect(request.method).toBe("GET");
      expect(request.redirect).toBe("manual");
      expect([...request.headers]).toEqual([["accept", "application/json"]]);
      return fixture(request);
    });
    return { env: { PUBLIC_API: { fetch: binding } }, binding, globalFetch };
  }

  it("renders actual published detail, organization and legal pages using only the binding, preserves CSP and canonical metadata", async () => {
    const { env, binding, globalFetch } = candidateBinding();
    for (const [path, witness] of [
      ["/", "RCAT"],
      ["/content/published-news", "เนื้อหาที่ crawler ต้องเห็นโดยไม่ใช้ JavaScript"],
      ["/organization/rcat-2569-business", "แผนกวิชาบริหารธุรกิจ"],
      ["/privacy-policy", "ประกาศเกี่ยวกับความเป็นส่วนตัวในการใช้เว็บไซต์"]
    ] as const) {
      const response = await handlePublicSsrCandidate(
        new Request(`https://www.rcat.ac.th${path}`, {
          headers: {
            Cookie: "session=fixture-only",
            Authorization: "Bearer fixture-only",
            "X-Forwarded-Host": "attacker.invalid"
          }
        }),
        env
      );
      expect(response.status, path).toBe(200);
      const html = await response.text();
      expect(html).toContain(witness);
      expect(html).toContain("<!DOCTYPE html>");
      expect(html).toContain(`https://www.rcat.ac.th${path}`);
      expect(html).not.toContain("fixture-only");
      expect(html).not.toContain("attacker.invalid");
      expect(html).toContain('data-rcat-client-entry="true"');
      const nonce = html.match(/nonce="([^"]+)"/)?.[1];
      expect(nonce).toBeTruthy();
      expect(response.headers.get("Content-Security-Policy")).toContain(`'nonce-${nonce}'`);
      expect(response.headers.get("X-RCAT-SSR-Mode")).toBe("candidate");
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.has("Set-Cookie")).toBe(false);
    }
    expect(binding.mock.calls.map(([request]) => new URL(request.url).pathname)).toContain(
      "/api/public/content/published-news"
    );
    expect(binding.mock.calls.map(([request]) => new URL(request.url).pathname)).toContain(
      "/api/public/organization/rcat-2569-business"
    );
    expect(globalFetch).not.toHaveBeenCalled();
  });

  it("retains legacy redirect, missing detail status, search noindex and HEAD without Vercel rewrite markers", async () => {
    const { env, binding, globalFetch } = candidateBinding();
    const legacy = await handlePublicSsrCandidate(new Request("https://www.rcat.ac.th/published-news"), env);
    expect(legacy.status).toBe(301);
    expect(legacy.headers.get("Location")).toBe("/content/published-news");
    expect(binding).toHaveBeenCalledTimes(1);
    const missing = await handlePublicSsrCandidate(new Request("https://www.rcat.ac.th/organization/draft-unit"), env);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    const search = await handlePublicSsrCandidate(new Request("https://www.rcat.ac.th/search?q=rice"), env);
    expect(search.status).toBe(200);
    expect(search.headers.get("X-Robots-Tag")).toBe("noindex, follow");
    await search.text();
    const head = await handlePublicSsrCandidate(
      new Request("https://www.rcat.ac.th/content/published-news", { method: "HEAD" }),
      env
    );
    expect(head.status).toBe(200);
    expect(head.body).toBeNull();
    expect(globalFetch).not.toHaveBeenCalled();
  });

  it("blocks protected, alternate host, internal marker and unsafe methods before sending any binding request", async () => {
    const { env, binding, globalFetch } = candidateBinding();
    for (const url of [
      "https://www.rcat.ac.th/admin",
      "https://www.rcat.ac.th/%61dmin",
      "https://www.rcat.ac.th/api/ssr?_rcatPath=/news",
      "https://www.rcat.ac.th/news?_rcatPath=/admin",
      "https://www.rcat.ac.th/?_rcatFacebookOembed=1",
      "https://www.rcat.ac.th/content/%2Fadmin",
      "https://www.rcat.ac.th/assets",
      "https://attacker.invalid/news",
      "https://rcat-web-standby.rcat-digital.workers.dev/news"
    ]) {
      const response = await handlePublicSsrCandidate(new Request(url), env);
      expect(response.status, url).toBe(404);
      expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    }
    for (const path of ["/home", "/index", "/index.html"]) {
      const redirect = await handlePublicSsrCandidate(new Request(`https://www.rcat.ac.th${path}?page=2`), env);
      expect(redirect.status).toBe(308);
      expect(redirect.headers.get("location")).toBe("/?page=2");
    }
    const post = await handlePublicSsrCandidate(new Request("https://www.rcat.ac.th/news", { method: "POST" }), env);
    expect(post.status).toBe(405);
    expect(post.headers.get("Allow")).toBe("GET, HEAD");
    expect(binding).not.toHaveBeenCalled();
    expect(globalFetch).not.toHaveBeenCalled();
  });

  it("returns protected 503 when the binding is absent or downstream is unavailable", async () => {
    const unavailable = await handlePublicSsrCandidate(new Request("https://www.rcat.ac.th/news"), {});
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    const globalFetch = vi.fn(async () => {
      throw new Error("No unbound SSR fetch");
    });
    vi.stubGlobal("fetch", globalFetch);
    const response = await handlePublicSsrCandidate(new Request("https://www.rcat.ac.th/content/published-news"), {
      PUBLIC_API: { fetch: async () => Response.json({ error: "unavailable" }, { status: 503 }) }
    });
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(globalFetch).not.toHaveBeenCalled();
    await response.text();
  });
});
