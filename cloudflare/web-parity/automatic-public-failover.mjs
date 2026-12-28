// Public reads may recover after a failed dispatch. CMS selects the runtime
// before dispatch and never replays a protected request.
import registry from "../../config/public-routes.json" with { type: "json" };
import vercel from "../../vercel.json" with { type: "json" };
import { SITE_ORIGIN } from "./production-boundary.mjs";
import { isPublicReadPath } from "./ssr-transport.ts";

const STATIC_ROUTES = new Set(registry.routes.map(({ path }) => path));
const RESERVED = new Set([
  ...registry.systemReservedRootSlugs,
  "assets",
  "fonts",
  "_rcat",
  "complaint",
  "ip",
  "null",
  "undefined"
]);
const ROOT_ASSETS = new Set(["/rcat-logo-128.png", "/mourning-ribbon.svg", "/favicon.ico", "/robots.txt"]);
// Reuse the existing deployed private CSR and canonical CMS auth route tables.
const CMS_DOCUMENTS = new Set(
  vercel.rewrites.filter(({ destination }) => destination === "/csr.html").map(({ source }) => source)
);
const CMS_APIS = new Set([
  ...vercel.rewrites
    .filter(({ destination }) => destination.startsWith("/api/cms-auth?_rcatCmsRoute="))
    .map(({ source }) => source),
  "/api/admin-proxy",
  "/api/apps-script-proxy",
  "/api/health-aggregation"
]);
const RETRYABLE = new Set([502, 503, 504]);
const COOLDOWN_MS = 30_000;
const PRIMARY_TIMEOUT_MS = 10_000;

function safeSlug(segment) {
  try {
    const value = decodeURIComponent(segment);
    return value.length <= 160 && /^[\p{L}\p{N}][\p{L}\p{N}\p{M}-]*$/u.test(value);
  } catch {
    return false;
  }
}

// ASVS 2.2.1 / 4.1.4: canonical positive route/method boundary, never a
// private API, analytics write, auth flow, or caller-supplied rewrite.
export function publicFailoverKind(request) {
  const url = new URL(request.url);
  if (
    url.origin !== SITE_ORIGIN ||
    !["GET", "HEAD"].includes(request.method) ||
    request.headers.has("Authorization") ||
    request.headers.has("Range") ||
    url.pathname.length + url.search.length > 4096 ||
    [...url.searchParams.keys()].some(
      (key) => key.toLowerCase().startsWith("_rcat") || key.toLowerCase() === "_vercel_share"
    )
  )
    return null;
  const path = url.pathname;
  if (isPublicReadPath(path)) {
    const origin = request.headers.get("Origin");
    return origin === null || origin === SITE_ORIGIN ? "api" : null;
  }
  if (path === "/sitemap.xml") return "sitemap";
  if (ROOT_ASSETS.has(path) || /^\/(?:assets|fonts)\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*$/.test(path)) return "asset";
  if (STATIC_ROUTES.has(path) || ["/home", "/index", "/index.html"].includes(path)) return "document";
  const detail = /^\/(?:content|organization)\/([^/]+)$/.exec(path);
  if (detail && safeSlug(detail[1])) return "document";
  const legacy = /^\/([^/]+)$/.exec(path);
  if (legacy && safeSlug(legacy[1]) && !RESERVED.has(decodeURIComponent(legacy[1]).toLowerCase())) return "document";
  return null;
}

// Never classify a protected route as replayable public traffic. The original
// credential-bearing request goes to exactly one existing canonical handler.
export function isCmsRuntimePath(request) {
  const url = new URL(request.url);
  if (
    url.origin !== SITE_ORIGIN ||
    url.pathname.length + url.search.length > 4096 ||
    request.headers.has("Range") ||
    [...url.searchParams.keys()].some(
      (key) => key.toLowerCase().startsWith("_rcat") || key.toLowerCase() === "_vercel_share"
    )
  )
    return false;
  if (CMS_APIS.has(url.pathname)) return true;
  return (
    ["GET", "HEAD"].includes(request.method) &&
    ((CMS_DOCUMENTS.has(url.pathname) && !url.pathname.includes(":")) ||
      /^\/admin(?:\/[A-Za-z0-9_-]+)+\/?$/.test(url.pathname))
  );
}

// Complaint mutations are never public failover reads. Use the existing
// anonymous release witness BEFORE a single dispatch to the existing handler.
export function isComplaintRuntimePath(request) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  return (
    url.origin === SITE_ORIGIN &&
    url.pathname === "/api/complaint" &&
    !url.search &&
    request.method === "POST" &&
    !request.headers.has("Range") &&
    !request.headers.has("Authorization") &&
    (origin === null || origin === SITE_ORIGIN)
  );
}

function providerPaused(response) {
  const marker = response.headers.get("x-vercel-error");
  return (
    (response.status === 503 && marker === "DEPLOYMENT_PAUSED") ||
    (response.status === 402 && marker === "DEPLOYMENT_DISABLED")
  );
}

function unavailable() {
  return new Response(null, {
    status: 503,
    headers: { "Cache-Control": "no-store", "Retry-After": "30", "X-RCAT-Gateway": "public-failover-unavailable" }
  });
}

function cancel(response) {
  return response?.body?.cancel().catch(() => undefined);
}

async function fallback(request, kind, standby, primary, reason) {
  if (request.signal.aborted) return primary ?? unavailable();
  // ASVS 4.1.3: reconstruct a public-only request. No cookies, credentials,
  // session/forwarding headers, other origin, or user-controlled mode.
  const safe = new Request(request.url, {
    method: request.method,
    headers: { Accept: kind === "api" ? "application/json" : request.headers.get("Accept") || "*/*" },
    signal: request.signal,
    redirect: "manual"
  });
  let result;
  try {
    result = await standby(safe);
    const contentType = result.headers.get("content-type") || "";
    if (
      result.status >= 500 ||
      [401, 403, 429].includes(result.status) ||
      (kind === "api" && result.ok && !/^application\/json(?:\s*;|$)/i.test(contentType)) ||
      (kind === "asset" && result.ok && /text\/html/i.test(contentType)) ||
      (reason === "asset-miss" && result.status !== 200)
    ) {
      await cancel(result);
      return primary ?? unavailable();
    }
    if (result.status >= 300 && result.status < 400) {
      const location = result.headers.get("location");
      if (kind !== "document" || !location || new URL(location, SITE_ORIGIN).origin !== SITE_ORIGIN) {
        await cancel(result);
        return primary ?? unavailable();
      }
    }
    const headers = new Headers(result.headers);
    headers.delete("Set-Cookie");
    headers.delete("X-RCAT-Failover");
    headers.set("X-RCAT-Failover", reason);
    if (kind !== "asset") {
      for (const name of [
        "Vercel-CDN-Cache-Control",
        "CDN-Cache-Control",
        "Cloudflare-CDN-Cache-Control",
        "Surrogate-Control"
      ])
        headers.delete(name);
      headers.set("Cache-Control", "no-store");
    }
    await cancel(primary);
    return new Response(request.method === "HEAD" ? null : result.body, { status: result.status, headers });
  } catch {
    await cancel(result);
    return primary ?? unavailable();
  }
}

// Best-effort isolate-local circuit breaker: only scalar health state, no
// request/response/Promise or identity shared across requests. Not a global SLA.
// A path-specific failure must not open the circuit for an entire site;
// only an explicit provider pause/disable or root-document failure does.
export function createPublicFailover({
  now = Date.now,
  cooldown = COOLDOWN_MS,
  timeout = PRIMARY_TIMEOUT_MS,
  verifyRelease
} = {}) {
  let retryAt = 0;
  let probing = false;
  let releaseVerifiedUntil = 0;
  let releaseProbe = false;
  return async (request, { primary, standby }) => {
    const kind = publicFailoverKind(request);
    if (!kind) {
      if (!verifyRelease || !(isCmsRuntimePath(request) || isComplaintRuntimePath(request)))
        return primary(request, request.signal);
      if (request.signal.aborted) return unavailable();
      // Reuse the public release witness and cooldown. Probe only anonymous,
      // fixed metadata endpoints, BEFORE forwarding cookies, CSRF or a body.
      // Never retry a selected operation, even on a provider pause.
      if (retryAt !== 0 && now() < retryAt) return standby(request);
      if (now() >= releaseVerifiedUntil) {
        let matched = false;
        try {
          matched = await verifyRelease({ primary, standby }, request.signal);
        } catch {
          // No trusted readiness witness: prefer the existing Candidate.
        }
        if (request.signal.aborted) return unavailable();
        if (!matched) {
          releaseVerifiedUntil = 0;
          retryAt = now() + cooldown;
          return standby(request);
        }
        releaseVerifiedUntil = now() + cooldown;
        retryAt = 0;
      }
      try {
        const response = await primary(request, request.signal);
        if (providerPaused(response) || RETRYABLE.has(response.status)) {
          releaseVerifiedUntil = 0;
          retryAt = now() + cooldown;
        }
        return response; // The mutation might have executed; never replay.
      } catch (error) {
        releaseVerifiedUntil = 0;
        retryAt = now() + cooldown;
        throw error;
      }
    }
    if (request.signal.aborted) return unavailable();
    const isProbe = retryAt !== 0;
    if (isProbe && (now() < retryAt || probing)) {
      const result = await fallback(request, kind, standby, undefined, "circuit-open");
      // A failed standby must not mask a recovered primary for the whole cooldown.
      if (!probing && !result.headers.has("X-RCAT-Failover")) retryAt = now();
      return result;
    }
    if (isProbe) probing = true;
    try {
      let response;
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]);
      try {
        response = await primary(request, signal);
      } catch {
        releaseVerifiedUntil = 0;
        if (request.signal.aborted) return unavailable();
        const result = await fallback(request, kind, standby, undefined, "primary-network");
        if ((isProbe || new URL(request.url).pathname === "/") && result.headers.has("X-RCAT-Failover"))
          retryAt = now() + cooldown;
        return result;
      }
      if (providerPaused(response) || RETRYABLE.has(response.status)) {
        releaseVerifiedUntil = 0;
        const paused = providerPaused(response);
        if (paused) retryAt = now() + cooldown;
        const result = await fallback(request, kind, standby, response, "primary-" + response.status);
        if ((isProbe || new URL(request.url).pathname === "/") && result.headers.has("X-RCAT-Failover"))
          retryAt = now() + cooldown;
        return result;
      }
      // Never replay an explicit authorization or rate-limit denial.
      // Release identity is required before returning an eligible primary response.
      // Keep only a short scalar witness; never share a request, promise or user data.
      if (verifyRelease && ![401, 403, 429].includes(response.status) && now() >= releaseVerifiedUntil) {
        let matched = false;
        if (!releaseProbe) {
          releaseProbe = true;
          try {
            matched = await verifyRelease({ primary, standby }, request.signal);
            if (matched) releaseVerifiedUntil = now() + cooldown;
          } finally {
            releaseProbe = false;
          }
        }
        if (!matched) {
          await cancel(response);
          // Do not return a stale primary if the Candidate also fails.
          const result = await fallback(request, kind, standby, undefined, "primary-version-mismatch");
          retryAt = now() + cooldown;
          return result;
        }
      }
      if (isProbe) retryAt = 0;
      // A document served by the older standby may still request its exact
      // content-addressed asset after primary recovers. Only that namespace
      // can recover from a primary 404; ordinary 404/401/403/429 stay intact.
      if (
        kind === "asset" &&
        response.status === 404 &&
        /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$/.test(new URL(request.url).pathname)
      )
        return fallback(request, kind, standby, response, "asset-miss");
      return response;
    } finally {
      if (isProbe) probing = false;
    }
  };
}
