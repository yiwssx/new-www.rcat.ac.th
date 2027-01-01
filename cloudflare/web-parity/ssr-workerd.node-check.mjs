// F3b: exercise the built React renderer in local workerd, never a deployed Worker.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import os from "node:os";
import { test } from "node:test";
import { publicSsrFixtureResponse } from "../../src/test/fixtures/publicSsrFixtures.ts";
import {
  verifyAuthenticatedCsrBrowser,
  verifyPrivateCsrBrowser,
  verifyWorkerdBrowser
} from "./ssr-workerd-browser-check.mjs";
import { handlePrivateCsrCandidate, isPrivateCsrCandidatePath } from "./private-csr-candidate.mjs";
import vercel from "../../vercel.json" with { type: "json" };
import gatewayConfig from "./wrangler.live-gateway.json" with { type: "json" };
import candidateConfig from "./wrangler.candidate.json" with { type: "json" };
import {
  CANONICAL_API_ORIGIN,
  makeParityBindingRequest,
  INGRESS_SECRET_HEADER,
  INGRESS_IP_HEADER
} from "./production-boundary.mjs";

const COMPATIBILITY_DATE = "2026-10-29"; // Match the existing standby date; test nodejs_compat explicitly.
const COMPATIBILITY_FLAGS = ["nodejs_compat"];
const ORIGIN = "https://www.rcat.ac.th";
const ENTRY = "ssr-workerd-entry.js";
const INGRESS_SECRET = "fixture-ingress-not-real".repeat(2);
const VITE_DIRECTORY = path.resolve("server-build/parity-candidate");

function runOffline(args) {
  // ASVS 1.2.2: fixed argv, no shell interpolation. Dry-run only, no account, routes or remote bindings.
  const env = {
    ...process.env,
    CLOUDFLARE_SEND_METRICS: "false",
    CLOUDFLARE_CF_FETCH_ENABLED: "false",
    VITE_CLOUDFLARE_PUBLIC_API_URL: "https://fixture-only.invalid"
  };
  delete env.CLOUDFLARE_API_TOKEN;
  delete env.CLOUDFLARE_API_KEY;
  delete env.CF_API_TOKEN;
  delete env.CF_API_KEY;
  execFileSync("pnpm", ["exec", ...args], { env, stdio: "inherit", timeout: 180_000 });
}

function buildCandidate(directory) {
  const viteDir = VITE_DIRECTORY;
  const bundleDir = path.join(directory, "bundle");
  runOffline(["vite", "build", "--ssr", "cloudflare/web-parity/ssr-workerd-entry.ts", "--outDir", viteDir]);
  assert.ok(statSync(path.join(viteDir, ENTRY)).size > 0);
  // Inspect and dry-run the actual checked-in release config, not a separate
  // fixture config. No account, route, secrets or remote deployment.
  assert.equal(candidateConfig.workers_dev, false);
  assert.equal(candidateConfig.preview_urls, false);
  assert.deepEqual(candidateConfig.routes, []);
  assert.deepEqual(candidateConfig.services, [
    { binding: "PUBLIC_API", service: "rcat-public-api-preview" },
    { binding: "CANONICAL_API", service: "rcat-public-api-preview" }
  ]);
  assert.equal(candidateConfig.assets.not_found_handling, "none");
  assert.equal(candidateConfig.assets.run_worker_first, true);
  runOffline([
    "wrangler",
    "deploy",
    "--config",
    "cloudflare/web-parity/wrangler.candidate.json",
    "--dry-run",
    "--outdir",
    bundleDir
  ]);
  return { modules: collectBundleModules(bundleDir), modulesRoot: bundleDir };
}

// Wrangler 4.153 / Miniflare 5's adapter does not implement v4 modulesRules or
// transitive discovery. Supply the actual dry-run output as an explicit ESModule
// manifest with the entry first. Reject unknown module types instead of
// silently omitting executable files or widening the module resolution root.
function collectBundleModules(root, entry = ENTRY) {
  const paths = [];
  function walk(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(file);
      } else {
        assert.ok(entry.isFile(), "unexpected non-file in Wrangler bundle: " + file);
        if (entry.name.endsWith(".map") || (directory === root && entry.name === "README.md")) continue;
        assert.match(entry.name, /\.(?:js|mjs)$/, "unexpected Wrangler bundle module type: " + file);
        paths.push(file);
      }
    }
  }
  walk(root);
  const main = path.join(root, entry);
  assert.ok(paths.includes(main), "missing Wrangler bundle entry");
  assert.ok(statSync(main).size > 0, "empty Wrangler bundle entry");
  return [main, ...paths.filter((file) => file !== main).sort()].map((file) => ({
    type: "ESModule",
    path: file
  }));
}

test("explicit Wrangler bundle manifest preserves entry and chunks and rejects unknown modules", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "rcat-ssr-modules-"));
  try {
    mkdirSync(path.join(root, "chunk"));
    writeFileSync(path.join(root, ENTRY), 'export { default } from "./chunk/dependency.js";');
    writeFileSync(path.join(root, "chunk/dependency.js"), "export default {};");
    writeFileSync(path.join(root, ENTRY + ".map"), "{}");
    writeFileSync(path.join(root, "README.md"), "Wrangler dry-run output");
    assert.deepEqual(collectBundleModules(root), [
      { type: "ESModule", path: path.join(root, ENTRY) },
      { type: "ESModule", path: path.join(root, "chunk/dependency.js") }
    ]);
    writeFileSync(path.join(root, "unclassified.bin"), "unknown");
    assert.throws(() => collectBundleModules(root), /unexpected Wrangler bundle module type/);
    rmSync(path.join(root, "unclassified.bin"));
    symlinkSync(path.join(root, ENTRY), path.join(root, "linked.js"));
    assert.throws(() => collectBundleModules(root), /unexpected non-file/);
    rmSync(path.join(root, "linked.js"));
    rmSync(path.join(root, ENTRY));
    assert.throws(() => collectBundleModules(root), /missing Wrangler bundle entry/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("private CSR shell derives existing Vercel routes and fails closed without asset fallback", async () => {
  const calls = [];
  const assetHtml = '<!doctype html><html><div id="root"></div></html>';
  const env = {
    ASSETS: {
      async fetch(request) {
        calls.push(request);
        return new Response(request.method === "HEAD" ? null : assetHtml, {
          headers: {
            "Content-Type": "text/html",
            "Cache-Control": "public, max-age=3600",
            "CDN-Cache-Control": "public",
            "Set-Cookie": "never-forward=fixture"
          }
        });
      }
    }
  };
  for (const pathname of ["/login", "/activate-account", "/reset-password", "/admin", "/admin/content/edit-123"]) {
    assert.equal(isPrivateCsrCandidatePath(pathname), true);
    const response = await handlePrivateCsrCandidate(
      new Request(ORIGIN + pathname + "?fixture=query", {
        headers: { Cookie: "fixture", Authorization: "Bearer fixture", "X-Forwarded-Host": "attacker.invalid" }
      }),
      env
    );
    assert.equal(response.status, 200);
    assert.equal(await response.text(), assetHtml);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.equal(response.headers.has("set-cookie"), false);
    assert.equal(response.headers.has("cdn-cache-control"), false);
    for (const { key, value } of vercel.headers.find(({ source }) => source === "/(.*)").headers)
      assert.equal(response.headers.get(key), value);
  }
  const head = await handlePrivateCsrCandidate(new Request(ORIGIN + "/login", { method: "HEAD" }), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal(calls.length, 6);
  for (const request of calls) {
    assert.equal(request.url, ORIGIN + "/index.html");
    assert.deepEqual([...request.headers], []);
  }
  for (const path of [
    "/",
    "/adminish",
    "/%61dmin",
    "/admin/%2Ffoo",
    "/api/admin-proxy",
    "/csr.html",
    "/login?_rcatPath=/admin"
  ]) {
    const response = await handlePrivateCsrCandidate(new Request(ORIGIN + path), env);
    assert.equal(response.status, 404, path);
  }
  assert.equal((await handlePrivateCsrCandidate(new Request("https://attacker.invalid/login"), env)).status, 404);
  const post = await handlePrivateCsrCandidate(new Request(ORIGIN + "/admin", { method: "POST" }), env);
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
  assert.equal(calls.length, 6, "invalid requests fetched the shell");
  assert.equal((await handlePrivateCsrCandidate(new Request(ORIGIN + "/login"), {})).status, 503);
  for (const response of [
    new Response(null, { status: 404 }),
    new Response(null, { status: 307, headers: { Location: "https://attacker.invalid" } }),
    new Response("unexpected", { headers: { "Content-Type": "application/json" } })
  ]) {
    const failed = await handlePrivateCsrCandidate(new Request(ORIGIN + "/login"), {
      ASSETS: { fetch: async () => response }
    });
    assert.equal(failed.status, 503);
    assert.equal(failed.headers.get("location"), null);
    assert.equal(failed.headers.get("cache-control"), "no-store");
    assert.equal(await failed.text(), "");
  }
});

function clientAssets() {
  const manifest = JSON.parse(readFileSync("dist/.vite/manifest.json", "utf8"));
  const entry = manifest["index.html"] ?? Object.values(manifest).find((chunk) => chunk.isEntry);
  assert.ok(entry?.file && entry.css?.length, "missing built client entry or stylesheet");
  const files = [entry.file, ...entry.css];
  for (const file of files) {
    // ASVS 2.2.1: only validated build-manifest asset paths may be resolved on disk.
    assert.match(file, /^assets\/[\w.-]+-[\w-]+\.(?:js|css)$/);
    assert.ok(statSync(path.resolve("dist", file)).size > 0, "empty or missing client asset");
  }
  return files.map((file) => "/" + file);
}

test(
  "actual workerd public SSR, production asset references and isolated service binding",
  { timeout: 300_000 },
  async () => {
    const assets = clientAssets();
    mkdirSync("server-build", { recursive: true });
    const directory = mkdtempSync(path.resolve("server-build", "failover-ssr-"));
    let mf;
    const approvedExternalCalls = [];
    // ASVS 4.2.1: compare URL-parsed origins as exact set members, not substrings.
    const approvedFixtureOrigins = new Set([
      "https://script.google.com",
      "https://script.googleusercontent.com",
      "https://api.github.com"
    ]);
    const apiCalls = [];
    const analyticsCalls = [];
    let failAnalytics = false;
    let fixtureContentRevision = "";
    let oversizedContent = false;
    const outboundCalls = [];
    const protectedCalls = [];
    let failProtectedWrite = false;
    let redirectProtectedWrite = false;
    let cmsWriteMode = "conflict";
    let cmsRevision = 7;
    const cmsAudit = [];
    let allowMediaWrite = false;
    const bridgeWrites = [];
    const attachment = {
      fileName: "fixture.pdf",
      mimeType: "application/pdf",
      data: Buffer.from("%PDF-1.4\nfixture").toString("base64")
    };
    let browserAuthScenario = false;
    let browserSessionActive = false;
    let browserChallengeActive = false;
    const challenge = "m".repeat(43);
    const session = "s".repeat(43);
    const csrf = "c".repeat(43);
    const cookie = "__Host-rcat_cms_session=" + session + "; __Host-rcat_cms_csrf=" + csrf;
    const now = new Date().toISOString();
    const user = {
      id: "fixture",
      email: "fixture@example.invalid",
      username: null,
      name: "Fixture",
      role: "editor",
      isRoot: false,
      sessionId: "fixture-session",
      sessionVersion: 1,
      reauthenticatedAt: now,
      mfaVerifiedAt: now
    };
    try {
      const bundle = buildCandidate(directory);
      // Use the locked Wrangler runtime dependency, not a separately installed or drifting workerd version.
      const require = createRequire(import.meta.url);
      const wranglerRequire = createRequire(require.resolve("wrangler"));
      const { Miniflare, convertV4MiniflareOptions, Response: LocalResponse } = wranglerRequire("miniflare");
      // Wrangler 4.153 locks Miniflare 5 beta; use its own v4-to-v5 schema adapter.
      assert.equal(typeof convertV4MiniflareOptions, "function", "expected locked Miniflare v5 converter");
      const protectedFixture = async (request) => {
        const url = new URL(request.url);
        protectedCalls.push({ origin: url.origin, path: url.pathname, method: request.method });
        if (url.origin === CANONICAL_API_ORIGIN) {
          assert.equal(request.headers.get("x-rcat-cms-auth-proxy-secret"), "fixture-secret-not-real".repeat(2));
          assert.equal(request.headers.get("x-rcat-cms-client-ip"), "192.0.2.17");
          assert.equal(request.headers.get("cookie"), null);
          if (url.pathname === "/api/internal/cms-auth/login") {
            assert.equal(request.method, "POST");
            if (browserAuthScenario) {
              assert.deepEqual(await request.json(), {
                identifier: "fixture@example.invalid",
                password: "fixture-only"
              });
              browserChallengeActive = true;
              return LocalResponse.json(
                { mfaRequired: true, enrollmentRequired: false },
                {
                  status: 202,
                  headers: { "X-RCAT-CMS-New-MFA-Challenge-Token": challenge }
                }
              );
            }
            return LocalResponse.json(
              { user },
              { headers: { "X-RCAT-CMS-New-Session-Token": session, "X-RCAT-CMS-New-CSRF-Token": csrf } }
            );
          }
          if (url.pathname === "/api/internal/cms-auth/mfa/verify") {
            assert.ok(browserAuthScenario && browserChallengeActive && !browserSessionActive);
            assert.equal(request.headers.get("x-rcat-cms-mfa-challenge-token"), challenge);
            assert.deepEqual(await request.json(), { totpCode: "123456" });
            browserChallengeActive = false;
            browserSessionActive = true;
            return LocalResponse.json(
              { user },
              {
                headers: {
                  "X-RCAT-CMS-New-Session-Token": session,
                  "X-RCAT-CMS-New-CSRF-Token": csrf
                }
              }
            );
          }
          assert.equal(request.headers.get("x-rcat-cms-session-token"), session);
          if (browserAuthScenario && !browserSessionActive)
            return LocalResponse.json({ error: "CMS session is invalid or expired" }, { status: 401 });
          if (url.pathname === "/api/internal/cms-auth/session") return LocalResponse.json({ user });
          if (url.pathname === "/api/internal/cms-auth/logout") {
            assert.equal(request.method, "POST");
            assert.equal(request.headers.get("x-rcat-cms-csrf-token"), csrf);
            assert.ok(browserAuthScenario && browserSessionActive);
            browserSessionActive = false;
            return new LocalResponse(null, { status: 204 });
          }
          if (url.pathname === "/api/admin/backup/download") {
            assert.equal(request.method, "GET");
            let sent = 0;
            return new LocalResponse(
              new ReadableStream({
                pull(controller) {
                  if (sent === 160) controller.close();
                  else controller.enqueue(new Uint8Array(64 * 1024).fill(++sent % 256));
                }
              }),
              {
                headers: {
                  "Content-Type": "application/json; charset=utf-8",
                  "Content-Disposition": 'attachment; filename="rcat-d1-backup-production-2026-11-29.json"'
                }
              }
            );
          }
          if (url.pathname === "/api/admin/audit-log") return LocalResponse.json({ items: cmsAudit });
          if (url.pathname === "/api/admin/content/fixture") {
            if (request.method === "GET") return LocalResponse.json({ item: { id: "fixture", revision: cmsRevision } });
            assert.equal(request.method, "PATCH");
            assert.equal(request.headers.get("x-rcat-cms-csrf-token"), csrf);
            const expectedRevision = Number(request.headers.get("x-rcat-expected-revision"));
            if (cmsWriteMode !== "conflict") {
              if (expectedRevision !== cmsRevision)
                return LocalResponse.json({ error: "revision conflict" }, { status: 409 });
              const payload = await request.json();
              const requestId = request.headers.get("x-rcat-request-id");
              assert.match(requestId, /^[0-9a-f-]{36}$/);
              cmsAudit.push({ requestId, revision: ++cmsRevision, title: payload.title });
              if (cmsWriteMode === "lost")
                return LocalResponse.json({ error: "synthetic committed outcome lost" }, { status: 502 });
              return LocalResponse.json({ item: { id: "fixture", revision: cmsRevision, title: payload.title } });
            }
            assert.equal(expectedRevision, 7);
            if (redirectProtectedWrite)
              return new LocalResponse(null, {
                status: 307,
                headers: { Location: "https://attacker.invalid/collect" }
              });
            if (failProtectedWrite)
              return LocalResponse.json({ error: "synthetic write outcome unavailable" }, { status: 502 });
            return LocalResponse.json({ error: "revision conflict" }, { status: 409 });
          }
          if (url.pathname === "/api/admin/capabilities")
            return LocalResponse.json({ role: "editor", capabilities: ["media.read"] });
          if (url.pathname === "/api/admin/media-bridge-authorization")
            return allowMediaWrite
              ? new LocalResponse(null, { status: 204 })
              : LocalResponse.json({ error: "reauthentication required", assurance: "mfa" }, { status: 428 });
          if (url.pathname === "/api/admin/runtime-incidents") return LocalResponse.json({ items: [] });
        }
        if (url.origin === "https://script.google.com") {
          assert.equal(request.method, "POST");
          assert.match(request.headers.get("content-type") || "", /^text\/plain/);
          const payload = await request.json();
          let resource;
          if (url.pathname === "/macros/s/fixture-media/exec") {
            assert.equal(payload.appsScriptBridgeToken, "fixture-bridge-token");
            assert.equal(payload.authToken, undefined);
            resource = url.searchParams.get("resource");
            assert.ok(
              ["media-delete", "media-upload-start", "media-upload-chunk", "media-upload-status"].includes(resource)
            );
          } else {
            assert.equal(url.pathname, "/macros/s/fixture-complaint/exec");
            assert.deepEqual(payload.files, [attachment]);
            assert.equal(payload.appsScriptBridgeToken, undefined);
            resource = "complaint";
          }
          bridgeWrites.push(resource);
          return new LocalResponse(null, {
            status: 302,
            headers: { Location: "https://script.googleusercontent.com/macros/echo?fixture=" + resource }
          });
        }
        if (url.origin === "https://script.googleusercontent.com") {
          assert.equal(url.pathname, "/macros/echo");
          assert.equal(request.method, "GET");
          assert.equal(await request.text(), "");
          assert.equal(request.headers.get("cookie"), null);
          assert.equal(request.headers.get("authorization"), null);
          assert.equal(request.headers.get("content-type"), null);
          return LocalResponse.json({
            ok: true,
            message: "fixture only",
            resource: url.searchParams.get("fixture")
          });
        }
        if (url.origin === "https://api.github.com") return LocalResponse.json({});
        assert.fail("Unexpected protected fixture upstream: " + url.origin + url.pathname);
      };
      mf = new Miniflare(
        convertV4MiniflareOptions({
          name: "ssr-runtime-test",
          unsafeRegisterWorker: false,
          host: "127.0.0.1",
          port: 0,
          cf: false,
          ...bundle,
          compatibilityDate: COMPATIBILITY_DATE,
          compatibilityFlags: COMPATIBILITY_FLAGS,
          cacheAPI: false,
          bindings: {
            PARITY_INGRESS_SECRET: INGRESS_SECRET,
            CMS_AUTH_PROXY_SECRET: "fixture-secret-not-real".repeat(2),
            GOOGLE_APPS_SCRIPT_URL: "https://script.google.com/macros/s/fixture-media/exec",
            APPS_SCRIPT_BRIDGE_TOKEN: "fixture-bridge-token",
            COMPLAINT_API_URI: "https://script.google.com/macros/s/fixture-complaint/exec"
          },
          assets: {
            directory: path.resolve("dist"),
            binding: "ASSETS",
            run_worker_first: true,
            assetConfig: { html_handling: "none", not_found_handling: "none" },
            routerConfig: { has_user_worker: true }
          },
          // Actual workerd dispatch to a fixture-backed service binding; no production storage is bound.
          serviceBindings: {
            CANONICAL_API(request) {
              assert.equal(new URL(request.url).origin, CANONICAL_API_ORIGIN);
              return protectedFixture(request);
            },
            async PUBLIC_API(request) {
              const url = new URL(request.url);
              apiCalls.push(url.pathname);
              assert.equal(url.origin, "https://rcat-public-api-preview.rcat-digital.workers.dev");
              assert.equal(request.headers.get("accept"), "application/json");
              for (const name of ["authorization", "cookie", "x-forwarded-host"]) {
                assert.equal(request.headers.get(name), null, "caller credentials/forwarding data crossed binding");
              }
              if (request.method === "POST") {
                assert.equal(request.headers.get("origin"), ORIGIN);
                assert.equal(request.headers.get("cf-connecting-ip"), "192.0.2.17");
                assert.match(request.headers.get("content-type") || "", /^application\/json/);
                const body = await request.json();
                analyticsCalls.push({ path: url.pathname, body });
                if (failAnalytics)
                  return new LocalResponse(null, {
                    status: 307,
                    headers: { Location: "https://attacker.invalid/collect" }
                  });
                if (url.pathname === "/api/public/content-view") {
                  assert.equal(body.slug, "published-news");
                  return LocalResponse.json({
                    id: "content-published",
                    slug: body.slug,
                    viewCount: 12,
                    lastViewedAt: now
                  });
                }
                if (url.pathname === "/api/public/runtime-incident")
                  return LocalResponse.json({ accepted: true }, { status: 202 });
                if (url.pathname === "/api/public/site-view" || url.pathname === "/api/public/presence")
                  return LocalResponse.json(
                    { recorded: true, day: "2026-11-29", onlineUsers: 1 },
                    { status: url.pathname.endsWith("site-view") ? 201 : 200 }
                  );
                assert.fail("Unexpected public write: " + url.pathname);
              }
              assert.equal(request.method, "GET");
              if (url.pathname === "/api/public/visitor-stats") {
                return LocalResponse.json({
                  enabled: false,
                  usersToday: 0,
                  usersYesterday: 0,
                  usersThisMonth: 0,
                  usersThisYear: 0,
                  totalUsers: 0,
                  totalViews: 0,
                  onlineUsers: 0,
                  updatedAt: now
                });
              }
              if (url.pathname === "/api/public/content/renamed-news") {
                return new LocalResponse(null, {
                  status: 308,
                  headers: { Location: "/api/public/content/published-news" }
                });
              }
              if (url.pathname === "/api/public/content/unavailable-news") {
                return LocalResponse.json({ error: "fixture unavailable" }, { status: 503 });
              }
              let response;
              if (url.pathname === "/api/public/content" && url.searchParams.has("kind")) {
                const kind = url.searchParams.get("kind");
                response = Response.json(
                  kind === "announcements"
                    ? {
                        items: [{ slug: "fixture-announcement", status: "published" }],
                        pageItems: [],
                        pageItemsPagination: { page: 1, totalPages: 1 }
                      }
                    : {
                        items: [
                          { slug: kind + "-fixture", status: "published" },
                          { slug: "fixture-draft", status: "draft" }
                        ]
                      }
                );
              } else if (url.pathname === "/api/public/organization" && url.searchParams.get("view") === "index") {
                response = Response.json({ items: [{ slug: "ฝ่ายวิชาการ" }] });
              } else response = publicSsrFixtureResponse(url);
              if (
                url.pathname === "/api/public/content/published-news" &&
                (fixtureContentRevision || oversizedContent)
              ) {
                const payload = await response.json();
                payload.item.body = oversizedContent
                  ? "sample fixture paragraph ".repeat(55_000)
                  : fixtureContentRevision;
                response = Response.json(payload);
              }
              return new LocalResponse(await response.arrayBuffer(), {
                status: response.status,
                headers: Object.fromEntries(response.headers)
              });
            }
          },
          // ASVS 4.2.1: all unbound egress is intercepted and denied, never forwarded.
          outboundService(request) {
            const origin = new URL(request.url).origin;
            // Real production egress policy is exercised; only explicit fixture
            // origins receive local responses. All unknown network calls fail.
            if (approvedFixtureOrigins.has(origin)) {
              approvedExternalCalls.push(origin);
              return protectedFixture(request);
            }
            outboundCalls.push(origin);
            return new LocalResponse(null, { status: 502 });
          }
        })
      );
      // Direct unauthenticated requests and caller-forged peer metadata must fail
      // before the real candidate can touch either bound service or outbound.
      for (const headers of [
        {},
        { [INGRESS_SECRET_HEADER]: "attacker".repeat(6), [INGRESS_IP_HEADER]: "192.0.2.17" },
        { [INGRESS_SECRET_HEADER]: INGRESS_SECRET, [INGRESS_IP_HEADER]: "2a06:98c0:3600::103" }
      ]) {
        const denied = await mf.dispatchFetch(ORIGIN + "/api/public/site-view", {
          method: "POST",
          headers,
          body: "{}"
        });
        assert.equal(denied.status, 404);
      }
      assert.equal(apiCalls.length, 0);
      assert.equal(protectedCalls.length, 0);
      console.log("WORKERD_PRODUCTION_INGRESS=PASS", "direct/forged/cross-zone requests denied");
      const dispatch = (pathname, init = {}) => {
        const original = new Request(ORIGIN + pathname, { redirect: "manual", ...init });
        const forwarded = makeParityBindingRequest(original, INGRESS_SECRET, "192.0.2.17");
        return mf.dispatchFetch(original.url, {
          ...init,
          redirect: "manual",
          headers: Object.fromEntries(forwarded.headers)
        });
      };
      const nonces = new Set();
      const assertDocument = async (pathname, witness, measure = true) => {
        const before = apiCalls.length;
        const response = await dispatch(pathname, {
          headers: {
            Cookie: "request-secret-smoke",
            Authorization: "Bearer request-secret-smoke",
            "X-Forwarded-Host": "attacker.invalid"
          }
        });
        assert.equal(response.status, 200, pathname);
        const html = await response.text();
        assert.ok(html.startsWith("<!DOCTYPE html>"), pathname);
        assert.ok(html.includes(witness), "missing fixture content: " + pathname);
        if (pathname === "/complaint") {
          assert.equal(response.headers.get("x-robots-tag"), "noindex, follow");
          assert.match(html, /<meta\b(?=[^>]*\bname="robots")(?=[^>]*\bcontent="noindex,\s*follow")[^>]*>/);
        }
        assert.ok(html.includes(ORIGIN + pathname), "missing canonical URL: " + pathname);
        assert.ok(html.includes('data-rcat-client-entry="true"'));
        assert.ok(html.includes('data-rcat-client-stylesheet="true"'));
        for (const asset of assets) assert.ok(html.includes(asset), "missing manifest asset reference: " + asset);
        const nonce = html.match(/nonce="([^"]+)"/)?.[1];
        assert.match(nonce ?? "", /^[A-Za-z0-9_-]{32}$/);
        assert.ok(response.headers.get("content-security-policy")?.includes("'nonce-" + nonce + "'"));
        assert.ok(!nonces.has(nonce), "nonce reused across requests");
        nonces.add(nonce);
        assert.equal(response.headers.get("x-rcat-ssr-mode"), "candidate");
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal(response.headers.has("set-cookie"), false);
        assert.ok(!html.includes("request-secret-smoke") && !html.includes("attacker.invalid"), "caller header leaked");
        const bytes = Buffer.byteLength(html, "utf8");
        assert.ok(bytes <= 2 * 1024 * 1024, "candidate final document byte budget");
        for (const header of [
          "cdn-cache-control",
          "cloudflare-cdn-cache-control",
          "vercel-cdn-cache-control",
          "surrogate-control"
        ])
          assert.equal(response.headers.has(header), false);
        if (measure) {
          const reads = apiCalls.slice(before);
          assert.ok(reads.length > 0 && reads.length <= 16, "fixture read budget");
          if (pathname.startsWith("/content/")) assert.ok(!reads.includes("/api/public/home"));
          console.log("WORKERD_SSR_DOCUMENT", pathname, bytes, "bytes", reads.length, "reads (sequential)");
        }
        return bytes;
      };

      // Serial measurements are evidence for fixture read counts, not production D1/CPU quotas.
      await assertDocument("/", "RCAT");
      const detailBytes = await assertDocument("/content/published-news", "เนื้อหาที่ crawler ต้องเห็นโดยไม่ใช้ JavaScript");
      assert.ok(detailBytes <= 192 * 1024, "existing representative SSR detail document budget");
      await assertDocument("/organization/rcat-2569-business", "แผนกวิชาบริหารธุรกิจ");
      const largeOrganizationBytes = await assertDocument(
        "/organization/fixture-large-division",
        "บุคลากรสังเคราะห์ 222-1"
      );
      // Prior matched large-division SSR was ~1.6 MB. The selected scope and
      // hydrated data remain complete; the chart previews bound initial HTML.
      assert.ok(largeOrganizationBytes <= 768 * 1024, "large organization progressive SSR response budget");
      await assertDocument("/privacy-policy", "ประกาศเกี่ยวกับความเป็นส่วนตัวในการใช้เว็บไซต์");
      await assertDocument("/complaint", "แบบฟอร์มแจ้งเรื่องร้องเรียน");
      const complaintHead = await dispatch("/complaint", { method: "HEAD" });
      assert.equal(complaintHead.status, 200);
      assert.match(complaintHead.headers.get("x-robots-tag") || "", /noindex/);
      assert.equal(await complaintHead.text(), "");

      // Repeat the exact URL after a fixture edit: no shared HTML cache, fresh content and CSP nonce.
      fixtureContentRevision = "candidate revision witness — updated content";
      await assertDocument("/content/published-news", fixtureContentRevision);
      fixtureContentRevision = "";
      await assertDocument("/content/published-news", "เนื้อหาที่ crawler ต้องเห็นโดยไม่ใช้ JavaScript");
      // A valid input snapshot within the transport byte cap can still inflate during rendering/dehydration.
      oversizedContent = true;
      const oversized = await dispatch("/content/published-news");
      oversizedContent = false;
      assert.equal(oversized.status, 503, "oversized SSR HTML must fail closed");
      assert.equal(oversized.headers.get("cache-control"), "no-store");
      assert.equal(oversized.headers.get("x-robots-tag"), "noindex, nofollow");
      await oversized.text();
      await assertDocument("/content/published-news", "เนื้อหาที่ crawler ต้องเห็นโดยไม่ใช้ JavaScript");
      const legacy = await dispatch("/published-news");
      assert.equal(legacy.status, 301);
      assert.equal(legacy.headers.get("location"), "/content/published-news");
      // A real workerd-bound published alias must never become an SSR 503.
      for (const pathname of ["/renamed-news", "/content/renamed-news"]) {
        const beforeAlias = apiCalls.length;
        const renamed = await dispatch(pathname);
        assert.equal(renamed.status, 301);
        assert.equal(new URL(renamed.headers.get("location"), ORIGIN).pathname, "/content/published-news");
        assert.equal(renamed.headers.get("cache-control"), "no-store");
        const reads = apiCalls.slice(beforeAlias);
        assert.equal(reads.filter((path) => path === "/api/public/content/renamed-news").length, 1);
        assert.equal(reads.filter((path) => path === "/api/public/content/published-news").length, 1);
      }
      const aliasApi = await dispatch("/api/public/content/renamed-news");
      assert.equal(aliasApi.status, 200);
      assert.equal((await aliasApi.json()).item.slug, "published-news");

      const missing = await dispatch("/organization/draft-unit");
      assert.equal(missing.status, 404);
      assert.equal(missing.headers.get("x-robots-tag"), "noindex, nofollow");
      await missing.text();
      const search = await dispatch("/search?q=rice");
      assert.equal(search.status, 200);
      assert.equal(search.headers.get("x-robots-tag"), "noindex, follow");
      await search.text();
      const head = await dispatch("/content/published-news", { method: "HEAD" });
      assert.equal(head.status, 200);
      assert.equal(await head.text(), "");

      const beforeProtected = apiCalls.length;
      for (const pathname of [
        "/admin/%2Fprivate",
        "/%61dmin",
        "/api/ssr?_rcatPath=/news",
        "/news?_rcatPath=/admin",
        "/content/%2Fadmin"
      ]) {
        const response = await dispatch(pathname);
        assert.equal(response.status, 404, pathname);
        assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
        await response.text();
      }
      const post = await dispatch("/news", { method: "POST" });
      assert.equal(post.status, 405);
      assert.equal(post.headers.get("allow"), "GET, HEAD");
      assert.equal(apiCalls.length, beforeProtected);

      const unavailable = await dispatch("/content/unavailable-news");
      assert.equal(unavailable.status, 503);
      assert.equal(unavailable.headers.get("cache-control"), "no-store");
      assert.equal(unavailable.headers.get("x-robots-tag"), "noindex, nofollow");
      await unavailable.text();

      // Overlap real isolate requests and verify each complete page plus distinct CSP nonces.
      await Promise.all([
        assertDocument("/content/published-news", "เนื้อหาที่ crawler ต้องเห็นโดยไม่ใช้ JavaScript", false),
        assertDocument("/organization/rcat-2569-business", "แผนกวิชาบริหารธุรกิจ", false)
      ]);
      // Workerd itself must serve the exact client build bytes, never the CSR HTML fallback.
      for (const asset of assets) {
        const response = await dispatch(asset);
        assert.equal(response.status, 200, asset);
        assert.equal(response.headers.get("x-rcat-ssr-asset"), "candidate");
        assert.match(response.headers.get("content-type") || "", asset.endsWith(".js") ? /javascript/i : /text\/css/i);
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), readFileSync(path.resolve("dist", asset.slice(1))));
        const headAsset = await dispatch(asset, { method: "HEAD" });
        assert.equal(headAsset.status, 200);
        assert.equal(await headAsset.text(), "");
      }
      // CI builds the exact source marker before launching this actual Workerd gate.
      if (process.env.GITHUB_ACTIONS === "true") {
        const marker = await dispatch("/assets/rcat-parity-release.json");
        assert.equal(marker.status, 200);
        assert.equal(marker.headers.get("cache-control"), "no-store");
        assert.equal(marker.headers.get("x-rcat-ssr-asset"), "candidate");
        const expected = JSON.parse(readFileSync("dist/assets/rcat-parity-release.json", "utf8"));
        assert.equal(expected.sha, process.env.GITHUB_SHA);
        assert.match(expected.runtimeFingerprint, /^[a-f0-9]{64}$/);
        assert.deepEqual(await marker.json(), expected);
      }
      const missingAsset = await dispatch("/assets/not-a-real-build-asset.js");
      assert.equal(missingAsset.status, 404);
      assert.equal(await missingAsset.text(), "");
      assert.equal((await dispatch("/assets/not-a-real-build-asset.js", { method: "POST" })).status, 405);
      // Private routes use the exact standalone CSR build, never SSR or an authenticated payload.
      const readsBeforeShell = apiCalls.length;
      const protectedBeforeShell = protectedCalls.length;
      const shell = readFileSync("dist/index.html");
      for (const pathname of ["/login", "/activate-account", "/reset-password", "/admin", "/admin/content"]) {
        const response = await dispatch(pathname + "?fixture=query", {
          headers: { Cookie: cookie, Authorization: "Bearer ignored", "X-Forwarded-Host": "attacker.invalid" }
        });
        assert.equal(response.status, 200, pathname);
        assert.equal(response.headers.get("x-rcat-csr-mode"), "candidate-private");
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
        assert.equal(response.headers.has("set-cookie"), false);
        assert.equal(response.headers.has("x-rcat-ssr-mode"), false);
        for (const { key, value } of vercel.headers.find(({ source }) => source === "/(.*)").headers)
          assert.equal(response.headers.get(key), value);
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), shell);
        const head = await dispatch(pathname, { method: "HEAD" });
        assert.equal(head.status, 200);
        assert.equal(await head.text(), "");
        assert.equal((await dispatch(pathname, { method: "POST" })).status, 405);
      }
      assert.equal((await dispatch("/login?_rcatCmsRoute=login")).status, 404);
      assert.equal(apiCalls.length, readsBeforeShell, "private CSR requested public structured data");
      assert.equal(protectedCalls.length, protectedBeforeShell, "private CSR performed server-side authentication");
      console.log("WORKERD_PRIVATE_CSR=PASS", "exact shell bytes:", shell.length);
      // Browser check reuses the same Workerd runtime and actual assets binding.
      const publicCallBefore = analyticsCalls.length;
      await verifyWorkerdBrowser(dispatch, assets);
      assert.equal(
        analyticsCalls.slice(publicCallBefore).filter((call) => call.path === "/api/public/content-view").length,
        1
      );
      await verifyPrivateCsrBrowser(dispatch, assets);

      // Every public write route is dispatched through the same canonical binding.
      const read = await dispatch("/api/public/content/published-news", {
        headers: { Cookie: "private", Authorization: "Bearer ignored" }
      });
      assert.equal(read.status, 200);
      assert.equal((await read.json()).item.slug, "published-news");
      assert.equal(read.headers.get("cache-control"), "no-store");
      const readHead = await dispatch("/api/public/content/published-news", { method: "HEAD" });
      assert.equal(readHead.status, 200);
      assert.equal(await readHead.text(), "");
      const analyticsHeaders = {
        "Content-Type": "application/json",
        Origin: ORIGIN,
        Cookie: "private",
        "X-Forwarded-For": "203.0.113.55"
      };
      const analyticsBefore = analyticsCalls.length;
      for (const [path, body, status] of [
        ["site-view", { visitorId: "fixture-visitor", path: "/" }, 201],
        ["presence", { visitorId: "fixture-visitor", path: "/" }, 200],
        ["content-view", { slug: "published-news" }, 200],
        ["runtime-incident", { kind: "runtime_error", surface: "public", pathname: "/", errorName: "Error" }, 202]
      ]) {
        const response = await dispatch("/api/public/" + path, {
          method: "POST",
          headers: analyticsHeaders,
          body: JSON.stringify(body)
        });
        assert.equal(response.status, status);
        await response.text();
      }
      assert.equal(analyticsCalls.length, analyticsBefore + 4);
      const blocked = await dispatch("/api/public/site-view", {
        method: "POST",
        headers: { ...analyticsHeaders, Origin: "https://attacker.invalid" },
        body: "{}"
      });
      assert.equal(blocked.status, 403);
      assert.equal(analyticsCalls.length, analyticsBefore + 4);
      failAnalytics = true;
      const redirectedAnalytics = await dispatch("/api/public/site-view", {
        method: "POST",
        headers: analyticsHeaders,
        body: "{}"
      });
      failAnalytics = false;
      assert.equal(redirectedAnalytics.status, 502);
      assert.equal(redirectedAnalytics.headers.get("location"), null);
      assert.equal(analyticsCalls.length, analyticsBefore + 5);
      console.log(
        "WORKERD_PUBLIC_API=PASS",
        "consent-positive browser content view, four analytics routes, no write replay"
      );

      assert.equal(protectedCalls.length, protectedBeforeShell, "unauthenticated browser reached canonical fixture");

      // Real workerd sitemap uses canonical service-binding reads, never CSR or a cached nonce document.
      const sitemap = await dispatch("/sitemap.xml", {
        headers: { Cookie: "fixture-private", Authorization: "Bearer ignored" }
      });
      assert.equal(sitemap.status, 200);
      assert.equal(sitemap.headers.get("x-rcat-sitemap-mode"), "live");
      assert.equal(sitemap.headers.get("cache-control"), "no-store");
      const xml = await sitemap.text();
      assert.match(xml, /<loc>https:\/\/www\.rcat\.ac\.th\/content\/news-fixture<\/loc>/);
      assert.doesNotMatch(xml, /fixture-draft|fixture-private|\/admin|\/search/);
      console.log("WORKERD_SITEMAP=PASS");

      // Exercise actual shared handlers inside workerd with only synthetic bound upstreams.
      const login = await dispatch("/api/cms-auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: ORIGIN, "X-Forwarded-For": "203.0.113.99" },
        body: JSON.stringify({ identifier: "fixture@example.invalid", password: "fixture-only" })
      });
      const loginPayload = await login.json();
      if (login.status !== 200) {
        const knownErrors = new Set([
          "CMS authentication upstream request failed",
          "CMS authentication upstream response is invalid",
          "Protected request outcome unavailable; do not automatically retry",
          "CMS authentication is unavailable"
        ]);
        console.error(
          "WORKERD_PROTECTED_LOGIN_FAILURE",
          JSON.stringify({
            status: login.status,
            error: knownErrors.has(loginPayload.error) ? loginPayload.error : "other",
            fixtureCalls: protectedCalls.length
          })
        );
      }
      assert.equal(login.status, 200);
      assert.equal(login.headers.getSetCookie().length, 3);
      assert.equal(loginPayload.user.role, "editor");
      const privateHeaders = {
        Cookie: cookie,
        "X-RCAT-CSRF-Token": csrf,
        Origin: ORIGIN,
        "X-RCAT-Expected-Revision": "7",
        "Content-Type": "application/json"
      };
      const sessionResponse = await dispatch("/api/cms-auth/session", { headers: privateHeaders });
      assert.equal(sessionResponse.status, 200);
      await sessionResponse.text();
      const adminPath = "/api/admin-proxy?path=" + encodeURIComponent("/api/admin/content/fixture");
      const adminRequest = { method: "PATCH", headers: privateHeaders, body: JSON.stringify({ title: "fixture" }) };
      const before = protectedCalls.length;
      assert.equal((await dispatch(adminPath, { ...adminRequest, headers: { Cookie: cookie } })).status, 403);
      assert.equal(protectedCalls.length, before);
      const revision = await dispatch(adminPath, adminRequest);
      assert.equal(revision.status, 409);
      assert.equal(revision.headers.get("cache-control"), "no-store");
      await revision.text();
      failProtectedWrite = true;
      const ambiguous = await dispatch(adminPath, adminRequest);
      failProtectedWrite = false;
      // A failed/ambiguous response is never retried on a second runtime.
      assert.equal(ambiguous.status, 502);
      await ambiguous.text();
      assert.equal(protectedCalls.length, before + 2);
      redirectProtectedWrite = true;
      const redirected = await dispatch(adminPath, adminRequest);
      redirectProtectedWrite = false;
      assert.equal(redirected.status, 502, "protected redirect must fail without following");
      assert.equal(redirected.headers.get("location"), null);
      await redirected.text();
      assert.equal(protectedCalls.length, before + 3);
      cmsWriteMode = "success";
      const saved = await dispatch(adminPath, adminRequest);
      assert.equal(saved.status, 200);
      assert.equal((await saved.json()).item.revision, 8);
      assert.equal(cmsAudit[0].requestId, saved.headers.get("x-rcat-request-id"));
      assert.equal((await dispatch(adminPath, adminRequest)).status, 409, "stale replay");
      assert.equal(cmsAudit.length, 1);
      cmsWriteMode = "lost";
      const lostBefore = protectedCalls.length;
      const lost = await dispatch(adminPath, {
        ...adminRequest,
        headers: { ...privateHeaders, "X-RCAT-Expected-Revision": "8" }
      });
      assert.equal(lost.status, 502);
      assert.equal(protectedCalls.length, lostBefore + 1);
      assert.equal(cmsAudit.length, 2);
      assert.equal(cmsAudit[1].requestId, lost.headers.get("x-rcat-request-id"));
      const reconcile = await dispatch(adminPath, { headers: privateHeaders });
      assert.equal(reconcile.status, 200);
      assert.equal((await reconcile.json()).item.revision, 9);
      const audit = await dispatch("/api/admin-proxy?path=" + encodeURIComponent("/api/admin/audit-log"), {
        headers: privateHeaders
      });
      assert.equal(audit.status, 200);
      assert.deepEqual((await audit.json()).items, cmsAudit);
      console.log(
        "WORKERD_CMS_MUTATION=PASS",
        "synthetic revision, request ID, audit and ambiguous response reconciliation"
      );
      const media = await dispatch("/api/apps-script-proxy", { headers: privateHeaders });
      assert.equal(media.status, 200);
      await media.text();
      const stepUp = await dispatch("/api/apps-script-proxy", {
        method: "POST",
        headers: privateHeaders,
        body: JSON.stringify({ resource: "deleteMedia", payload: { id: "fixture" } })
      });
      assert.equal(stepUp.status, 428);
      await stepUp.text();
      allowMediaWrite = true;
      for (const [resource, payload, upstreamResource] of [
        ["startMediaUpload", { name: "fixture", fileName: "fixture.png", mimeType: "image/png" }, "media-upload-start"],
        ["uploadMediaChunk", { uploadId: "fixture", chunkBase64: "AAAA", offset: 0 }, "media-upload-chunk"],
        ["queryMediaUploadStatus", { uploadId: "fixture" }, "media-upload-status"],
        ["deleteMedia", { id: "fixture", authToken: "untrusted" }, "media-delete"]
      ]) {
        const response = await dispatch("/api/apps-script-proxy", {
          method: "POST",
          headers: privateHeaders,
          body: JSON.stringify({ resource, payload })
        });
        assert.equal(response.status, 200, resource);
        assert.equal((await response.json()).resource, upstreamResource);
      }
      allowMediaWrite = false;
      const complaint = await dispatch("/api/complaint", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: ORIGIN },
        body: JSON.stringify({
          subject: "ระบบไอที",
          name: "Fixture",
          phone: "0000000000",
          complaint: "fixture only",
          files: [attachment]
        })
      });
      assert.equal(complaint.status, 200);
      await complaint.text();
      assert.deepEqual(bridgeWrites, [
        "media-upload-start",
        "media-upload-chunk",
        "media-upload-status",
        "media-delete",
        "complaint"
      ]);
      console.log("WORKERD_MEDIA_COMPLAINT=PASS", "five synthetic bridge writes, one POST each plus read-only result");
      const health = await dispatch("/api/health-aggregation", { headers: privateHeaders });
      assert.equal(health.status, 200);
      await health.text();
      const report = await dispatch("/api/csp-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}"
      });
      assert.equal(report.status, 204);
      assert.equal(await report.text(), "");
      assert.equal((await dispatch("/api/cms-auth?_rcatCmsRoute=login")).status, 404);
      const exportPath = "/api/admin-proxy?path=" + encodeURIComponent("/api/admin/backup/download");
      const downloadBefore = protectedCalls.length;
      const download = await dispatch(exportPath, { headers: privateHeaders });
      assert.equal(download.status, 200);
      assert.equal(download.headers.get("cache-control"), "no-store");
      assert.match(download.headers.get("content-disposition"), /^attachment;/);
      const streamReader = download.body.getReader();
      let total = 0;
      for (;;) {
        const { done, value } = await streamReader.read();
        if (done) break;
        total += value.byteLength;
      }
      assert.equal(total, 10 * 1024 * 1024);
      assert.equal(protectedCalls.length, downloadBefore + 1);
      console.log("WORKERD_ADMIN_STREAM=PASS", "bytes:", total, "dispatches: 1");

      // The anonymous browser guard remains a separate witness. Use the real app for MFA/login/logout
      // against the same candidate handlers; fixture state represents only the canonical upstream.
      browserAuthScenario = true;
      await verifyAuthenticatedCsrBrowser(dispatch);
      assert.equal(browserSessionActive, false, "logout did not revoke canonical fixture session");
      assert.equal(browserChallengeActive, false);
      const replay = await dispatch("/api/cms-auth/session", { headers: privateHeaders });
      assert.equal(replay.status, 401, "revoked session replay accepted");
      await replay.text();
      console.log("WORKERD_PROTECTED=PASS", "fixture calls:", protectedCalls.length);
      assert.ok(apiCalls.includes("/api/public/content/published-news"));
      assert.ok(apiCalls.includes("/api/public/organization/rcat-2569-business"));
      assert.deepEqual(outboundCalls, [], "unapproved egress attempted");
      assert.deepEqual(new Set(approvedExternalCalls), approvedFixtureOrigins, "every exact approved origin exercised");
      console.log(
        "WORKERD_PRODUCTION_EGRESS=PASS",
        "approved fixture requests:",
        approvedExternalCalls.length,
        "unapproved: 0"
      );
      console.log(
        "WORKERD_SSR_RUNTIME=PASS",
        "fixture service calls:",
        apiCalls.length,
        "unbound egress:",
        outboundCalls.length
      );
    } finally {
      await mf?.dispose();
      rmSync(directory, { recursive: true, force: true });
      rmSync(VITE_DIRECTORY, { recursive: true, force: true });
    }
  }
);

test(
  "live Gateway bundle in workerd serves overlapping reads during a cold release check",
  { timeout: 60000 },
  async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "rcat-gateway-probe-"));
    let mf;
    try {
      runOffline([
        "wrangler",
        "versions",
        "upload",
        "--config",
        "cloudflare/web-parity/wrangler.live-gateway.json",
        "--dry-run",
        "--outdir",
        root
      ]);
      const require = createRequire(import.meta.url);
      const {
        Miniflare,
        convertV4MiniflareOptions,
        Response: LocalResponse
      } = createRequire(require.resolve("wrangler"))("miniflare");
      const release = (provider, environment) =>
        LocalResponse.json({
          schemaVersion: 1,
          repository: "yiwssx/new-www.rcat.ac.th",
          ref: "main",
          sha: "a".repeat(40),
          runtimeFingerprint: "b".repeat(64),
          provider,
          environment
        });
      const calls = { primaryMarker: 0, candidateMarker: 0, primary: 0, candidate: 0 };
      mf = new Miniflare(
        convertV4MiniflareOptions({
          name: "gateway-release-test",
          unsafeRegisterWorker: false,
          host: "127.0.0.1",
          port: 0,
          cf: false,
          cacheAPI: false,
          modulesRoot: root,
          modules: collectBundleModules(root, gatewayConfig.main.replace(/\.mjs$/, ".js")),
          compatibilityDate: gatewayConfig.compatibility_date,
          compatibilityFlags: gatewayConfig.compatibility_flags,
          bindings: { PARITY_MODE: "auto", PARITY_INGRESS_SECRET: INGRESS_SECRET },
          async outboundService(request) {
            const url = new URL(request.url);
            assert.equal(url.origin, "https://new-wwwrcatacth-rcat-it-dev-team.vercel.app");
            if (url.pathname === "/rcat-release.json") {
              calls.primaryMarker++;
              await new Promise((resolve) => setTimeout(resolve, 100));
              return release("vercel", "production");
            }
            assert.equal(url.pathname, "/news");
            calls.primary++;
            return new LocalResponse("primary");
          },
          serviceBindings: {
            PARITY(request) {
              if (new URL(request.url).pathname === "/assets/rcat-parity-release.json") {
                calls.candidateMarker++;
                return release("cloudflare", "candidate");
              }
              calls.candidate++;
              const path = new URL(request.url).pathname;
              assert.equal(request.headers.get(INGRESS_SECRET_HEADER), INGRESS_SECRET);
              assert.equal(request.headers.get(INGRESS_IP_HEADER), "192.0.2.17");
              assert.equal(request.headers.get("cookie"), null);
              if (path === "/api/public/home" || path === "/api/public/shell")
                return LocalResponse.json({ fixture: true }, { headers: { "Cache-Control": "no-store" } });
              if (path === "/api/public/site-view") {
                assert.equal(request.method, "POST");
                return LocalResponse.json(
                  { recorded: true },
                  { status: 201, headers: { "Cache-Control": "no-store" } }
                );
              }
              return new LocalResponse(null, { status: 503 });
            }
          }
        })
      );
      async function dispatch() {
        const response = await mf.dispatchFetch(ORIGIN + "/news", { headers: { "CF-Connecting-IP": "192.0.2.17" } });
        assert.equal(response.status, 200);
        assert.equal(response.headers.has("X-RCAT-Failover"), false);
        assert.equal(await response.text(), "primary");
      }
      await Promise.all(Array.from({ length: 10 }, dispatch));
      await dispatch();
      assert.deepEqual(calls, { primaryMarker: 1, candidateMarker: 1, primary: 11, candidate: 0 });
      // An already-open Candidate tab keeps its same-origin API after the
      // Gateway has recovered Primary documents. No blanket 404 replay.
      for (const path of ["/api/public/home", "/api/public/shell"]) {
        const response = await mf.dispatchFetch(ORIGIN + path, {
          headers: { "CF-Connecting-IP": "192.0.2.17", Cookie: "private-fixture" }
        });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("X-RCAT-Public-API-Receiver"), "candidate");
        assert.equal(response.headers.has("X-RCAT-Failover"), false);
        assert.deepEqual(await response.json(), { fixture: true });
      }
      const analytics = await mf.dispatchFetch(ORIGIN + "/api/public/site-view", {
        method: "POST",
        headers: { "CF-Connecting-IP": "192.0.2.17", Origin: ORIGIN, "Content-Type": "application/json" },
        body: '{"fixture":true}'
      });
      assert.equal(analytics.status, 201);
      assert.equal(analytics.headers.get("X-RCAT-Public-API-Receiver"), "candidate");
      assert.deepEqual(await analytics.json(), { recorded: true });
      assert.deepEqual(calls, { primaryMarker: 1, candidateMarker: 1, primary: 11, candidate: 3 });
    } finally {
      await mf?.dispose();
      rmSync(root, { recursive: true, force: true });
    }
  }
);
