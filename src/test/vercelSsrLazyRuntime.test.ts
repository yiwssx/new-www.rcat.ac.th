// @vitest-environment node

import { afterEach, expect, it, vi } from "vitest";
import { handleVercelPublicSsrRequest } from "../vercelSsr";

const { initializeRenderer, renderSsrResponse } = vi.hoisted(() => ({
  initializeRenderer: vi.fn(),
  renderSsrResponse: vi.fn(async () => new Response("Rendered", { status: 200 }))
}));

vi.mock("../entry-server", () => {
  initializeRenderer();
  return { renderSsrResponse };
});

function rewrittenRequest(path: string, method = "GET") {
  const url = new URL("https://www.rcat.ac.th/api/ssr");
  url.searchParams.set("_rcatPath", path);
  return new Request(url, { method });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("does not load React SSR for invalid rewrites, probes, legacy redirects or invalid organization details", async () => {
  vi.stubEnv("VITE_CLOUDFLARE_PUBLIC_API_URL", "https://public-api.example.edu");
  const fetchMock = vi.fn(async () =>
    Response.json({
      item: { id: "content-1", slug: "published-news", title: "Published", status: "published" },
      media: [],
      relatedItems: [],
      generatedAt: "2026-09-13T05:00:00.000Z"
    })
  );
  vi.stubGlobal("fetch", fetchMock);

  expect((await handleVercelPublicSsrRequest(rewrittenRequest("/admin", "POST"))).status).toBe(405);
  expect((await handleVercelPublicSsrRequest(rewrittenRequest("/admin"))).status).toBe(404);
  expect((await handleVercelPublicSsrRequest(rewrittenRequest("/null"))).status).toBe(404);

  for (const path of ["/organization/foo--bar", "/organization/%2Fadmin", "/organization/%ZZ"]) {
    for (const method of ["GET", "HEAD"]) {
      const response = await handleVercelPublicSsrRequest(rewrittenRequest(path, method));
      expect(response.status).toBe(404);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.get("Vercel-CDN-Cache-Control")).toBeNull();
      expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
      expect(await response.text()).toBe(method === "HEAD" ? "" : "Not Found");
    }
  }
  expect(fetchMock).not.toHaveBeenCalled();

  const redirect = await handleVercelPublicSsrRequest(rewrittenRequest("/published-news"));
  expect(redirect.status).toBe(301);
  expect(redirect.headers.get("Location")).toBe("/content/published-news");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(initializeRenderer).not.toHaveBeenCalled();
  expect(renderSsrResponse).not.toHaveBeenCalled();

  for (const path of ["/organization/academic-office", "/organization/ฝ่ายวิชาการ", "/content/published-news", "/"]) {
    const response = await handleVercelPublicSsrRequest(rewrittenRequest(path));
    expect(response.status).toBe(200);
    if (path !== "/") {
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    }
  }
  expect(initializeRenderer).toHaveBeenCalledTimes(1);
  expect(renderSsrResponse).toHaveBeenCalledTimes(4);
});
