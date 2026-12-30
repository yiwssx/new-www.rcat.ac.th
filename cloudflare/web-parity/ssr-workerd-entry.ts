// Binding-only production candidate; no deployment or route activation from this source.
import { createRoutingWitness } from "./routing-observability.mjs";
import { handlePublicSsrCandidate } from "./ssr-candidate";
import { handleProtectedCandidate, isProtectedCandidatePath } from "./protected-candidate.mjs";
import { handlePrivateCsrCandidate, isPrivateCsrCandidatePath } from "./private-csr-candidate.mjs";
import { handleSitemapCandidate } from "./sitemap-candidate.mjs";
import { handlePublicApiCandidate, type PublicApiServiceBinding } from "./ssr-transport";

import {
  CANONICAL_API_ORIGIN,
  SITE_ORIGIN as ORIGIN,
  createProductionFetch,
  trustedCandidateIp
} from "./production-boundary.mjs";

interface CandidateEnv {
  PUBLIC_API?: PublicApiServiceBinding;
  CANONICAL_API?: PublicApiServiceBinding;
  ASSETS?: PublicApiServiceBinding;
  PARITY_INGRESS_SECRET?: string;
  CMS_AUTH_PROXY_SECRET?: string;
  GOOGLE_APPS_SCRIPT_URL?: string;
  APPS_SCRIPT_BRIDGE_TOKEN?: string;
  COMPLAINT_API_URI?: string;
}
const ROOT_ASSETS = new Set(["/rcat-logo-128.png", "/mourning-ribbon.svg", "/favicon.ico", "/robots.txt"]);

// This exact entry is built and run in offline Workerd with synthetic bindings.
// Production must retain workers_dev=false, preview_urls=false and no routes.
type Witness = ReturnType<typeof createRoutingWitness>;

async function dispatchCandidate(request: Request, env: CandidateEnv, witness: Witness) {
  const url = new URL(request.url);
  const trustedIp = trustedCandidateIp(request, env.PARITY_INGRESS_SECRET);
  if (url.origin !== ORIGIN || !trustedIp) {
    witness.reject("candidate-ingress-rejected");
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" }
    });
  }
  const publicAPI = env.PUBLIC_API;
  // Only wrap the original fixed binding; no new I/O, retries or data.
  const observedEnv =
    publicAPI && typeof publicAPI.fetch === "function"
      ? { PUBLIC_API: { fetch: (r: Request) => witness.dispatch("publicApi", () => publicAPI.fetch(r)) } }
      : { PUBLIC_API: publicAPI };
  if (url.pathname.startsWith("/api/public/")) {
    witness.select("public-api");
    const result = await handlePublicApiCandidate(request, observedEnv, trustedIp, witness.limit);
    if (result.status === 503 && (!publicAPI || typeof publicAPI.fetch !== "function"))
      witness.reject("runtime-unconfigured");
    return result;
  }
  if (url.pathname === "/sitemap.xml") {
    witness.select("sitemap");
    const result = await handleSitemapCandidate(request, observedEnv);
    if (result.status === 503 && (!publicAPI || typeof publicAPI.fetch !== "function"))
      witness.reject("runtime-unconfigured");
    return result;
  }
  if (isProtectedCandidatePath(url.pathname)) {
    witness.select("protected");
    return handleProtectedCandidate(request, {
      env: {
        CLOUDFLARE_ADMIN_API_URL: CANONICAL_API_ORIGIN,
        CMS_AUTH_PROXY_SECRET: env.CMS_AUTH_PROXY_SECRET,
        GOOGLE_APPS_SCRIPT_URL: env.GOOGLE_APPS_SCRIPT_URL,
        APPS_SCRIPT_BRIDGE_TOKEN: env.APPS_SCRIPT_BRIDGE_TOKEN,
        COMPLAINT_API_URI: env.COMPLAINT_API_URI
      },
      trustedClientIp: trustedIp,
      fetchImpl: createProductionFetch(env, request.signal)
    });
  }
  if (isPrivateCsrCandidatePath(url.pathname)) {
    witness.select("private-csr");
    return handlePrivateCsrCandidate(request, env);
  }
  const staticPath =
    ROOT_ASSETS.has(url.pathname) || /^\/(?:assets|fonts)\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*$/.test(url.pathname);
  if (url.origin !== ORIGIN || !staticPath) {
    witness.select("ssr");
    const result = await handlePublicSsrCandidate(request, observedEnv, witness.limit);
    if (result.status === 503 && (!publicAPI || typeof publicAPI.fetch !== "function"))
      witness.reject("runtime-unconfigured");
    return result;
  }
  witness.select("asset");

  // ASVS 2.2.1: fixed public namespaces and read-only requests; no caller headers or query forwarded.
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" } });
  const assets = env.ASSETS;
  if (!assets) {
    witness.reject("runtime-unconfigured");
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const asset = await witness.dispatch("assets", () =>
    assets.fetch(new Request(ORIGIN + url.pathname, { method: request.method }))
  );
  if (asset.status !== 200 || /text\/html/i.test(asset.headers.get("content-type") || ""))
    return new Response(null, { status: asset.status === 404 ? 404 : 503, headers: { "Cache-Control": "no-store" } });
  const headers = new Headers(asset.headers);
  headers.delete("Set-Cookie");
  headers.set("X-RCAT-SSR-Asset", "candidate");
  headers.set("X-Content-Type-Options", "nosniff");
  if (url.pathname === "/assets/rcat-parity-release.json") {
    headers.set("Cache-Control", "no-store");
    headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return new Response(request.method === "HEAD" ? null : asset.body, { status: 200, headers });
}

export default {
  async fetch(request: Request, env: CandidateEnv) {
    const witness = createRoutingWitness(request, "candidate", "none");
    try {
      const response = await dispatchCandidate(request, env, witness);
      witness.finish(response);
      return response;
    } catch (error) {
      witness.reject("runtime-exception");
      witness.finish(null);
      throw error;
    }
  }
};
