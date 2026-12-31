// @vitest-environment node
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { renderSsrResponse } from "../entry-server";
import { publicAchievementPageQueryOptions, publicSearchIndexQueryOptions } from "../features/public-search";
import { loadPublicAchievementsData } from "../public/routing/publicRouteLoaders";
import { dehydrateAppQueryClient, hydrateAppQueryClient } from "../queryHydration";
import { publicSsrFixtureResponse } from "./fixtures/publicSsrFixtures";

const origin = "https://www.rcat.ac.th";
const pagePath = "/api/public/search?page=2&pageSize=12&archive=achievements";
const item = {
  id: "last",
  slug: "last",
  title: "รางวัลสุดท้าย",
  type: "news",
  status: "published",
  publishAt: "2020-01-01",
  summary: "student award"
};
const pagination = { page: 2, pageSize: 12, totalPages: 2, totalItems: 13 };
function fixture(overrides: Record<string, unknown> = {}) {
  const paths: string[] = [];
  async function transport(path: string) {
    const url = new URL(path, origin);
    if (url.pathname !== "/api/public/search") return publicSsrFixtureResponse(url);
    paths.push(path);
    const search = await publicSsrFixtureResponse(url).json();
    return Response.json({ ...search, archive: "achievements", items: [item], pagination, ...overrides });
  }
  return { paths, transport };
}
describe("public achievement pages", () => {
  it("renders only the requested page with its canonical link, archive count and no full-index request", async () => {
    const { paths, transport } = fixture();
    const response = await renderSsrResponse(new Request(origin + "/achievements?page=2&utm_source=test"), {
      publicReadTransport: transport
    });
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(paths).toEqual([pagePath]);
    expect(html).toContain('rel="canonical" href="' + origin + '/achievements?page=2"');
    expect(html).toContain("ผลงานทั้งหมด");
    expect(html).toContain(item.title);
    expect(html.replaceAll("<!-- -->", "")).toContain("แสดง 13–13 จากทั้งหมด 13 รายการ");
    expect(html).not.toContain("<!--$!-->");
  });
  it("hydrates the same isolated page key without refetching or populating normal search", async () => {
    const { paths, transport } = fixture();
    const queryClient = new QueryClient();
    const client = new QueryClient();
    try {
      await loadPublicAchievementsData({ queryClient, publicReadTransport: transport }, 2);
      expect(hydrateAppQueryClient(client, JSON.parse(JSON.stringify(dehydrateAppQueryClient(queryClient))))).toBe(
        true
      );
      const page = await client.fetchQuery(publicAchievementPageQueryOptions(2, { transport }));
      expect(page.items).toEqual([item]);
      expect(page.pagination).toEqual(pagination);
      expect(client.getQueryData(publicAchievementPageQueryOptions(1).queryKey)).toBeUndefined();
      expect(client.getQueryData(publicSearchIndexQueryOptions().queryKey)).toBeUndefined();
      expect(client.getQueryData(publicSearchIndexQueryOptions("achievements").queryKey)).toBeUndefined();
      expect(paths).toEqual([pagePath]);
    } finally {
      queryClient.clear();
      client.clear();
    }
  });
  it.each([
    { archive: undefined },
    { pagination: undefined },
    { pagination: { ...pagination, page: 1 } },
    { pagination: { ...pagination, totalPages: 3 } },
    { pagination: { ...pagination, totalItems: 14 } },
    { items: [{ ...item, body: "private" }] }
  ])("rejects old Worker or malformed responses without fallback or indexing (%#)", async (overrides) => {
    const { paths, transport } = fixture(overrides);
    const r = await renderSsrResponse(new Request(origin + "/achievements?page=2"), { publicReadTransport: transport });
    expect(r.status).toBe(503);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(r.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(await r.text()).not.toContain(item.title);
    expect(paths).toEqual([pagePath]);
  });
});
