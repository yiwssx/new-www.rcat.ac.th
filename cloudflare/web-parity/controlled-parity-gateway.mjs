// Source-only controlled gateway. No active route, DNS or existing gateway config changes.
import { createPublicFailover } from "./automatic-public-failover.mjs";
import { dispatchControlledParity } from "./controlled-parity-router.mjs";
import {
  SITE_ORIGIN,
  INGRESS_SECRET_HEADER,
  INGRESS_IP_HEADER,
  makeParityBindingRequest,
  validIngressIp,
  validIngressSecret
} from "./production-boundary.mjs";

function unavailable(reason) {
  return new Response(null, {
    status: 503,
    headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "X-RCAT-Gateway": reason }
  });
}

// Keep this pinned primary transport inside web-parity. Editing the active
// SaaS gateway path triggers the existing main-push deployment workflow.
// Manual modes never retry a selected request; auto mode only retries eligible public reads.
const PRIMARY_ORIGIN = "https://new-wwwrcatacth-rcat-it-dev-team.vercel.app";

async function fetchPrimary(original, fetchOrigin, signal = original.signal) {
  const incoming = new URL(original.url);
  // ASVS 1.2.2, 4.1.3, 12.2.1: fixed HTTPS origin, URL-parsed path and
  // query, remove untrusted routing metadata, then set our own bridge marker.
  const target = PRIMARY_ORIGIN + incoming.pathname + incoming.search;
  const outgoing = new Request(target, original);
  for (const header of ["Host", "X-Forwarded-Host", "Forwarded", INGRESS_SECRET_HEADER, INGRESS_IP_HEADER]) {
    outgoing.headers.delete(header);
  }
  outgoing.headers.set("X-RCAT-Origin-Bridge", "rcat-origin-v1");
  const restrictedApi =
    incoming.pathname === "/api/cms-auth" ||
    incoming.pathname.startsWith("/api/cms-auth/") ||
    incoming.pathname === "/api/admin-proxy" ||
    incoming.pathname.startsWith("/api/admin-proxy/") ||
    incoming.pathname === "/api/apps-script-proxy";
  // Preserve cross-site origins for Vercel auth/CSRF enforcement.
  if (
    restrictedApi &&
    outgoing.headers.get("Origin") === SITE_ORIGIN &&
    outgoing.headers.get("Sec-Fetch-Site")?.toLowerCase() !== "cross-site"
  ) {
    outgoing.headers.set("Origin", PRIMARY_ORIGIN);
  }
  const response = await fetchOrigin(outgoing, { redirect: "manual", signal });
  if (response.status >= 300 && response.status < 400 && response.headers.has("Location")) {
    const redirect = new URL(response.headers.get("Location"), target);
    if (
      redirect.hostname === incoming.hostname &&
      redirect.pathname === incoming.pathname &&
      redirect.search === incoming.search
    ) {
      await response.body?.cancel().catch(() => undefined);
      return new Response("Vercel origin redirects to the same Gateway URL.", {
        status: 508,
        headers: { "Cache-Control": "no-store", "X-RCAT-Gateway": "canonical-loop" }
      });
    }
  }
  return response;
}

// Only the actual Cloudflare edge handler may supply the client IP. Caller
// forwarding and mode headers are not trusted. The provider field gate must
// confirm CF-Connecting-IP survives the actual SaaS/O2O ingress topology.
const auto = createPublicFailover();

export function handleControlledParityGateway(
  request,
  env,
  { fetchOrigin = globalThis.fetch, trustedClientIp, automatic = auto } = {}
) {
  if (new URL(request.url).origin !== SITE_ORIGIN) return unavailable("wrong-hostname");
  const primary = (original, signal) => fetchPrimary(original, fetchOrigin, signal);
  const standby = async (original) => {
    if (!validIngressIp(trustedClientIp)) return unavailable("standby-ingress-rejected");
    if (!validIngressSecret(env?.PARITY_INGRESS_SECRET) || typeof env?.PARITY?.fetch !== "function")
      return unavailable("runtime-unconfigured");
    return env.PARITY.fetch(makeParityBindingRequest(original, env.PARITY_INGRESS_SECRET, trustedClientIp));
  };
  if (env?.PARITY_MODE === "auto") {
    // Protected/non-eligible requests retain exact-one-runtime dispatch.
    try {
      return Promise.resolve(automatic(request, { primary, standby })).catch(() => unavailable("runtime-exception"));
    } catch {
      return unavailable("runtime-exception");
    }
  }
  return dispatchControlledParity(request, { mode: env?.PARITY_MODE, primary, standby });
}

export default {
  fetch(request, env) {
    // Fail closed without genuine provider edge metadata. Cross-zone Worker
    // subrequests may replace the client address; do not treat the sentinel as a visitor.
    return handleControlledParityGateway(request, env, {
      trustedClientIp: request.cf && !request.cf.worker ? request.headers.get("CF-Connecting-IP") : null
    });
  }
};
