// Binding-only production candidate; no deployment or route activation from this source.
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
export default {
  async fetch(request: Request, env: CandidateEnv) {
    const url = new URL(request.url);
    const trustedIp = trustedCandidateIp(request, env.PARITY_INGRESS_SECRET);
    if (url.origin !== ORIGIN || !trustedIp)
      return new Response(null, {
        status: 404,
        headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" }
      });
    if (url.pathname.startsWith("/api/public/")) return handlePublicApiCandidate(request, env, trustedIp);
    if (url.pathname === "/sitemap.xml") return handleSitemapCandidate(request, env);
    if (isProtectedCandidatePath(url.pathname)) {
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
    if (isPrivateCsrCandidatePath(url.pathname)) return handlePrivateCsrCandidate(request, env);
    const staticPath =
      ROOT_ASSETS.has(url.pathname) || /^\/(?:assets|fonts)\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*$/.test(url.pathname);
    if (url.origin !== ORIGIN || !staticPath) return handlePublicSsrCandidate(request, env);

    // ASVS 2.2.1: fixed public namespaces and read-only requests; no caller headers or query forwarded.
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" } });
    if (!env.ASSETS) return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
    const asset = await env.ASSETS.fetch(new Request(ORIGIN + url.pathname, { method: request.method }));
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
};
