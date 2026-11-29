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
      const documents = [];
      const servedAssets = new Set();
      const reads = [];
      const denied = [];
      const errors = [];
      const failedResponses = [];
      let page;
      try {
        page = await context.newPage();
        page.on("response", (response) => {
          if (response.status() >= 400) {
            const url = new URL(response.url());
            failedResponses.push(response.status() + " " + url.origin + url.pathname);
          }
        });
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
        const drawerText = page.getByText("ยังไม่มีรายการเมนู", { exact: true });
        const compactMenu = page.getByTestId("public-main-menu-compact");
        if (javaScriptEnabled) {
          // MUI's kept-mounted portal is client-only (asserted by the no-JS control).
          // A visible SSR button alone is not proof that React has attached handlers.
          await drawerText.waitFor({ state: "attached", timeout: 15_000 });
          assert.equal(await drawerText.isVisible(), false, "drawer must start closed");
          assert.deepEqual(errors, [], "browser errors before interaction");
          console.log("WORKERD_SSR_HYDRATION_READY", "client-only Drawer portal attached");
          // Exactly one real click after the client readiness witness. Do not retry a lost click.
          await compactMenu.getByRole("button", { name: "เปิดเมนูหลัก", exact: true }).click();
          await drawerText.waitFor({ state: "visible", timeout: 15_000 });
          await page.locator(".MuiDrawer-root").getByRole("button", { name: "ปิดเมนูหลัก", exact: true }).click();
          await drawerText.waitFor({ state: "hidden", timeout: 15_000 });
          await detail.waitFor({ state: "visible" });
          for (const asset of assets) assert.ok(servedAssets.has(asset), "browser did not load " + asset);
          assert.ok(!reads.includes("/api/public/content/published-news"), "hydration refetched fresh SSR detail");
        } else {
          assert.equal(await drawerText.count(), 0, "client-only Drawer portal present in no-JS document");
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
      } catch (error) {
        // Fixture-only diagnostics are emitted even when an interaction times out.
        const menu = await page
          ?.locator('[data-testid="public-main-menu-compact"] button')
          .first()
          .getAttribute("aria-label", { timeout: 1_000 })
          .catch(() => null);
        console.error(
          "WORKERD_SSR_BROWSER_FAILURE",
          JSON.stringify({
            javaScriptEnabled,
            documents,
            assetCount: servedAssets.size,
            reads,
            denied,
            failedResponses,
            errors: errors.map((message) => message.slice(0, 350)),
            menu
          })
        );
        throw error;
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}

// An anonymous browser must receive the real CSR application, not a public SSR document
// or a fabricated logged-in shell. Only same-origin assets and real anonymous session reads are allowed.
export async function verifyPrivateCsrBrowser(dispatch, assets) {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({
    args: ["--host-resolver-rules=MAP * ~NOTFOUND", "--disable-background-networking", "--no-proxy-server"]
  });
  try {
    const context = await browser.newContext({
      serviceWorkers: "block",
      viewport: { width: 390, height: 844 }
    });
    const documents = [];
    const privateDocuments = new Set(["/login", "/activate-account", "/reset-password", "/admin/content"]);
    const servedAssets = new Set();
    const sessions = [];
    const denied = [];
    const errors = [];
    try {
      await context.addInitScript(() => {
        localStorage.setItem(
          "rcat.cookie.consent.v1",
          JSON.stringify({ version: 1, analytics: false, decidedAt: new Date().toISOString() })
        );
      });
      const page = await context.newPage();
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        // Chromium reports the intentionally unauthorized anonymous session read.
        // Only that exact resource/status is expected; all application errors remain failures.
        if (message.location().url === ORIGIN + "/api/cms-auth/session" && /401/.test(message.text())) return;
        errors.push(message.text());
      });
      await context.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === ORIGIN && request.method() === "GET") {
          if (url.pathname === "/api/cms-auth/session" && !url.search) {
            const response = await dispatch(url.pathname);
            sessions.push(response.status);
            await fulfillResponse(route, response);
            return;
          }
          if (
            (request.resourceType() === "document" && privateDocuments.has(url.pathname)) ||
            /^\/(?:assets|fonts)\//.test(url.pathname) ||
            ["/rcat-logo-128.png", "/mourning-ribbon.svg", "/favicon.ico"].includes(url.pathname)
          ) {
            if (request.resourceType() === "document") documents.push(url.pathname);
            const response = await dispatch(url.pathname + url.search);
            if (response.headers.get("x-rcat-ssr-asset") === "candidate") servedAssets.add(url.pathname);
            await fulfillResponse(route, response);
            return;
          }
        }
        denied.push(request.method() + " " + url.origin + url.pathname);
        await route.abort("blockedbyclient");
      });
      // Load each auth screen from a fresh document; do not submit credentials, tokens or writes.
      const screens = [
        ["/login", "อีเมลหรือชื่อผู้ใช้"],
        ["/activate-account", "รหัสเชิญ"],
        ["/reset-password", "รหัสตั้งรหัสผ่านใหม่"],
        ["/admin/content", "อีเมลหรือชื่อผู้ใช้"]
      ];
      for (const [pathname, label] of screens) {
        const response = await page.goto(ORIGIN + pathname, { waitUntil: "load" });
        assert.equal(response?.status(), 200, pathname);
        assert.equal(response?.headers()["x-rcat-csr-mode"], "candidate-private");
        await page.getByLabel(label).waitFor({ state: "visible", timeout: 15_000 });
        assert.equal(await page.locator("html").getAttribute("data-rcat-ssr"), null);
        assert.equal(new URL(page.url()).pathname, pathname.startsWith("/admin") ? "/login" : pathname);
      }
      assert.deepEqual(
        documents,
        screens.map(([pathname]) => pathname),
        "browser unexpectedly reloaded or navigated"
      );
      assert.ok(sessions.length >= 2, "login and protected admin did not check canonical session contract");
      assert.ok(
        sessions.every((status) => status === 401),
        "anonymous session must fail closed"
      );
      for (const asset of assets) assert.ok(servedAssets.has(asset), "private browser did not load " + asset);
      assert.deepEqual(denied, [], "private browser attempted unexpected network requests");
      assert.deepEqual(errors, [], "private browser console/page errors");
      console.log(
        "WORKERD_PRIVATE_BROWSER=PASS",
        "anonymous routes:",
        documents.length,
        "401 session checks:",
        sessions.length,
        "assets:",
        servedAssets.size
      );
    } catch (error) {
      console.error(
        "WORKERD_PRIVATE_BROWSER_FAILURE",
        JSON.stringify({
          documents,
          assetCount: servedAssets.size,
          sessions,
          denied,
          errors: errors.map((message) => message.slice(0, 350))
        })
      );
      throw error;
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
