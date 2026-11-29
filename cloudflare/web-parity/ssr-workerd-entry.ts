// Only used by the offline workerd smoke. No deploy workflow imports this module.
import { handlePublicSsrCandidate } from "./ssr-candidate";
import { handleProtectedCandidate, isProtectedCandidatePath } from "./protected-candidate.mjs";
import { handlePrivateCsrCandidate, isPrivateCsrCandidatePath } from "./private-csr-candidate.mjs";
import { handleSitemapCandidate } from "./sitemap-candidate.mjs";
import { handlePublicApiCandidate, type PublicApiServiceBinding } from "./ssr-transport";

const ORIGIN = "https://www.rcat.ac.th";
const ROOT_ASSETS = new Set(["/rcat-logo-128.png", "/mourning-ribbon.svg", "/favicon.ico"]);

// Exercise actual Workers Assets without handing a missing file or protected URL
// to the CSR index. This is a test-only integration adapter, not production routing.
export default {
  async fetch(
    request: Request,
    env: {
      PUBLIC_API?: PublicApiServiceBinding;
      ASSETS?: PublicApiServiceBinding;
      PROTECTED_FIXTURE?: PublicApiServiceBinding;
    }
  ) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/public/")) return handlePublicApiCandidate(request, env, "192.0.2.17");
    if (url.pathname === "/sitemap.xml") return handleSitemapCandidate(request, env);
    if (isProtectedCandidatePath(url.pathname)) {
      const fixture = env.PROTECTED_FIXTURE;
      // Explicit synthetic credentials/URLs for the local test harness only; no default network.
      if (!fixture) return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
      return handleProtectedCandidate(request, {
        env: {
          CLOUDFLARE_ADMIN_API_URL: "https://canonical-fixture.invalid",
          CMS_AUTH_PROXY_SECRET: "fixture-secret-not-real".repeat(2),
          GOOGLE_APPS_SCRIPT_URL: "https://script.google.com/macros/s/fixture-media/exec",
          APPS_SCRIPT_BRIDGE_TOKEN: "fixture-bridge-token",
          COMPLAINT_API_URI: "https://script.google.com/macros/s/fixture-complaint/exec"
        },
        trustedClientIp: "192.0.2.17",
        fetchImpl: (input: string | URL, init: RequestInit) => fixture.fetch(new Request(input, init))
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
    headers.set("X-RCAT-SSR-Asset", "candidate");
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(request.method === "HEAD" ? null : asset.body, { status: 200, headers });
  }
};
