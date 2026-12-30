// Optional offline request-CPU benchmark for #905. Build each revision separately:
// pnpm exec vite build
// pnpm exec vite build --ssr src/publicSsr.ts --outDir server-build/ssr-benchmark
// NODE_ENV=production TZ=UTC node scripts/benchmark-public-ssr.mjs
// Compare identical fixtures, locked deps, Node version, CPU affinity and warmups.
// No production traffic, credentials, middleware, CDN or external fetch.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { publicSsrFixtureResponse } from "../src/test/fixtures/publicSsrFixtures.ts";

const { renderPublicSsrDocument } = await import("../server-build/ssr-benchmark/publicSsr.js");
globalThis.fetch = async () => {
  throw new Error("Network access forbidden in the SSR fixture benchmark");
};

const origin = "https://www.rcat.ac.th";
const fixture = async (pathname) => (await publicSsrFixtureResponse(new URL(pathname, origin))).json();
const shell = await fixture("/api/public/shell");
const home = await fixture("/api/public/home");
const detail = await fixture("/api/public/content/published-news");

function createItems(count, type) {
  return Array.from({ length: count }, (_, index) => ({
    ...home.latestNews[0],
    id: `${type}-${index}`,
    slug: `${type}-${index}`,
    title: `ข่าวทดสอบ ${type} ${index} สำหรับนักเรียนและชุมชน`,
    summary: `รายละเอียดกิจกรรมวิทยาลัยเกษตรและเทคโนโลยีร้อยเอ็ด ${index}`,
    type,
    category: type === "news" ? "ข่าวประชาสัมพันธ์" : "ประกาศทั่วไป",
    tags: ["การศึกษา", "กิจกรรม"],
    readingMinutes: 3
  }));
}

const news = createItems(12, "news");
const announcements = createItems(12, "announcement");
const cases = [
  {
    name: "home-real",
    path: "/",
    data: {
      ...home,
      latestNews: news.slice(0, 6),
      latestAnnouncements: announcements.slice(0, 8),
      generalAnnouncementItems: announcements.slice(0, 4)
    }
  },
  { name: "detail", path: "/content/published-news" },
  { name: "news", path: "/news" },
  { name: "announcements", path: "/announcements" },
  {
    name: "home-stress",
    path: "/",
    data: {
      ...home,
      latestNews: news,
      latestAnnouncements: announcements.slice(0, 4),
      generalAnnouncementItems: announcements.slice(0, 4)
    }
  }
];

const warmups = 12;
const samples = 30;
const rows = [];
for (let round = -warmups; round < samples; round += 1) {
  for (let index = 0; index < cases.length; index += 1) {
    const scenario = cases[(index + (round % cases.length) + cases.length) % cases.length];
    let reads = 0;
    const transport = async (path) => {
      const url = new URL(path, origin);
      reads += 1;
      if (url.pathname === "/api/public/shell") return Response.json(shell);
      if (url.pathname === "/api/public/home") return Response.json({ ...shell, ...scenario.data });
      if (url.pathname === "/api/public/content/published-news") {
        return Response.json({ ...detail, relatedItems: news.slice(0, 3) });
      }
      if (url.pathname === "/api/public/content") {
        const kind = url.searchParams.get("kind");
        assert.ok(["news", "announcements"].includes(kind));
        const items = kind === "news" ? news : announcements;
        const pagination = { page: 1, pageSize: 12, totalItems: 12, totalPages: 1 };
        return Response.json({
          ...shell,
          kind,
          items,
          pageItems: items,
          pagination,
          pageItemsPagination: pagination,
          media: []
        });
      }
      throw new Error(`Unexpected fixture route: ${url.pathname}`);
    };

    const cpu = process.cpuUsage();
    const wall = performance.now();
    const response = await renderPublicSsrDocument(new Request(origin + scenario.path), {
      publicReadTransport: transport,
      maximumHtmlBytes: 2 * 1024 * 1024
    });
    const html = await response.text();
    const elapsed = performance.now() - wall;
    const usage = process.cpuUsage(cpu);

    assert.equal(response.status, 200, scenario.name);
    assert.equal(reads, 2, scenario.name);
    assert.ok(html.includes(shell.siteSettings.siteName), scenario.name);
    assert.ok(html.includes(scenario.name === "detail" ? detail.item.body : "ข่าวทดสอบ"), scenario.name);
    if (round >= 0) {
      rows.push({
        name: scenario.name,
        cpu: (usage.user + usage.system) / 1000,
        wall: elapsed,
        reads,
        bytes: Buffer.byteLength(html)
      });
    }
  }
}
console.log(JSON.stringify({ node: process.version, warmups, samples, rows }));
