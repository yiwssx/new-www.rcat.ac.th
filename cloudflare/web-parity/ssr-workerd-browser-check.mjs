// Real Chromium against the isolated Workerd renderer/Assets binding.
// Every browser request is fulfilled in-process or denied; never route.continue/fetch.
import assert from "node:assert/strict";
import { publicSsrFixtureResponse } from "../../src/test/fixtures/publicSsrFixtures.ts";

const ORIGIN = "https://www.rcat.ac.th";
const FIXTURE_API_ORIGIN = "https://rcat-web-standby.rcat-digital.workers.dev";
const DETAIL_PATH = "/content/published-news";
const DETAIL_TEXT = "เนื้อหาที่ crawler ต้องเห็นโดยไม่ใช้ JavaScript";

async function fulfillResponse(route, response, extraHeaders = {}) {
  const headers = Object.fromEntries(response.headers);
  // ASVS 4.2.1: Playwright frames the decoded body; do not forward hop-by-hop/framing headers.
  for (const header of ["content-length", "transfer-encoding", "content-encoding", "connection"])
    delete headers[header];
  await route.fulfill({
    status: response.status,
    headers: { ...headers, ...extraHeaders },
    body: Buffer.from(await response.arrayBuffer())
  });
}

export async function verifyWorkerdBrowser(dispatch, assets) {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({
    args: ["--host-resolver-rules=MAP * ~NOTFOUND", "--disable-background-networking", "--no-proxy-server"]
  });
  try {
    for (const javaScriptEnabled of [false, true]) {
      const context = await browser.newContext({
        javaScriptEnabled,
        serviceWorkers: "block",
        viewport: { width: 390, height: 844 }
      });
      try {
        const documents = [];
        const servedAssets = new Set();
        const reads = [];
        const denied = [];
        const errors = [];
        const page = await context.newPage();
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("console", (message) => {
          if (message.type() === "error") errors.push(message.text());
        });
        // No optional analytics or persisted identity in the fixture browser.
        await context.addInitScript(() => {
          localStorage.setItem(
            "rcat.cookie.consent.v1",
            JSON.stringify({ version: 1, analytics: false, decidedAt: new Date().toISOString() })
          );
        });
        await context.route("**/*", async (route) => {
          const request = route.request();
          const url = new URL(request.url());
          const method = request.method();
          if (url.origin === ORIGIN && ["GET", "HEAD"].includes(method)) {
            if (request.resourceType() === "document") documents.push(url.pathname);
            const response = await dispatch(url.pathname + url.search, { method });
            if (response.headers.get("x-rcat-ssr-asset") === "candidate") servedAssets.add(url.pathname);
            await fulfillResponse(route, response);
            return;
          }
          // The existing CSR build points at the standby API. Fulfill only fixture GETs;
          // never contact that hostname, forward cookies, or allow browser writes.
          if (url.origin === FIXTURE_API_ORIGIN && method === "GET" && url.pathname.startsWith("/api/public/")) {
            reads.push(url.pathname);
            const response = publicSsrFixtureResponse(url);
            await fulfillResponse(route, response, { "access-control-allow-origin": ORIGIN });
            return;
          }
          denied.push(method + " " + url.origin + url.pathname);
          await route.abort("blockedbyclient");
        });
        const response = await page.goto(ORIGIN + DETAIL_PATH, { waitUntil: "load" });
        assert.equal(response?.status(), 200);
        assert.equal(response?.headers()["x-rcat-ssr-mode"], "candidate");
        const detail = page.getByText(DETAIL_TEXT, { exact: true }).first();
        await detail.waitFor({ state: "visible", timeout: 15_000 });
        assert.equal(await page.locator("html").getAttribute("data-rcat-ssr"), "true");
        assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), ORIGIN + DETAIL_PATH);
        if (javaScriptEnabled) {
          // Observable interactive React state: the compact menu opens a real Drawer.
          // The server-only HTML has the closed menu; no document reload may mask failed hydration.
          await page.getByRole("button", { name: "เปิดเมนูหลัก", exact: true }).click();
          await page.getByText("ยังไม่มีรายการเมนู", { exact: true }).waitFor({ state: "visible", timeout: 15_000 });
          await page.getByRole("button", { name: "ปิดเมนูหลัก", exact: true }).last().click();
          await detail.waitFor({ state: "visible" });
          for (const asset of assets) assert.ok(servedAssets.has(asset), "browser did not load " + asset);
          assert.ok(!reads.includes("/api/public/content/published-news"), "hydration refetched fresh SSR detail");
        } else {
          assert.deepEqual(reads, [], "no-JS document made a browser API request");
        }
        assert.deepEqual(documents, [DETAIL_PATH], "unexpected document navigation/reload");
        assert.deepEqual(denied, [], "unexpected browser network request (denied)");
        assert.deepEqual(errors, [], "browser console/page errors");
        console.log(
          "WORKERD_SSR_BROWSER=PASS",
          javaScriptEnabled ? "hydrated mobile" : "no JavaScript",
          "assets",
          servedAssets.size,
          "fixture reads",
          reads.length
        );
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}
