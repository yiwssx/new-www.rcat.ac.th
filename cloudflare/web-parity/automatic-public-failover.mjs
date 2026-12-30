// Public reads may recover after a failed dispatch. CMS selects the runtime
// before dispatch and never replays a protected request.
import registry from "../../config/public-routes.json" with { type: "json" };
import vercel from "../../vercel.json" with { type: "json" };
import { createReleaseSelection } from "./release-selection.mjs";
import { providerPaused } from "./release-parity.mjs";
import {
  SITE_ORIGIN,
  PUBLIC_API_RECEIVER_HEADER,
  PUBLIC_API_RECEIVER_VALUE,
  stripPublicApiReceiver
} from "./production-boundary.mjs";
import { isPublicAnalyticsPath, isPublicReadPath } from "./ssr-transport.ts";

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
const DENIED = new Set([401, 403, 429]);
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

// ASVS 2.2.1 / 4.1.3: same-origin browser calls from an existing Candidate
// tab must keep using the canonical Cloudflare Public API after Primary recovery.
// The primary SSR deployment is not the owner of these endpoints.
function isCanonicalPublicApiRequest(request, kind) {
  if (kind === "api") return true;
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  return (
    url.origin === SITE_ORIGIN &&
    isPublicAnalyticsPath(url.pathname) &&
    ["POST", "OPTIONS"].includes(request.method) &&
    !url.search &&
    !request.headers.has("Authorization") &&
    !request.headers.has("Range") &&
    (origin === null || origin === SITE_ORIGIN)
  );
}

function publicApiRequest(request) {
  const headers = new Headers({ Accept: "application/json" });
  for (const name of ["Origin", "Content-Type"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  // No caller cookies, credentials, forwarding or ingress assertions. The
  // binding adapter supplies trusted ingress; the existing API owns validation.
  return new Request(request, { headers, redirect: "manual" });
}

// CSP reporting is a separate handler, not a JSON analytics or complaint write.
// Like complaint, select its handler before dispatch without any write replay.
function isCspReportRuntimePath(request) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  return (
    url.origin === SITE_ORIGIN &&
    url.pathname === "/api/csp-report" &&
    !url.search &&
    request.method === "POST" &&
    !request.headers.has("Range") &&
    !request.headers.has("Authorization") &&
    (origin === null || origin === SITE_ORIGIN)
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
      (primary && DENIED.has(result.status)) ||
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
    if (kind !== "asset" || DENIED.has(result.status)) {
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
  verifyRelease,
  probeTimeout
} = {}) {
  let retryAt = 0;
  let probing = false;
  const release = verifyRelease && createReleaseSelection(verifyRelease, now, cooldown, probeTimeout);

  return async (request, handlers) => {
    const { primary, standby, witness } = handlers;
    const kind = publicFailoverKind(request);
    // No runtime probe or fallback for the shared API receiver. In particular,
    // a 429/5xx or ambiguous analytics outcome is final, not a second write.
    if (release && isCanonicalPublicApiRequest(request, kind)) {
      if (request.signal.aborted) return unavailable();
      witness?.select("canonical-public-api");
      const response = stripPublicApiReceiver(await standby(publicApiRequest(request)));
      // The canonical receiver is not an outage fallback. Only the selected
      // existing private binding's successful, no-store JSON response may
      // carry this gateway-owned provenance (not an upstream/caller assertion).
      if (
        response.ok &&
        /^application\/json(?:\s*;|$)/i.test(response.headers.get("Content-Type") || "") &&
        response.headers.get("Cache-Control") === "no-store" &&
        !response.headers.has("X-RCAT-Gateway") &&
        !response.headers.has("X-RCAT-Failover") &&
        !response.headers.has("X-Vercel-Error")
      ) {
        const headers = new Headers(response.headers);
        headers.set(PUBLIC_API_RECEIVER_HEADER, PUBLIC_API_RECEIVER_VALUE);
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
      }
      return response;
    }
    if (
      !kind &&
      !(release && (isCmsRuntimePath(request) || isComplaintRuntimePath(request) || isCspReportRuntimePath(request)))
    ) {
      witness?.select("primary-only");
      return primary(request, request.signal);
    }
    if (request.signal.aborted) return unavailable();

    const recovering = retryAt !== 0;
    const circuitOpen = () => retryAt !== 0 && (now() < retryAt || probing);
    async function selectRuntime() {
      if (circuitOpen()) {
        witness?.select("circuit-open");
        if (!kind) return standby(request);
        const previous = retryAt;
        const result = await fallback(request, kind, standby, undefined, "circuit-open");
        if (!probing && previous === retryAt && !result.headers.has("X-RCAT-Failover") && !request.signal.aborted) {
          retryAt = now();
          release?.invalidate();
        }
        return result;
      }

      // ASVS 2.3.1: choose before document rendering or forwarding any protected
      // body. In recovery the release probe itself coordinates concurrent callers.
      const verdict = await release.select(handlers, request.signal);
      if (request.signal.aborted) return unavailable();
      if (DENIED.has(verdict)) {
        witness?.select("release-denied");
        return new Response(null, { status: verdict, headers: { "Cache-Control": "no-store" } });
      }
      if (verdict !== "verified") {
        const paused = verdict === 402 || verdict === 503;
        // Leave the scalar pause witness available to callers already waiting.
        // Its original deadline must not slide forward with each waiter.
        if (paused) retryAt = release.deadline();
        const version = release.generation();
        const reason = paused
          ? "primary-" + verdict
          : verdict === "mismatch"
            ? "primary-version-mismatch"
            : "primary-release-unavailable";
        witness?.select(reason);
        const result = kind ? await fallback(request, kind, standby, undefined, reason) : await standby(request);
        // A failed fallback (including local ingress rejection) must not pin
        // subsequent visitors to an unavailable runtime. Never retry this POST.
        if (
          (kind ? !result.headers.has("X-RCAT-Failover") : result.status >= 500) &&
          !request.signal.aborted &&
          version === release.generation() &&
          (paused || verdict === "unavailable")
        ) {
          if (paused) retryAt = now();
          release.retryIfSettled();
        }
        return result;
      }
      retryAt = 0;
      witness?.select("primary-verified");
      return null;
    }
    if (release || circuitOpen()) {
      const selected = await selectRuntime();
      if (selected) return selected;
      if (request.signal.aborted) return unavailable();
    }
    const version = release?.generation();
    function failed(open) {
      if (version !== release?.generation() || request.signal.aborted) return;
      release?.invalidate();
      if (open) retryAt = now() + cooldown;
    }

    if (!kind) {
      try {
        const response = await primary(request, request.signal);
        if (providerPaused(response) || RETRYABLE.has(response.status)) failed(true);
        return response;
      } catch (error) {
        failed(true);
        throw error; // The mutation might have executed. Never replay it.
      }
    }

    const isProbe = recovering && !release;
    if (isProbe) probing = true;
    try {
      let response;
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]);
      try {
        response = await primary(request, signal);
      } catch {
        if (request.signal.aborted) return unavailable();
      }
      if (!response || providerPaused(response) || RETRYABLE.has(response.status)) {
        const paused = response && providerPaused(response);
        const reason = response ? "primary-" + response.status : "primary-network";
        witness?.select(reason);
        if (paused) failed(true);
        const result = await fallback(request, kind, standby, response, reason);
        if (!paused)
          failed((recovering || new URL(request.url).pathname === "/") && result.headers.has("X-RCAT-Failover"));
        return result;
      }
      if (isProbe) retryAt = 0;
      // A slow public read can outlive its witness. Keep explicit denials and
      // all protected operations final, even across a release change.
      if (release && !release.verified() && !DENIED.has(response.status)) {
        const replacement = await selectRuntime();
        if (replacement) {
          await cancel(response);
          return replacement;
        }
      }
      // A document served by the older standby may still request its exact
      // content-addressed asset after primary recovers. Only that namespace
      // can recover from a primary 404; ordinary 404/401/403/429 stay intact.
      if (
        kind === "asset" &&
        response.status === 404 &&
        /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$/.test(new URL(request.url).pathname)
      ) {
        witness?.select("asset-miss");
        return fallback(request, kind, standby, response, "asset-miss");
      }
      return response;
    } finally {
      if (isProbe) probing = false;
    }
  };
}
