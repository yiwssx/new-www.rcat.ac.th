// The existing hostname-locked SaaS Worker identity; do not attach a new route.
// No caller-selected runtime, no direct public Candidate and no automatic write replay.
import { handleControlledParityGateway } from "./controlled-parity-gateway.mjs";
import { SITE_ORIGIN, validIngressIp, validIngressSecret } from "./production-boundary.mjs";

import { createRoutingWitness } from "./routing-observability.mjs";

const LEGACY_HEALTH_ORIGIN = "https://rcat-saas-gateway.rcat-digital.workers.dev";

function dispatchLiveGateway(request, env, { fetchOrigin = globalThis.fetch, automatic, witness } = {}) {
  const url = new URL(request.url);
  const trustedClientIp =
    request.cf && !request.cf.worker && validIngressIp(request.headers.get("CF-Connecting-IP"))
      ? request.headers.get("CF-Connecting-IP")
      : null;
  // Keep the existing health endpoint only; never echo IP, secret or other credentials.
  if (
    request.method === "GET" &&
    url.pathname === "/_rcat/saas-health" &&
    !url.search &&
    [SITE_ORIGIN, LEGACY_HEALTH_ORIGIN].includes(url.origin)
  ) {
    const configured =
      ["primary", "standby", "auto"].includes(env?.PARITY_MODE) &&
      validIngressSecret(env?.PARITY_INGRESS_SECRET) &&
      typeof env?.PARITY?.fetch === "function";
    return Response.json(
      {
        service: "rcat-saas-gateway",
        configured,
        mode: configured ? env.PARITY_MODE : "unavailable",
        trustedIngress: url.origin === SITE_ORIGIN && Boolean(trustedClientIp)
      },
      {
        status: configured ? 200 : 503,
        headers: {
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex",
          ...(!configured ? { "X-RCAT-Gateway": "runtime-unconfigured" } : {})
        }
      }
    );
  }
  if (url.origin !== SITE_ORIGIN)
    return new Response(null, {
      status: 503,
      headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "X-RCAT-Gateway": "wrong-hostname" }
    });
  return handleControlledParityGateway(request, env, { fetchOrigin, trustedClientIp, automatic, witness });
}

export function handleLiveGateway(request, env, options = {}) {
  if (!options.diagnostic) return dispatchLiveGateway(request, env, options);
  const witness = createRoutingWitness(request, "gateway", env?.PARITY_MODE, options.diagnostic);
  return (async () => {
    try {
      const response = await dispatchLiveGateway(request, env, { ...options, witness });
      witness.finish(response);
      return response;
    } catch (error) {
      witness.reject("runtime-exception");
      witness.finish();
      throw error;
    }
  })();
}

export default {
  fetch(request, env) {
    return handleLiveGateway(request, env, { diagnostic: (event) => console.info(event) });
  }
};
