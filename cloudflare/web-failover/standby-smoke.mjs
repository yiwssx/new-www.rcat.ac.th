/* global URL, fetch, AbortSignal, document */
// Live, read-only public standby smoke. Never sends mutations to the API or D1.
// Intended for the isolated *.workers.dev standby, not www production.

import assert from "node:assert/strict";
import { assertPublicApiContract } from "./public-api-contract.mjs";
import {
  matchesStandbyReleaseSha,
  readStandbyReleaseManifest,
  standbyEntryPath,
  STANDBY_RELEASE_PATH
} from "./standby-release.mjs";

const base = process.env.STANDBY_BASE_URL?.trim() ?? "";
const browserEnabled = process.env.RUN_BROWSER_SMOKE === "true";
const root = new URL(base);
const expectedSha = process.env.STANDBY_EXPECTED_SHA;
assert.match(expectedSha || "", /^[0-9a-f]{40}$/, "STANDBY_EXPECTED_SHA must be the reviewed main commit");

if (
  root.protocol !== "https:" ||
  !/^rcat-web-standby\.[a-z0-9-]+\.workers\.dev$/.test(root.hostname) ||
  root.pathname !== "/" ||
  root.search ||
  root.hash ||
  root.username ||
  root.password
) {
  throw new Error("STANDBY_BASE_URL must identify the isolated rcat-web-standby Workers.dev origin");
}

async function request(path, options = {}) {
  const url = new URL(path, root);
  if (url.origin !== root.origin) throw new Error("Refusing cross-origin smoke request");

  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...options,
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
        headers: { Accept: "*/*", ...options.headers }
      });
      // Retry only transient upstream errors, not functional regressions.
      if (response.status < 500 || attempt === 3) return response;
      lastError = new Error(path + " returned HTTP " + response.status);
    } catch (error) {
      lastError = error;
      if (attempt === 3) break;
    }
  }
  throw lastError ?? new Error("No response from standby");
}

function status(response, expected, path) {
  assert.equal(response.status, expected, path + " returned HTTP " + response.status);
}

const health = await request("/_rcat/failover-health");
status(health, 200, "Worker health");
const healthPayload = await health.json();
assert.deepEqual(
  { status: healthPayload.status, mode: healthPayload.mode, service: healthPayload.service },
  { status: "ok", mode: "standby", service: "rcat-web-failover" }
);
console.log("PASS health and standby mode");

const releaseResponse = await request(STANDBY_RELEASE_PATH + "?sha=" + expectedSha, {
  headers: { Accept: "application/json", "Cache-Control": "no-cache" }
});
status(releaseResponse, 200, "Standby release witness");
assert.match(releaseResponse.headers.get("cache-control") ?? "", /\bno-store\b/i);
const release = await readStandbyReleaseManifest(releaseResponse);
assert.ok(matchesStandbyReleaseSha(release, expectedSha), "Live standby must serve the exact reviewed main SHA");
console.log("PASS standby exact SHA " + release.sha);

const htmlResponse = await request("/news");
status(htmlResponse, 200, "News CSR document");
assert.match(htmlResponse.headers.get("content-type") ?? "", /text\/html/i);
assert.match(htmlResponse.headers.get("x-robots-tag") ?? "", /noindex/);
const html = await htmlResponse.text();
assert.match(html, /id=["']root["']/);
assert.match(html, /noindex/i);
console.log("PASS CSR HTML, noindex and root");

const scriptPath = standbyEntryPath(html);
assert.equal(scriptPath, release.entry, "Live CSR entry must match the standby release witness");
const scriptResponse = await request(scriptPath);
status(scriptResponse, 200, "Hashed JS asset");
assert.doesNotMatch(scriptResponse.headers.get("content-type") ?? "", /text\/html/i);
assert.match(scriptResponse.headers.get("content-type") ?? "", /javascript/i);
console.log("PASS hashed JavaScript asset");

for (const path of ["/api/public/home", "/api/public/shell"]) {
  const response = await request(path, {
    headers: { Origin: root.origin, Accept: "application/json" }
  });
  status(response, 200, path);
  assert.match(response.headers.get("content-type") ?? "", /application\/json/i);
  assert.equal(response.headers.get("access-control-allow-origin"), root.origin);
  assert.equal(response.headers.get("x-rcat-failover"), "standby-public-api");
  const payload = await response.json();
  assert.equal(typeof payload.generatedAt, "string", path + " missing generatedAt");
  assertPublicApiContract(path, payload);
  console.log("PASS " + path + " (public data + CORS)");
}

// Exercise the lightweight contract through the deployed standby's existing
// binding, not the expensive legacy organization chart endpoint.
const organizationIndex = await request("/api/public/organization?view=index", {
  headers: { Origin: root.origin, Accept: "application/json" }
});
status(organizationIndex, 200, "Organization index");
assert.match(organizationIndex.headers.get("content-type") ?? "", /application\/json/i);
assert.equal(organizationIndex.headers.get("access-control-allow-origin"), root.origin);
assert.equal(organizationIndex.headers.get("x-rcat-failover"), "standby-public-api");
const index = await organizationIndex.json();
assert.ok(Array.isArray(index.items), "Expected published organization index");
assert.ok(!Object.hasOwn(index, "positions"), "Lightweight organization index must omit positions");
console.log("PASS lightweight organization index through standby");

for (const path of ["/admin", "/api/cms-auth/session", "/sitemap.xml"]) {
  const response = await request(path);
  status(response, 503, path + " must be unavailable in read-only mode");
  console.log("PASS protected " + path + " blocked");
}

const preflight = await request("/api/public/home", {
  method: "OPTIONS",
  headers: { Origin: root.origin, "Access-Control-Request-Method": "GET" }
});
status(preflight, 204, "Public API preflight");
assert.equal(preflight.headers.get("access-control-allow-origin"), root.origin);
console.log("PASS public API preflight");

if (browserEnabled) {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({ headless: true });
  try {
    for (const path of ["/", "/news"]) {
      const page = await browser.newPage({ viewport: { width: 1365, height: 850 } });
      const uncaught = [];
      page.on("pageerror", (error) => uncaught.push(error.message));
      const nav = await page.goto(new URL(path, root).href, {
        waitUntil: "domcontentloaded",
        timeout: 25_000
      });
      assert.equal(nav?.status(), 200, "Browser navigation " + path);
      // A >120-character loading/navigation shell can appear before React
      // finishes loading public content. Wait for meaningful visible site text,
      // not just the first nonempty DOM snapshot at domcontentloaded.
      await page.waitForFunction(
        () => {
          const root = document.querySelector("#root");
          // innerText excludes JSON-LD scripts and hidden loading markup.
          // textContent can falsely match the college name in schema.org SEO data.
          const text = root?.innerText?.trim() ?? "";
          return text.length > 120 && /วิทยาลัย|เกษตร|RCAT|ข่าว/i.test(text);
        },
        null,
        { timeout: 25_000 }
      );
      const body = (await page.locator("#root").innerText()).trim();
      assert.match(body, /วิทยาลัย|เกษตร|RCAT|ข่าว/i, "Expected public site text after hydration");
      assert.deepEqual(uncaught, [], "Browser page errors on " + path);
      await page.close();
      console.log("PASS browser hydration " + path + " (" + body.length + " chars)");
    }
  } finally {
    await browser.close();
  }
}

console.log("RCAT read-only standby smoke: ALL PASS");
