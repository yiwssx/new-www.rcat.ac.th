// Source-only release boundary. No credentials, default API fallback or direct D1 binding.
import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

export const SITE_ORIGIN = "https://www.rcat.ac.th";
export const CANONICAL_API_ORIGIN = "https://rcat-public-api-preview.rcat-digital.workers.dev";
export const PUBLIC_API_RECEIVER_HEADER = "X-RCAT-Public-API-Receiver";
export const PUBLIC_API_RECEIVER_VALUE = "candidate";
export const INGRESS_SECRET_HEADER = "X-RCAT-Parity-Ingress";
export const INGRESS_IP_HEADER = "X-RCAT-Parity-Client-IP";
const CROSS_ZONE_IP = "2a06:98c0:3600::103";
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const MEDIA_RESOURCES = new Set([
  "media",
  "media-delete",
  "media-upload-start",
  "media-upload-chunk",
  "media-upload-status"
]);
const MAX_EXTERNAL_BYTES = 8 * 1024 * 1024;
const MAX_EXTERNAL_CALLS = 32;

export function stripPublicApiReceiver(response) {
  if (!response.headers.has(PUBLIC_API_RECEIVER_HEADER)) return response;
  const headers = new Headers(response.headers);
  headers.delete(PUBLIC_API_RECEIVER_HEADER);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export function validIngressSecret(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(value);
}

export function validIngressIp(value) {
  if (typeof value !== "string" || isIP(value) === 0) return false;
  try {
    return isIP(value) !== 6 || new URL("https://[" + value + "]").hostname !== "[" + CROSS_ZONE_IP + "]";
  } catch {
    return false;
  }
}

// ASVS 4.1.3: the ingress secret is independent of the CMS credential.
// Both a private binding-only deployment and this check are mandatory.
export function trustedCandidateIp(request, secret) {
  const supplied = request.headers.get(INGRESS_SECRET_HEADER);
  const ip = request.headers.get(INGRESS_IP_HEADER);
  if (!validIngressSecret(secret) || !validIngressSecret(supplied) || !validIngressIp(ip)) return null;
  const expected = Buffer.from(secret);
  const actual = Buffer.from(supplied);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return ip;
}

export function makeParityBindingRequest(request, secret, trustedIp) {
  if (new URL(request.url).origin !== SITE_ORIGIN || !validIngressSecret(secret) || !validIngressIp(trustedIp))
    throw new TypeError("Parity ingress not configured");
  const forwarded = new Request(request, { redirect: "manual" });
  // Never pass a caller's ingress assertion or forwarding headers downstream.
  for (const name of [
    INGRESS_SECRET_HEADER,
    INGRESS_IP_HEADER,
    PUBLIC_API_RECEIVER_HEADER,
    "cf-connecting-ip",
    "x-forwarded-for",
    "x-real-ip",
    "x-forwarded-host",
    "x-vercel-forwarded-for",
    "forwarded",
    "x-rcat-cms-auth-proxy-secret"
  ])
    forwarded.headers.delete(name);
  forwarded.headers.set(INGRESS_SECRET_HEADER, secret);
  forwarded.headers.set(INGRESS_IP_HEADER, trustedIp);
  return forwarded;
}

function configuredScript(value) {
  try {
    const url = new URL(value);
    return url.origin === "https://script.google.com" &&
      /^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function isFacebookHost(host) {
  return ["facebook.com", "fbcdn.net", "fbsbx.com"].some((domain) => host === domain || host.endsWith("." + domain));
}

function cleanHttpsUrl(input) {
  const url = new URL(input);
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash || url.href.length > 16384)
    throw new TypeError("Outbound URL rejected");
  return url;
}

function classifyExternal(url, method, media, complaint) {
  if (url.origin === "https://script.google.com" && method === "POST") {
    const base = url.origin + url.pathname;
    if (base === complaint && !url.search) return "complaint";
    if (base === media && url.searchParams.size === 1 && MEDIA_RESOURCES.has(url.searchParams.get("resource")))
      return "media";
  }
  if (url.origin === "https://script.googleusercontent.com" && url.pathname === "/macros/echo" && method === "GET")
    return "result";
  if (
    url.origin === "https://api.github.com" &&
    method === "GET" &&
    [
      "/repos/yiwssx/new-www.rcat.ac.th/actions/runs?branch=main&per_page=100",
      "/repos/yiwssx/new-www.rcat.ac.th/commits/main/status"
    ].includes(url.pathname + url.search)
  )
    return "github";
  if (method === "GET" && isFacebookHost(url.hostname)) return "facebook";
  throw new TypeError("Outbound destination rejected");
}

function boundedExternalResponse(response) {
  if (!response.body) return response;
  let bytes = 0;
  const body = response.body.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > MAX_EXTERNAL_BYTES) throw new RangeError("Outbound response budget exceeded");
        controller.enqueue(chunk);
      }
    })
  );
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

// ASVS 1.2.2 / 2.2.1 / 4.1.3: only explicitly permitted upstreams.
// Canonical API calls never use the public Internet, even on binding failure.
// Only read-only Facebook redirects are followed here; Apps Script result
// redirects are handled by protected-candidate and must never replay a POST.
export function createProductionFetch(env, requestSignal, externalFetch = globalThis.fetch) {
  const media = configuredScript(env.GOOGLE_APPS_SCRIPT_URL);
  const complaint = configuredScript(env.COMPLAINT_API_URI);
  let externalCalls = 0;
  let externalDeadline;
  return async (input, init = {}) => {
    const url = cleanHttpsUrl(input);
    const method = String(init.method || "GET").toUpperCase();
    const signal = init.signal ? AbortSignal.any([requestSignal, init.signal]) : requestSignal;
    signal.throwIfAborted();
    if (url.origin === CANONICAL_API_ORIGIN) {
      if (
        !/^\/api\/(?:admin|internal\/cms-auth)\//.test(url.pathname) ||
        typeof env.CANONICAL_API?.fetch !== "function"
      )
        throw new TypeError("Canonical API binding unavailable");
      return env.CANONICAL_API.fetch(new Request(url, { ...init, redirect: "manual", signal }));
    }
    const kind = classifyExternal(url, method, media, complaint);
    // Secrets sharing the same endpoint are not allowed: keep complaint separate.
    if ((kind === "media" || kind === "complaint") && media && media === complaint)
      throw new TypeError("Apps Script endpoints must be distinct");
    const safeHeaders = new Headers();
    for (const name of ["accept", "content-type", "user-agent", "referer", "x-github-api-version"]) {
      const value = new Headers(init.headers).get(name);
      if (value !== null) safeHeaders.set(name, value);
    }
    // Bound total external time and count per request, including redirects.
    externalDeadline ??= AbortSignal.timeout(30_000);
    const deadline = AbortSignal.any([signal, externalDeadline]);
    let destination = url;
    for (let redirects = 0; ; redirects++) {
      if (++externalCalls > MAX_EXTERNAL_CALLS) throw new RangeError("Outbound call budget exceeded");
      deadline.throwIfAborted();
      const response = await externalFetch(destination, {
        method,
        headers: safeHeaders,
        ...(method === "POST" ? { body: init.body } : {}),
        redirect: "manual",
        signal: deadline
      });
      if (response.redirected || response.type === "opaqueredirect") {
        await response.body?.cancel().catch(() => undefined);
        throw new TypeError("Unexpected outbound redirect");
      }
      if (!REDIRECTS.has(response.status)) return boundedExternalResponse(response);
      // Only the existing protected adapter may interpret a Google POST redirect.
      if (kind === "media" || kind === "complaint") return response;
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => undefined);
      if (kind !== "facebook" || init.redirect !== "follow" || !location || redirects >= 3)
        throw new TypeError("Outbound redirect rejected");
      destination = cleanHttpsUrl(new URL(location, destination));
      if (classifyExternal(destination, "GET", media, complaint) !== "facebook")
        throw new TypeError("Outbound redirect destination rejected");
    }
  };
}
