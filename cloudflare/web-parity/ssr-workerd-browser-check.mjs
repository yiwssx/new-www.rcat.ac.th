// Real Chromium against the isolated Workerd renderer/Assets binding.
// Every browser request is fulfilled in-process or denied; never route.continue/fetch.
import assert from "node:assert/strict";

const ORIGIN = "https://www.rcat.ac.th";
const DETAIL_PATH = "/content/published-news";
const DETAIL_TEXT = "เนื้อหาที่ crawler ต้องเห็นโดยไม่ใช้ JavaScript";

async function fulfillResponse(route, response, extraHeaders = {}) {
  const headers = Object.fromEntries(response.headers);
  // Playwright represents repeated Set-Cookie values using newline separation.
  const cookies = response.headers.getSetCookie?.() ?? [];
  if (cookies.length) headers["set-cookie"] = cookies.join("\n");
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
    for (const { javaScriptEnabled, analytics } of [
      { javaScriptEnabled: false, analytics: false },
      { javaScriptEnabled: true, analytics: false },
      { javaScriptEnabled: true, analytics: true }
    ]) {
      const context = await browser.newContext({
        javaScriptEnabled,
        serviceWorkers: "block",
        viewport: { width: 390, height: 844 }
      });
      const documents = [];
      const servedAssets = new Set();
      const reads = [];
      const writes = [];
      const telemetryScripts = [];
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
        // Independent browsers with a previously recorded explicit consent choice.
        await context.addInitScript((accepted) => {
          localStorage.setItem(
            "rcat.cookie.consent.v1",
            JSON.stringify({ version: 1, analytics: accepted, decidedAt: new Date().toISOString() })
          );
        }, analytics);
        await context.route("**/*", async (route) => {
          const request = route.request();
          const url = new URL(request.url());
          const method = request.method();
          // The existing browser suite also mocks provider analytics scripts.
          // Only the accepted-consent case may request these exact script resources;
          // nothing is sent to Google/Vercel and no external code is executed.
          const providerScript =
            request.resourceType() === "script" &&
            method === "GET" &&
            ((url.origin === "https://www.googletagmanager.com" && ["/gtm.js", "/gtag/js"].includes(url.pathname)) ||
              (url.origin === "https://va.vercel-scripts.com" &&
                /^\/(?:v1\/script|v1\/speed-insights\/script|speed-insights\/script)\.js$/.test(url.pathname)) ||
              (url.origin === ORIGIN && /^\/_vercel\/(?:insights|speed-insights)\/script\.js$/.test(url.pathname)));
          if (analytics && providerScript) {
            telemetryScripts.push(url.origin + url.pathname);
            await route.fulfill({ status: 200, contentType: "application/javascript", body: "" });
            return;
          }
          if (url.origin === ORIGIN && ["GET", "HEAD"].includes(method)) {
            if (request.resourceType() === "document") documents.push(url.pathname);
            if (url.pathname.startsWith("/api/public/")) reads.push(url.pathname);
            const response = await dispatch(url.pathname + url.search, { method });
            if (response.headers.get("x-rcat-ssr-asset") === "candidate") servedAssets.add(url.pathname);
            await fulfillResponse(route, response);
            return;
          }
          // Only the explicitly opted-in browser can reach the three optional
          // analytics endpoints; forward the actual request body through workerd.
          if (
            analytics &&
            url.origin === ORIGIN &&
            method === "POST" &&
            ["/api/public/content-view", "/api/public/site-view", "/api/public/presence"].includes(url.pathname) &&
            !url.search
          ) {
            const response = await dispatch(url.pathname, {
              method,
              headers: await request.allHeaders(),
              body: request.postData()
            });
            writes.push({ path: url.pathname, status: response.status });
            await fulfillResponse(route, response);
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
          if (analytics) {
            // Witness the real application's successful response and persisted throttle.
            await page.waitForFunction(
              () => Object.keys(localStorage).some((key) => key.startsWith("rcat.cms.viewed.")),
              undefined,
              { timeout: 15_000 }
            );
            assert.deepEqual(
              writes.filter((entry) => entry.path === "/api/public/content-view"),
              [{ path: "/api/public/content-view", status: 200 }]
            );
            assert.ok(writes.every((entry) => entry.status >= 200 && entry.status < 300));
          }
          for (const asset of assets) assert.ok(servedAssets.has(asset), "browser did not load " + asset);
          assert.ok(!reads.includes("/api/public/content/published-news"), "hydration refetched fresh SSR detail");
        } else {
          assert.equal(await drawerText.count(), 0, "client-only Drawer portal present in no-JS document");
          assert.deepEqual(reads, [], "no-JS document made a browser API request");
        }
        assert.deepEqual(documents, [DETAIL_PATH], "unexpected document navigation/reload");
        if (!analytics) {
          assert.deepEqual(writes, [], "rejected analytics dispatched");
          assert.deepEqual(telemetryScripts, [], "rejected provider script loaded");
        }
        assert.deepEqual(denied, [], "unexpected browser network request (denied)");
        assert.deepEqual(errors, [], "browser console/page errors");
        console.log(
          "WORKERD_SSR_BROWSER=PASS",
          javaScriptEnabled ? (analytics ? "hydrated mobile opted-in" : "hydrated mobile") : "no JavaScript",
          "analytics writes",
          writes.length,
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
            analytics,
            writes,
            telemetryScripts,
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

// Actual browser submits synthetic credentials/MFA through the real shared handlers.
// The local fixture upstream is the sole session/capability authority. No external requests.
export async function verifyAuthenticatedCsrBrowser(dispatch) {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({
    args: ["--host-resolver-rules=MAP * ~NOTFOUND", "--disable-background-networking", "--no-proxy-server"]
  });
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });
  const denied = [];
  const errors = [];
  const calls = [];
  const documents = [];
  const allowedDocuments = new Set(["/login", "/admin", "/admin/users"]);
  const allowedApi = new Set([
    "GET /api/cms-auth/session",
    "POST /api/cms-auth/login",
    "POST /api/cms-auth/mfa/verify",
    "POST /api/cms-auth/logout",
    "GET /api/admin-proxy?path=" + encodeURIComponent("/api/admin/capabilities")
  ]);
  try {
    await context.addInitScript(() => {
      localStorage.setItem(
        "rcat.cookie.consent.v1",
        JSON.stringify({
          version: 1,
          analytics: false,
          decidedAt: new Date().toISOString()
        })
      );
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      if (message.location().url === ORIGIN + "/api/cms-auth/session" && /401/.test(message.text())) return;
      errors.push(message.text());
    });
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const method = request.method();
      const key = method + " " + url.pathname + url.search;
      if (url.origin === ORIGIN && allowedApi.has(key)) {
        const headers = await request.allHeaders();
        // Route interception can precede browser-managed Cookie attachment. Read only
        // the same-origin browser cookie jar, never manufacture or grant auth state.
        const jar = await context.cookies(ORIGIN);
        const cookie = jar.map(({ name, value }) => name + "=" + value).join("; ");
        const forwarded = {};
        for (const name of ["accept", "content-type", "origin", "user-agent", "x-rcat-csrf-token"])
          if (headers[name]) forwarded[name] = headers[name];
        if (cookie) forwarded.cookie = cookie;
        const response = await dispatch(url.pathname + url.search, {
          method,
          headers: forwarded,
          ...(method === "POST" && request.postDataBuffer() ? { body: request.postDataBuffer() } : {})
        });
        calls.push({ key, status: response.status });
        await fulfillResponse(route, response);
        return;
      }
      if (
        url.origin === ORIGIN &&
        method === "GET" &&
        ((request.resourceType() === "document" && allowedDocuments.has(url.pathname)) ||
          /^\/(?:assets|fonts)\//.test(url.pathname) ||
          ["/rcat-logo-128.png", "/mourning-ribbon.svg", "/favicon.ico"].includes(url.pathname))
      ) {
        if (request.resourceType() === "document") documents.push(url.pathname);
        await fulfillResponse(route, await dispatch(url.pathname + url.search));
        return;
      }
      denied.push(method + " " + url.origin + url.pathname);
      await route.abort("blockedbyclient");
    });
    const initial = await page.goto(ORIGIN + "/login", { waitUntil: "load" });
    assert.equal(initial?.headers()["x-rcat-csr-mode"], "candidate-private");
    await page.getByLabel("อีเมลหรือชื่อผู้ใช้").fill("fixture@example.invalid");
    await page.locator('input[autocomplete="current-password"]').fill("fixture-only");
    await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
    await page.getByLabel("รหัส 6 หลัก").waitFor({ state: "visible", timeout: 15_000 });
    const challengeJar = await context.cookies(ORIGIN);
    assert.ok(
      challengeJar.some(
        (c) => c.name === "__Host-rcat_cms_mfa_challenge" && c.httpOnly && c.secure && c.sameSite === "Strict"
      )
    );
    assert.ok(!challengeJar.some((c) => c.name === "__Host-rcat_cms_session"), "session issued before MFA");
    await page.getByLabel("รหัส 6 หลัก").fill("123456");
    await page.getByRole("button", { name: "ยืนยันและเข้าสู่ระบบ", exact: true }).click();
    await page.getByText("ไม่มีสิทธิ์เข้าถึง", { exact: true }).waitFor({ state: "visible", timeout: 15_000 });
    await page.waitForURL(ORIGIN + "/admin");
    const sessionJar = await context.cookies(ORIGIN);
    assert.ok(
      sessionJar.some((c) => c.name === "__Host-rcat_cms_session" && c.httpOnly && c.secure && c.sameSite === "Strict")
    );
    assert.ok(
      sessionJar.some((c) => c.name === "__Host-rcat_cms_csrf" && !c.httpOnly && c.secure && c.sameSite === "Strict")
    );
    assert.ok(!sessionJar.some((c) => c.name === "__Host-rcat_cms_mfa_challenge"));
    assert.equal(await page.evaluate(() => document.cookie.includes("__Host-rcat_cms_session=")), false);
    // Refresh a second forbidden page: the existing capability guard must deny without fetching user data.
    await page.goto(ORIGIN + "/admin/users", { waitUntil: "load" });
    await page.getByText("ไม่มีสิทธิ์เข้าถึง", { exact: true }).waitFor({ state: "visible", timeout: 15_000 });
    await page.getByRole("button", { name: "ออกจากระบบ", exact: true }).click();
    await page.locator(".swal2-confirm").click();
    await page.getByLabel("อีเมลหรือชื่อผู้ใช้").waitFor({ state: "visible", timeout: 15_000 });
    await page.waitForURL(ORIGIN + "/login");
    assert.equal((await context.cookies(ORIGIN)).filter((c) => c.name.startsWith("__Host-rcat_cms_")).length, 0);
    await page.goto(ORIGIN + "/admin/users", { waitUntil: "load" });
    await page.getByLabel("อีเมลหรือชื่อผู้ใช้").waitFor({ state: "visible", timeout: 15_000 });
    await page.waitForURL(ORIGIN + "/login");
    for (const [key, status] of [
      ["POST /api/cms-auth/login", 202],
      ["POST /api/cms-auth/mfa/verify", 200],
      ["POST /api/cms-auth/logout", 204]
    ]) {
      assert.deepEqual(
        calls.filter((c) => c.key === key),
        [{ key, status }],
        "expected exactly one canonical lifecycle dispatch"
      );
    }
    assert.ok(calls.some((c) => c.key === "GET /api/cms-auth/session" && c.status === 200));
    assert.ok(calls.some((c) => c.key.includes("/api/admin-proxy?") && c.status === 200));
    assert.ok(calls.some((c) => c.key === "GET /api/cms-auth/session" && c.status === 401));
    assert.deepEqual(documents, ["/login", "/admin/users", "/admin/users"]);
    assert.deepEqual(denied, []);
    assert.deepEqual(errors, []);
    console.log("WORKERD_AUTHENTICATED_BROWSER=PASS", "MFA/session/capability/logout", "lifecycle writes: 3");
  } catch (error) {
    // Only fixture method/path/status, never cookie values or credentials.
    console.error(
      "WORKERD_AUTHENTICATED_BROWSER_FAILURE",
      JSON.stringify({
        documents,
        calls,
        denied,
        errors: errors.map((message) => message.slice(0, 250))
      })
    );
    throw error;
  } finally {
    await context.close();
    await browser.close();
  }
}
