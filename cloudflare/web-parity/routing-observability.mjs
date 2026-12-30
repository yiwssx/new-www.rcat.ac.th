// ASVS 16.2.1: finite diagnostic dimensions only. Never log a request,
// response, headers, URL, arbitrary upstream reason, exception message or body.
// Provider version and termination outcomes are joined from platform metrics.
import registry from "../../config/public-routes.json" with { type: "json" };
import { providerPaused } from "./release-parity.mjs";

const paths = new Set([
  ...registry.routes.map(({ path }) => path),
  "/login",
  "/activate-account",
  "/reset-password",
  "/admin",
  "/api/admin-proxy",
  "/api/apps-script-proxy",
  "/api/health-aggregation",
  "/api/complaint",
  "/api/csp-report",
  "/api/public/home",
  "/api/public/shell",
  "/api/public/content",
  "/api/public/search",
  "/api/public/programs",
  "/api/public/documents",
  "/api/public/events",
  "/api/public/organization",
  "/api/public/visitor-stats",
  "/api/public/eservice-status",
  "/api/public/site-view",
  "/api/public/presence",
  "/api/public/content-view",
  "/api/public/runtime-incident",
  "/sitemap.xml",
  "/robots.txt",
  "/_rcat/saas-health",
  "/rcat-release.json",
  "/assets/rcat-parity-release.json"
]);
const methods = new Set(["GET", "HEAD", "POST", "OPTIONS", "PUT", "PATCH", "DELETE"]);
const reasons = new Set([
  "canonical-public-api",
  "primary-verified",
  "primary-only",
  "circuit-open",
  "release-denied",
  "primary-402",
  "primary-502",
  "primary-503",
  "primary-504",
  "primary-network",
  "primary-version-mismatch",
  "primary-release-unavailable",
  "asset-miss",
  "wrong-hostname",
  "standby-ingress-rejected",
  "runtime-unconfigured",
  "runtime-exception",
  "public-failover-unavailable",
  "canonical-loop",
  "candidate-ingress-rejected",
  "primary",
  "standby",
  "public-api",
  "ssr",
  "sitemap",
  "protected",
  "private-csr",
  "asset"
]);
const receivers = ["primary", "candidate", "primaryProbe", "candidateProbe", "publicApi", "assets"];
const limits = new Set([
  "ssr-read-count",
  "ssr-snapshot-bytes",
  "ssr-total-bytes",
  "ssr-html-bytes",
  "public-api-response-bytes"
]);
const modes = new Set(["auto", "primary", "standby"]);
function routeTemplate(request) {
  try {
    const path = new URL(request.url).pathname;
    if (paths.has(path)) return path;
    for (const prefix of ["/api/public/content", "/api/public/organization", "/content", "/organization"])
      if (path.startsWith(prefix + "/")) return prefix + "/:slug";
    if (path.startsWith("/api/cms-auth/")) return "/api/cms-auth/:action";
    if (path.startsWith("/api/")) return "/api/:other";
    if (path.startsWith("/admin/")) return "/admin/:path";
    if (path.startsWith("/assets/")) return "/assets/:asset";
    if (path.startsWith("/fonts/")) return "/fonts/:asset";
    if (/^\/[^/]+$/.test(path)) return "/:legacy";
  } catch {
    /* Invalid input never enters diagnostics. */
  }
  return "/:other";
}
function statusCode(response) {
  const status = response?.status;
  return Number.isInteger(status) && status >= 100 && status <= 599 ? status : 0;
}
function knownReason(value) {
  return reasons.has(value) ? value : "none";
}
function outcome(status, reason, paused) {
  if (
    reason === "wrong-hostname" ||
    reason === "standby-ingress-rejected" ||
    reason === "candidate-ingress-rejected" ||
    [401, 403, 429].includes(status)
  )
    return "denied";
  if (paused) return "provider-pause";
  if (status >= 500 || !status) return "unavailable";
  if (status === 404) return "not-found";
  if (status >= 400) return "client-error";
  if (status >= 300) return "redirect";
  return "ok";
}

// Request-scoped scalars only; no extra subrequests, stream reads, timers,
// identifiers, or shared state. The provider sampling policy bounds persistence.
export function createRoutingWitness(request, layer, mode, emit = (event) => console.info(event)) {
  const base = {
    layer: layer === "gateway" ? "gateway" : "candidate",
    mode: modes.has(mode) ? mode : "none",
    route: routeTemplate(request),
    method: methods.has(request.method) ? request.method : "OTHER"
  };
  let selection = "none";
  let rejection = "none";
  let final = false;
  let limitEmitted = false;
  const counters = Object.fromEntries(
    receivers.map((name) => [name, { calls: 0, status: 0, failures: 0, paused: false }])
  );
  function safeEmit(event) {
    try {
      emit(event);
    } catch {
      /* Diagnostic failure cannot change request outcome. */
    }
  }
  return {
    select(value) {
      selection = knownReason(value);
    },
    reject(value) {
      rejection = knownReason(value);
    },
    async dispatch(receiver, operation) {
      const counter = Object.hasOwn(counters, receiver) ? counters[receiver] : null;
      if (!counter) return operation();
      counter.calls = Math.min(counter.calls + 1, 255);
      try {
        const response = await operation();
        counter.status = statusCode(response);
        counter.paused ||= receiver.startsWith("primary") && providerPaused(response);
        return response;
      } catch (error) {
        counter.failures = Math.min(counter.failures + 1, 255);
        throw error;
      }
    },
    limit(value) {
      // A stream may exceed its limit after HTTP headers have been returned.
      // Emit at most one separate application-limit event, never relabel a
      // provider CPU/OOM termination as an application budget failure.
      if (!limitEmitted && limits.has(value)) {
        limitEmitted = true;
        safeEmit({ event: "rcat.parity.limit.v1", ...base, limit: value });
      }
    },
    finish(response) {
      if (final) return;
      final = true;
      const status = statusCode(response);
      const gatewayReason = knownReason(response?.headers.get("X-RCAT-Gateway"));
      const failoverReason = knownReason(response?.headers.get("X-RCAT-Failover"));
      const reason = gatewayReason !== "none" ? gatewayReason : rejection;
      const paused = Boolean(response && providerPaused(response));
      safeEmit({
        event: "rcat.parity.request.v1",
        ...base,
        selection,
        reason,
        attemptRejection: rejection,
        failoverReason,
        status,
        outcome: outcome(status, reason, paused),
        observedDispatches: Object.values(counters).reduce((total, entry) => total + entry.calls, 0),
        receivers: counters
      });
    }
  };
}
