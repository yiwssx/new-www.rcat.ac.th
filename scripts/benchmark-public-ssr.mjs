// Optional offline request-CPU benchmark for #905. Build each revision separately:
// pnpm exec vite build
// pnpm exec vite build --ssr src/publicSsr.ts --outDir server-build/ssr-benchmark
// NODE_ENV=production TZ=UTC node scripts/benchmark-public-ssr.mjs
// For a paired round append the base, previous and proposed worktree paths.
// Rows use the zero-based argument index. Rotate argument order across processes.
// Compare identical fixtures, locked deps, Node version, CPU affinity and warmups.
// No production traffic, credentials, middleware, CDN or external fetch.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { publicSsrFixtureResponse } from "../src/test/fixtures/publicSsrFixtures.ts";

// Run from the proposed revision. Optional arguments are independent production
// build directories in comparison order (base, previous head, proposed).
const roots = process.argv.slice(2);
const variants = await Promise.all(
  (roots.length ? roots : ["."]).map(async (root) => {
    const path = resolve(root, "server-build/ssr-benchmark/publicSsr.js");
    return (await import(pathToFileURL(path).href)).renderPublicSsrDocument;
  })
);
globalThis.fetch = async () => {
  throw new Error("Network access forbidden in the SSR fixture benchmark");
};

const origin = "https://www.rcat.ac.th";
const fixture = async (pathname) => (await publicSsrFixtureResponse(new URL(pathname, origin))).json();
const shell = await fixture("/api/public/shell");
const link = (id, label, href, children) => ({ id, label, href, enabled: true, children });
shell.menu = [
  link("start", "หน้าหลัก", "/"),
  link("info", "ข้อมูลวิทยาลัย", "/about", [
    link("contact", "ช่องทางติดต่อ", "/contact"),
    link("docs", "เอกสารดาวน์โหลด", "/documents")
  ]),
  link("updates", "ข่าวกิจกรรม", "/news"),
  link("notices", "ประกาศ", "/announcements"),
  link("services", "บริการ", "/e-service"),
  link("find", "ค้นหา", "/search")
];
Object.assign(shell.siteSettings, {
  facebookUrl: "https://www.facebook.com/fixture",
  youtubeUrl: "https://www.youtube.com/@fixture",
  tiktokUrl: "https://www.tiktok.com/@fixture"
});
const home = await fixture("/api/public/home");
const detail = await fixture("/api/public/content/published-news");

function createItems(count, type) {
  return Array.from({ length: count }, (_, index) => ({
    ...home.latestNews[0],
    id: `${type}-${index}`,
    featuredMediaId: `media-${type}-${index}`,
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
function image(item) {
  const id = item.featuredMediaId;
  return {
    id,
    fileId: id,
    name: item.title,
    altText: item.title,
    type: "image",
    size: "120 KB",
    owner: item.owner,
    driveUrl: `https://drive.google.com/file/d/${id}/view`,
    previewUrl: `https://drive.google.com/thumbnail?id=${id}&sz=w640`,
    embedUrl: "",
    updatedAt: item.publishAt
  };
}
detail.item.featuredMediaId = "media-article-cover";
detail.item.template = "feature";
detail.relatedItems = news.slice(0, 3);
detail.media = [detail.item, ...detail.relatedItems].map(image);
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

for (const scenario of cases) {
  if (scenario.data)
    scenario.data.media = [...scenario.data.latestNews, ...scenario.data.latestAnnouncements].map(image);
}
const listMedia = { news: news.map(image), announcements: announcements.map(image) };
const warmups = 12;
const samples = 30;
const rows = [];
for (let round = -warmups; round < samples; round += 1) {
  for (let index = 0; index < cases.length; index += 1) {
    const scenario = cases[(index + (round % cases.length) + cases.length) % cases.length];
    for (let offset = 0; offset < variants.length; offset++) {
      // Rotate the renderer order independently of the route order.
      const variant = (offset + index + 2 * (round + warmups)) % variants.length;
      const renderPublicSsrDocument = variants[variant];
      const paths = new Set();
      const transport = async (path) => {
        const url = new URL(path, origin);
        assert.equal(url.origin, origin);
        assert.ok(!paths.has(url.pathname));
        paths.add(url.pathname);
        if (url.pathname === "/api/public/shell") return Response.json(shell);
        if (scenario.data && url.pathname === "/api/public/home") return Response.json({ ...shell, ...scenario.data });
        if (scenario.name === "detail" && url.pathname === "/api/public/content/published-news") {
          return Response.json(detail);
        }
        if (url.pathname === "/api/public/content") {
          const kind = url.searchParams.get("kind");
          assert.ok(["news", "announcements"].includes(kind));
          assert.equal(kind, scenario.name);
          const items = kind === "news" ? news : announcements;
          const pagination = { page: 1, pageSize: 12, totalItems: 12, totalPages: 1 };
          return Response.json({
            ...shell,
            kind,
            items,
            pageItems: items,
            pagination,
            pageItemsPagination: pagination,
            media: listMedia[kind]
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
      assert.equal(paths.size, 2, scenario.name);
      assert.ok(paths.has("/api/public/shell"));
      assert.ok(html.includes(shell.siteSettings.siteName), scenario.name);
      assert.ok(html.includes(scenario.name === "detail" ? detail.item.body : "ข่าวทดสอบ"), scenario.name);
      assert.match(html, /<ul [^>]*public-menu-list/, scenario.name);
      assert.match(html, /<div [^>]*public-submenu/, scenario.name);
      assert.ok(html.includes('href="' + shell.siteSettings.facebookUrl + '"'), scenario.name);
      if (scenario.name === "detail") assert.match(html, /<img [^>]*src="[^"]*media-article-cover/);
      assert.match(html, /<img [^>]*src="[^"]*media-/, scenario.name);
      if (round >= 0) {
        rows.push({
          variant,
          name: scenario.name,
          cpu: (usage.user + usage.system) / 1000,
          wall: elapsed,
          reads: paths.size,
          bytes: Buffer.byteLength(html)
        });
      }
    }
  }
}
console.log(JSON.stringify({ node: process.version, warmups, samples, rows }));
