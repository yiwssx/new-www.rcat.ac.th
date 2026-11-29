// Source-only controlled gateway. No active route, DNS or existing gateway config changes.
import { createSaasPrimaryFetcher } from "../web-failover/saas-gateway-worker.mjs";
import { dispatchControlledParity } from "./controlled-parity-router.mjs";
import {
  SITE_ORIGIN,
  INGRESS_SECRET_HEADER,
  INGRESS_IP_HEADER,
  makeParityBindingRequest,
  validIngressIp,
  validIngressSecret
} from "./production-boundary.mjs";

function unavailable() {
  return new Response(null, {
    status: 503,
    headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" }
  });
}

// Only the actual Cloudflare edge handler may supply the client IP. Caller
// forwarding and mode headers are not trusted. The provider field gate must
// confirm CF-Connecting-IP survives the actual SaaS/O2O ingress topology.
export function handleControlledParityGateway(request, env, { fetchOrigin = globalThis.fetch, trustedClientIp } = {}) {
  if (new URL(request.url).origin !== SITE_ORIGIN) return unavailable();
  const fetchPrimary = createSaasPrimaryFetcher(fetchOrigin, { confirmSessionRead: false });
  return dispatchControlledParity(request, {
    mode: env?.PARITY_MODE,
    primary: (original) => {
      const forwarded = new Request(original);
      forwarded.headers.delete(INGRESS_SECRET_HEADER);
      forwarded.headers.delete(INGRESS_IP_HEADER);
      return fetchPrimary(forwarded);
    },
    standby: async (original) => {
      if (
        !validIngressIp(trustedClientIp) ||
        !validIngressSecret(env?.PARITY_INGRESS_SECRET) ||
        typeof env?.PARITY?.fetch !== "function"
      )
        return unavailable();
      return env.PARITY.fetch(makeParityBindingRequest(original, env.PARITY_INGRESS_SECRET, trustedClientIp));
    }
  });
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
