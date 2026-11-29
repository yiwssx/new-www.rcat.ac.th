// Offline candidate: serve the exact built public CSR shell only on the existing Vercel private routes.
// No deployed Worker/gateway imports this module. Auth and capabilities still belong to the protected API.
import vercel from "../../vercel.json" with { type: "json" };

const ORIGIN = "https://www.rcat.ac.th";
const SHELL = ORIGIN + "/index.html"; // Standalone Vite build; Vercel renames this same file to csr.html.
const routes = vercel.rewrites.filter(({ destination }) => destination === "/csr.html").map(({ source }) => source);
const globalHeaders = vercel.headers.find(({ source }) => source === "/(.*)").headers;

export function isPrivateCsrCandidatePath(pathname) {
  // ASVS 2.2.1: derive exact paths and the existing admin wildcard, not a global SPA fallback.
  return routes.some((route) => {
    if (route === "/admin/:path*") return /^\/admin(?:\/[A-Za-z0-9_-]+)+\/?$/.test(pathname);
    return !route.includes(":") && pathname === route;
  });
}

function shellHeaders() {
  // ASVS 3.4: preserve the canonical CSR browser policy, not the nonce-bearing public SSR policy.
  const headers = new Headers(globalHeaders.map(({ key, value }) => [key, value]));
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  return headers;
}

function failure(status) {
  const headers = shellHeaders();
  if (status === 405) headers.set("Allow", "GET, HEAD");
  return new Response(null, { status, headers });
}

export async function handlePrivateCsrCandidate(request, env) {
  const url = new URL(request.url);
  if (
    url.origin !== ORIGIN ||
    !isPrivateCsrCandidatePath(url.pathname) ||
    [...url.searchParams.keys()].some((key) => key.startsWith("_rcat") || key === "_vercel_share")
  )
    return failure(404);
  if (request.method !== "GET" && request.method !== "HEAD") return failure(405);
  if (typeof env?.ASSETS?.fetch !== "function") return failure(503);
  try {
    // ASVS 3.2.1 / 4.2: fetch only the fixed build asset; no caller query/cookie/auth/forwarding headers.
    const asset = await env.ASSETS.fetch(new Request(SHELL, { method: request.method, signal: request.signal }));
    if (asset.status !== 200 || !/^text\/html(?:\s*;|$)/i.test(asset.headers.get("content-type") || "")) {
      await asset.body?.cancel().catch(() => undefined);
      return failure(503);
    }
    const headers = shellHeaders();
    // Never copy asset cache metadata, cookies, redirects or framing headers to the private document.
    headers.set("Content-Type", "text/html; charset=utf-8");
    headers.set("X-RCAT-CSR-Mode", "candidate-private");
    return new Response(request.method === "HEAD" ? null : asset.body, { status: 200, headers });
  } catch {
    return failure(503);
  }
}
