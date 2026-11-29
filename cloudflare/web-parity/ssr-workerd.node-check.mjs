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
import { verifyWorkerdBrowser } from "./ssr-workerd-browser-check.mjs";

const COMPATIBILITY_DATE = "2026-10-29"; // Match the existing standby date; test nodejs_compat explicitly.
const COMPATIBILITY_FLAGS = ["nodejs_compat"];
const ORIGIN = "https://www.rcat.ac.th";
const ENTRY = "ssr-workerd-entry.js";

function buildCandidate(directory) {
  const viteDir = path.join(directory, "vite");
  const bundleDir = path.join(directory, "bundle");
  const config = path.join(directory, "wrangler.json");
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
  const run = (args) => execFileSync("pnpm", ["exec", ...args], { env, stdio: "inherit", timeout: 180_000 });
  run(["vite", "build", "--ssr", "cloudflare/web-parity/ssr-workerd-entry.ts", "--outDir", viteDir]);
  assert.ok(statSync(path.join(viteDir, ENTRY)).size > 0);
  writeFileSync(
    config,
    JSON.stringify({
      name: "rcat-ssr-runtime-smoke-local-only",
      main: "vite/" + ENTRY,
      compatibility_date: COMPATIBILITY_DATE,
      compatibility_flags: COMPATIBILITY_FLAGS,
      workers_dev: false,
      preview_urls: false,
      send_metrics: false
    })
  );
  run(["wrangler", "deploy", "--config", config, "--dry-run", "--outdir", bundleDir]);
  return { modules: collectBundleModules(bundleDir), modulesRoot: bundleDir };
}

// Wrangler 4.153 / Miniflare 5's adapter does not implement v4 modulesRules or
// transitive discovery. Supply the actual dry-run output as an explicit ESModule
// manifest with the entry first. Reject unknown module types instead of
// silently omitting executable files or widening the module resolution root.
function collectBundleModules(root) {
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
  const main = path.join(root, ENTRY);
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
    const apiCalls = [];
    const outboundCalls = [];
    try {
      const bundle = buildCandidate(directory);
      // Use the locked Wrangler runtime dependency, not a separately installed or drifting workerd version.
      const require = createRequire(import.meta.url);
      const wranglerRequire = createRequire(require.resolve("wrangler"));
      const { Miniflare, convertV4MiniflareOptions, Response: LocalResponse } = wranglerRequire("miniflare");
      // Wrangler 4.153 locks Miniflare 5 beta; use its own v4-to-v5 schema adapter.
      assert.equal(typeof convertV4MiniflareOptions, "function", "expected locked Miniflare v5 converter");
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
          assets: {
            directory: path.resolve("dist"),
            binding: "ASSETS",
            run_worker_first: true,
            assetConfig: { html_handling: "none", not_found_handling: "none" },
            routerConfig: { has_user_worker: true }
          },
          // Actual workerd dispatch to a fixture-backed service binding; no production storage is bound.
          serviceBindings: {
            async PUBLIC_API(request) {
              const url = new URL(request.url);
              apiCalls.push(url.pathname);
              assert.equal(url.origin, "https://rcat-public-api-preview.rcat-digital.workers.dev");
              assert.equal(request.method, "GET");
              assert.equal(request.headers.get("accept"), "application/json");
              for (const name of ["authorization", "cookie", "x-forwarded-host"]) {
                assert.equal(request.headers.get(name), null, "caller credentials/forwarding data crossed binding");
              }
              if (url.pathname === "/api/public/content/unavailable-news") {
                return LocalResponse.json({ error: "fixture unavailable" }, { status: 503 });
              }
              const response = publicSsrFixtureResponse(url);
              return new LocalResponse(await response.arrayBuffer(), {
                status: response.status,
                headers: Object.fromEntries(response.headers)
              });
            }
          },
          // ASVS 4.2.1: all unbound egress is intercepted and denied, never forwarded.
          outboundService(request) {
            outboundCalls.push(new URL(request.url).origin);
            return new LocalResponse(null, { status: 502 });
          }
        })
      );
      const dispatch = (pathname, init = {}) => mf.dispatchFetch(ORIGIN + pathname, { redirect: "manual", ...init });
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
      const detailBytes = await assertDocument(
        "/content/published-news",
        "เนื้อหาที่ crawler ต้องเห็นโดยไม่ใช้ JavaScript"
      );
      assert.ok(detailBytes <= 192 * 1024, "existing representative SSR detail document budget");
      await assertDocument("/organization/rcat-2569-business", "แผนกวิชาบริหารธุรกิจ");
      await assertDocument("/privacy-policy", "ประกาศเกี่ยวกับความเป็นส่วนตัวในการใช้เว็บไซต์");

      const legacy = await dispatch("/published-news");
      assert.equal(legacy.status, 301);
      assert.equal(legacy.headers.get("location"), "/content/published-news");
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
        "/admin",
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
      const missingAsset = await dispatch("/assets/not-a-real-build-asset.js");
      assert.equal(missingAsset.status, 404);
      assert.equal(await missingAsset.text(), "");
      assert.equal((await dispatch("/assets/not-a-real-build-asset.js", { method: "POST" })).status, 405);
      // Browser check reuses the same Workerd runtime and actual assets binding.
      await verifyWorkerdBrowser(dispatch, assets);
      assert.ok(apiCalls.includes("/api/public/content/published-news"));
      assert.ok(apiCalls.includes("/api/public/organization/rcat-2569-business"));
      assert.deepEqual(outboundCalls, [], "unbound SSR egress attempted");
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
    }
  }
);
