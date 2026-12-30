// Source-only controlled gateway. No active route, DNS or existing gateway config changes.
import registry from "../../config/public-routes.json" with { type: "json" };
import { createPublicFailover, publicFailoverKind } from "./automatic-public-failover.mjs";
import { verifyPrimaryRelease } from "./release-parity.mjs";
import { dispatchControlledParity } from "./controlled-parity-router.mjs";
import {
  SITE_ORIGIN,
  INGRESS_SECRET_HEADER,
  INGRESS_IP_HEADER,
  PUBLIC_API_RECEIVER_HEADER,
  stripPublicApiReceiver,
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
const INDEXABLE_STATIC_ROUTES = new Set(
  registry.routes.filter((route) => route.indexable === true).map(({ path }) => path)
);

function restorePublicIndexing(request, response) {
  // Vercel's generated project URL adds a bare noindex even on Production.
  // The same-host gateway must not leak this alias-only directive onto the
  // canonical public site. Preserve all application directives and all other
  // responses; never normalize the standby path or read/buffer a response body.
  const url = new URL(request.url);
  const path = url.pathname;
  const kind = publicFailoverKind(request);
  const media = response.headers.get("Content-Type") || "";
  const document =
    kind === "document" &&
    (INDEXABLE_STATIC_ROUTES.has(path) || /^\/(?:content|organization)\/[^/]+$/.test(path)) &&
    /^text\/html(?:\s*;|$)/i.test(media);
  // The public sitemap adapter emits this XML media type and runtime mode.
  // Do not normalize a query variant, an API alias, or an unrelated XML body.
  const sitemap =
    kind === "sitemap" &&
    path === "/sitemap.xml" &&
    url.search === "" &&
    /^application\/xml(?:\s*;|$)/i.test(media) &&
    ["live", "memory-cache", "last-known-good", "static-fallback"].includes(
      response.headers.get("X-RCAT-Sitemap-Mode")
    ) &&
    !response.headers.has("Set-Cookie");
  if (
    response.status !== 200 ||
    !(document || sitemap) ||
    response.headers.get("X-Robots-Tag")?.trim().toLowerCase() !== "noindex" ||
    response.headers.has("X-Vercel-Error") ||
    response.headers.has("X-RCAT-Gateway") ||
    response.headers.has("X-RCAT-Failover")
  ) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.delete("X-Robots-Tag");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function fetchPrimary(original, fetchOrigin, signal = original.signal) {
  const incoming = new URL(original.url);
  // ASVS 1.2.2, 4.1.3, 12.2.1: fixed HTTPS origin, URL-parsed path and
  // query, remove untrusted routing metadata, then set our own bridge marker.
  const target = PRIMARY_ORIGIN + incoming.pathname + incoming.search;
  const outgoing = new Request(target, original);
  for (const header of [
    "Host",
    "X-Forwarded-Host",
    "Forwarded",
    INGRESS_SECRET_HEADER,
    INGRESS_IP_HEADER,
    PUBLIC_API_RECEIVER_HEADER
  ]) {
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
  return stripPublicApiReceiver(restorePublicIndexing(original, response));
}

// Only the actual Cloudflare edge handler may supply the client IP. Caller
// forwarding and mode headers are not trusted. The provider field gate must
// confirm CF-Connecting-IP survives the actual SaaS/O2O ingress topology.
const auto = createPublicFailover({ verifyRelease: verifyPrimaryRelease });

export function handleControlledParityGateway(
  request,
  env,
  { fetchOrigin = globalThis.fetch, trustedClientIp, automatic = auto, witness } = {}
) {
  if (new URL(request.url).origin !== SITE_ORIGIN) return unavailable("wrong-hostname");
  const primary = (original, signal) => {
    const receiver = new URL(original.url).pathname === "/rcat-release.json" ? "primaryProbe" : "primary";
    const observedFetch = witness
      ? (outgoing, options) => witness.dispatch(receiver, () => fetchOrigin(outgoing, options))
      : fetchOrigin;
    return fetchPrimary(original, observedFetch, signal);
  };
  const standby = async (original) => {
    if (!validIngressIp(trustedClientIp)) {
      witness?.reject("standby-ingress-rejected");
      return unavailable("standby-ingress-rejected");
    }
    if (!validIngressSecret(env?.PARITY_INGRESS_SECRET) || typeof env?.PARITY?.fetch !== "function") {
      witness?.reject("runtime-unconfigured");
      return unavailable("runtime-unconfigured");
    }
    const forwarded = makeParityBindingRequest(original, env.PARITY_INGRESS_SECRET, trustedClientIp);
    const send = () => env.PARITY.fetch(forwarded);
    const response = await (witness
      ? witness.dispatch(
          new URL(original.url).pathname === "/assets/rcat-parity-release.json" ? "candidateProbe" : "candidate",
          send
        )
      : send());
    return stripPublicApiReceiver(response);
  };
  if (env?.PARITY_MODE === "auto") {
    // Protected/non-eligible requests retain exact-one-runtime dispatch.
    try {
      return Promise.resolve(automatic(request, { primary, standby, witness })).catch(() =>
        unavailable("runtime-exception")
      );
    } catch {
      return unavailable("runtime-exception");
    }
  }
  witness?.select(env?.PARITY_MODE);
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
