// Manual F4 read-only evidence. No deploy, route, DNS or canonical write.
// ASVS 2.2.1 / 4.1.3: fixed GET/HEAD cases, no caller-supplied destinations,
// auth cookies or real visitor identifiers. Remote binding access is temporary.
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { assertPublicApiContract } from "../web-failover/public-api-contract.mjs";
import { createProviderReader, validatePrivateReadback } from "./private-release.mjs";
import { validIngressSecret, SITE_ORIGIN, INGRESS_SECRET_HEADER, INGRESS_IP_HEADER } from "./production-boundary.mjs";

const targets = ["rcat-web-parity-candidate", "rcat-controlled-parity-gateway-candidate"];
const existing = ["rcat-public-api-preview", "rcat-web-standby", "rcat-saas-gateway"];
const TEST_IP = "192.0.2.17"; // RFC 5737 documentation address; NOT real SaaS ingress evidence.
const MAX_BYTES = 8 * 1024 * 1024;
const FIXED_PATHS = new Set([
  "/",
  "/privacy-policy",
  "/api/public/home",
  "/api/public/shell",
  "/sitemap.xml",
  "/login",
  "/admin/content",
  "/home",
  "/assets/rcat-parity-release.json",
  "/assets/not-a-real-build-asset.js"
]);
const ASSET = /^\/assets\/[\w.-]+-[\w-]+\.(?:js|css)$/;

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

export function buildFieldRequest(path, secret, { method = "GET", ingress = true } = {}) {
  requireCondition(FIXED_PATHS.has(path) || ASSET.test(path), "Field request path rejected");
  requireCondition(method === "GET" || method === "HEAD", "Field request method rejected");
  requireCondition(validIngressSecret(secret), "Invalid field ingress configuration");
  return new Request(SITE_ORIGIN + path, {
    method,
    redirect: "manual",
    headers: ingress ? { [INGRESS_SECRET_HEADER]: secret, [INGRESS_IP_HEADER]: TEST_IP } : {},
    signal: AbortSignal.timeout(30_000)
  });
}

export async function readBounded(response) {
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  let length = 0;
  const chunks = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, length);
      length += value.byteLength;
      requireCondition(length <= MAX_BYTES, "Response exceeded field budget");
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export function documentWitness(response, html) {
  requireCondition(response.headers.get("x-rcat-ssr-mode") === "candidate", "SSR provenance missing");
  requireCondition(
    response.headers.get("cache-control") === "no-store" && !response.headers.has("set-cookie"),
    "SSR cache/cookie policy mismatch"
  );
  requireCondition(
    /text\/html/i.test(response.headers.get("content-type") || "") &&
      html.includes('data-rcat-ssr="true"') &&
      html.includes('data-rcat-client-entry="true"') &&
      html.includes('data-rcat-client-stylesheet="true"'),
    "SSR document witness missing"
  );
  requireCondition(Buffer.byteLength(html) <= 2 * 1024 * 1024, "SSR document exceeds budget");
  const nonce = html.match(/nonce="([A-Za-z0-9_-]{32})"/)?.[1];
  requireCondition(
    nonce && response.headers.get("content-security-policy")?.includes("'nonce-" + nonce + "'"),
    "SSR CSP nonce missing"
  );
  return nonce;
}

export function extractAsset(html, tag, marker, attr) {
  const match = [...html.matchAll(tag)].find(([value]) => value.includes(marker))?.[0];
  const path = match?.match(attr)?.[1];
  requireCondition(path && ASSET.test(path), "SSR build asset reference invalid");
  return path;
}

// ASVS 16.2.5: output only fixed case labels, HTTP statuses, elapsed time and
// byte counts. Never emit body, headers, cookies, URLs from payloads or raw SDK errors.
export async function runPrivateFieldChecks({ candidate, gateway, secret, emit }) {
  let requests = 0;
  const check = async (label, binding, path, status, options, witness) => {
    const request = buildFieldRequest(path, secret, options);
    requireCondition(++requests <= 20, "Field request budget exceeded");
    const started = performance.now();
    try {
      const response = await binding.fetch(request.url, {
        method: request.method,
        headers: request.headers,
        redirect: "manual",
        signal: request.signal
      });
      if (response.status !== status) {
        await response.body?.cancel().catch(() => undefined);
        emit("PRIVATE_FIELD_CASE=FAIL " + label + " HTTP " + response.status + " expected " + status);
        throw new Error("Status mismatch");
      }
      const body = await readBounded(response);
      const result = witness?.(response, body);
      emit(
        "PRIVATE_FIELD_CASE=PASS " +
          label +
          " HTTP " +
          status +
          " " +
          body.length +
          " bytes " +
          Math.round(performance.now() - started) +
          " ms"
      );
      return result;
    } catch {
      // Never print untrusted upstream payloads or SDK diagnostics.
      throw new Error("Field case failed: " + label);
    }
  };
  await check("ingress-denied", candidate, "/", 404, { ingress: false });
  const home = await check("home-ssr", candidate, "/", 200, {}, (r, b) => {
    const html = b.toString("utf8");
    const nonce = documentWitness(r, html);
    requireCondition(html.includes(SITE_ORIGIN + "/"), "Missing canonical origin");
    return {
      nonce,
      // HTML tag names are case insensitive; this is a witness only, not sanitization.
      js: extractAsset(html, /<script\b[^>]*>/gi, 'data-rcat-client-entry="true"', /\bsrc="([^"]+)"/),
      css: extractAsset(html, /<link\b[^>]*>/gi, 'data-rcat-client-stylesheet="true"', /\bhref="([^"]+)"/)
    };
  });
  await check("home-fresh-nonce", candidate, "/", 200, {}, (r, b) => {
    requireCondition(documentWitness(r, b.toString("utf8")) !== home.nonce, "Repeated SSR nonce");
  });
  await check("privacy-ssr", candidate, "/privacy-policy", 200, {}, (r, b) => {
    documentWitness(r, b.toString("utf8"));
    requireCondition(b.toString("utf8").includes(SITE_ORIGIN + "/privacy-policy"), "Privacy canonical missing");
  });
  await check("head-ssr", candidate, "/", 200, { method: "HEAD" }, (r, b) => {
    requireCondition(b.length === 0 && r.headers.get("x-rcat-ssr-mode") === "candidate", "HEAD SSR mismatch");
  });
  for (const [label, path, type] of [
    ["asset-js", home.js, /javascript/i],
    ["asset-css", home.css, /text\/css/i]
  ]) {
    await check(label, candidate, path, 200, {}, (r, b) => {
      requireCondition(
        r.headers.get("x-rcat-ssr-asset") === "candidate" &&
          type.test(r.headers.get("content-type") || "") &&
          b.length > 0,
        "Asset witness missing"
      );
    });
  }
  await check("missing-asset", candidate, "/assets/not-a-real-build-asset.js", 404, {});
  for (const [label, path] of [
    ["api-home", "/api/public/home"],
    ["api-shell", "/api/public/shell"]
  ]) {
    await check(label, candidate, path, 200, {}, (r, b) => {
      requireCondition(
        /application\/json/i.test(r.headers.get("content-type") || ""),
        "Public API content-type mismatch"
      );
      assertPublicApiContract(path, JSON.parse(b.toString("utf8")));
    });
  }
  await check("sitemap", candidate, "/sitemap.xml", 200, {}, (r, b) => {
    const xml = b.toString("utf8");
    requireCondition(
      /xml/i.test(r.headers.get("content-type") || "") &&
        xml.includes("<urlset") &&
        xml.includes("<loc>" + SITE_ORIGIN + "/</loc>"),
      "Sitemap witness missing"
    );
    requireCondition(
      !xml.includes("<loc>" + SITE_ORIGIN + "/admin") && !xml.includes("<loc>" + SITE_ORIGIN + "/login"),
      "Private sitemap URL"
    );
    requireCondition(r.headers.get("x-rcat-sitemap-mode") === "live", "Degraded sitemap");
  });
  for (const [label, path] of [
    ["login-shell", "/login"],
    ["admin-shell", "/admin/content"]
  ]) {
    await check(label, candidate, path, 200, {}, (r, b) => {
      requireCondition(
        r.headers.get("x-rcat-csr-mode") === "candidate-private" &&
          r.headers.get("cache-control") === "no-store" &&
          r.headers.get("x-robots-tag") === "noindex, nofollow" &&
          !r.headers.has("set-cookie") &&
          b.toString("utf8").includes('id="root"'),
        "Anonymous shell witness missing"
      );
    });
  }
  await check("legacy-redirect", candidate, "/home", 308, {}, (r) => {
    requireCondition(r.headers.get("location") === "/", "Legacy redirect mismatch");
  });
  await check("gateway-primary", gateway, "/", 200, { ingress: false }, (r, b) => {
    requireCondition(
      /text\/html/i.test(r.headers.get("content-type") || "") &&
        b.toString("utf8").includes('data-rcat-ssr="true"') &&
        r.headers.get("x-rcat-ssr-mode") !== "candidate",
      "Primary gateway witness missing"
    );
  });
  emit(
    "PRIVATE_FIELD_READ_ONLY=PASS " + requests + " bounded requests; synthetic ingress IP, no auth or canonical writes"
  );
}

export async function providerSnapshot(account, token) {
  const get = createProviderReader(token);
  const api = async (path, operation) => (await get("/accounts/" + account + path, operation)).result;
  const scripts = await api("/workers/scripts", "worker inventory");
  const names = scripts.map((s) => s.id).sort();
  requireCondition(
    [...targets, ...existing].every((name) => names.includes(name)),
    "Worker inventory mismatch"
  );
  const domains = await api("/workers/domains", "worker domains");
  requireCondition(
    Array.isArray(domains) && !domains.some((d) => targets.includes(d.service)),
    "Candidate domain enabled"
  );
  const zones = await get("/zones?account.id=" + account + "&per_page=50", "zone inventory");
  requireCondition(Array.isArray(zones.result) && zones.result_info?.total_pages === 1, "Incomplete zone inventory");
  for (const zone of zones.result) {
    requireCondition(/^[a-f0-9]{32}$/.test(zone.id), "Invalid zone identity");
    const routes = await get("/zones/" + zone.id + "/workers/routes", "worker routes");
    requireCondition(
      Array.isArray(routes.result) && !routes.result.some((r) => targets.includes(r.script)),
      "Candidate route enabled"
    );
  }
  const versions = {};
  for (const name of [...targets, ...existing]) {
    const prefix = "/workers/scripts/" + name;
    const active = (await api(prefix + "/deployments", "worker deployments"))?.deployments?.[0]?.versions;
    requireCondition(
      Array.isArray(active) &&
        active.length === 1 &&
        active[0].percentage === 100 &&
        typeof active[0].version_id === "string",
      "Unexpected active deployment"
    );
    versions[name] = active[0].version_id;
    if (targets.includes(name))
      validatePrivateReadback(
        name,
        await api(prefix + "/subdomain", "worker subdomain"),
        await api(prefix + "/settings", "worker settings"),
        await api(prefix + "/secrets", "worker secret metadata")
      );
  }
  return JSON.stringify({ names, versions });
}

// ASVS 16.2.5: SDK exceptions may carry credentials, preview tokens, paths and
// response bodies. Select fixed categories and bounded numeric codes only.
export function classifyRemoteSessionFailure(error) {
  const categories = new Set();
  let status;
  let providerCode;
  const seen = new Set();
  for (
    let current = error;
    current && typeof current === "object" && seen.size < 8 && !seen.has(current);
    current = current.cause
  ) {
    seen.add(current);
    const name = typeof current.name === "string" ? current.name : "";
    const message = typeof current.message === "string" ? current.message.slice(0, 4000) : "";
    if (name === "RemoteSessionAuthenticationError" || /remote session could not be authenticated/i.test(message))
      categories.add("provider-auth");
    if (/cannot convert v4 Miniflare option/i.test(message)) categories.add("miniflare-converter");
    if (name === "MiniflareCoreError" || ["ERR_RUNTIME_FAILURE", "ERR_VALIDATION"].includes(current.code))
      categories.add("local-runtime");
    if (current.code === "ERR_MODULE_NOT_FOUND" || current.code === "MODULE_NOT_FOUND")
      categories.add("sdk-module-resolution");
    if (/failed to obtain a preview token/i.test(message)) categories.add("preview-upload");
    if (/could not create remote preview session|error reloading remote server/i.test(message))
      categories.add("preview-start");
    if (/workers\.dev subdomain before running/i.test(message)) categories.add("provider-subdomain");
    if (/Cloudflare Access|Access service token/i.test(message)) categories.add("provider-access");
    if (["ENOTFOUND", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT"].includes(current.code))
      categories.add("network");
    if (name === "AbortError" || name === "TimeoutError") categories.add("timeout");
    if (name === "APIError" || (Number.isInteger(current.code) && current.code >= 1000 && current.code <= 99999))
      categories.add("provider-api");
    for (const value of [current.status, current.statusCode, current.response?.status]) {
      if (Number.isInteger(value) && value >= 400 && value <= 599) status ??= value;
    }
    if (Number.isInteger(current.code) && current.code >= 1000 && current.code <= 99999) providerCode ??= current.code;
    const codeMatch = /\[code: ([0-9]{4,5})\]/i.exec(message);
    if (codeMatch) {
      providerCode ??= Number(codeMatch[1]);
      categories.add("provider-api");
    }
  }
  return (
    "PRIVATE_FIELD_REMOTE_DIAGNOSTIC " +
    ([...categories].sort().join(",") || "unknown") +
    (status ? " HTTP=" + status : "") +
    (providerCode ? " CODE=" + providerCode : "")
  );
}

async function main() {
  const evidence = process.env.RCAT_PARITY_EVIDENCE_PATH;
  requireCondition(evidence, "Missing evidence destination");
  const emit = (line) => appendFileSync(evidence, line + "\n", { mode: 0o600 });
  let stage = "protected-environment";
  let baseline;
  let platform;
  let directory;
  try {
    const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token, PARITY_INGRESS_SECRET: secret } = process.env;
    requireCondition(
      process.env.GITHUB_ACTIONS === "true" &&
        process.env.GITHUB_REF === "refs/heads/main" &&
        process.env.GITHUB_EVENT_NAME === "workflow_dispatch" &&
        /^[a-f0-9]{32}$/.test(account || "") &&
        token &&
        validIngressSecret(secret),
      "Protected manual field execution required"
    );
    stage = "provider-preflight";
    baseline = await providerSnapshot(account, token);
    emit("PRIVATE_FIELD_PREFLIGHT=PASS private endpoints and bindings verified");
    stage = "remote-config";
    directory = mkdtempSync(join(tmpdir(), "rcat-field-"));
    const configPath = join(directory, "wrangler.json");
    // SDK remote binding session uploads a temporary proxy only. No Worker deploy or
    // persistent preview, no D1 binding, no local HTTP listener exposed to users.
    writeFileSync(
      configPath,
      JSON.stringify({
        name: "rcat-field-" + randomUUID(),
        compatibility_date: "2026-10-29",
        workers_dev: false,
        preview_urls: false,
        routes: [],
        send_metrics: false,
        services: [
          { binding: "CANDIDATE", service: targets[0], remote: true },
          { binding: "GATEWAY", service: targets[1], remote: true }
        ]
      }),
      { mode: 0o600 }
    );
    stage = "remote-sdk-import";
    const { getPlatformProxy } = await import("wrangler");
    stage = "remote-binding-session";
    platform = await getPlatformProxy({ configPath, persist: false, remoteBindings: true });
    stage = "read-only-cases";
    await runPrivateFieldChecks({ candidate: platform.env.CANDIDATE, gateway: platform.env.GATEWAY, secret, emit });
  } catch (error) {
    if (stage.startsWith("remote-")) emit(classifyRemoteSessionFailure(error));
    emit(
      "PRIVATE_FIELD_FAILURE " +
        stage +
        (stage === "read-only-cases" && /^Field case failed: [a-z-]+$/.test(error?.message || "")
          ? " " + error.message
          : "")
    );
    process.exitCode = 1;
  } finally {
    try {
      await platform?.dispose();
      if (directory) rmSync(directory, { recursive: true, force: true });
    } catch {
      emit("PRIVATE_FIELD_FAILURE session-cleanup");
      process.exitCode = 1;
    }
    if (baseline) {
      try {
        requireCondition(
          baseline === (await providerSnapshot(process.env.CLOUDFLARE_ACCOUNT_ID, process.env.CLOUDFLARE_API_TOKEN)),
          "Provider state changed"
        );
        emit("PRIVATE_FIELD_READBACK=PASS Worker inventory, active versions and private endpoints unchanged");
      } catch {
        emit("PRIVATE_FIELD_FAILURE provider-postflight");
        process.exitCode = 1;
      }
    }
  }
  if (!process.exitCode)
    emit("PRIVATE_FIELD_GATE=PASS read-only subset only; F4 protected/resource/SaaS gates remain pending");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch(() => {
    process.exitCode = 1;
  });
}
