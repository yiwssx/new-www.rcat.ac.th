// F3c: source-only, bounded Fetch-to-existing-handler parity candidate.
// No deployed Worker imports this module. No default outbound fetch or global env mutation.
import { isIP } from "node:net";
import { CMS_AUTH_ROUTE_TABLE, handleCmsAuthDispatch } from "../../server/cmsAuth/dispatcher.mjs";
import { handleAdminProxyRequest } from "../../server/adminProxy/handlers.mjs";
import { handleAppsScriptProxyRequest } from "../../server/appsScriptProxy/handler.mjs";
import { handleComplaintRequest } from "../../server/complaint/handler.mjs";
import { handleCspReportRequest } from "../../server/cspReport/handler.mjs";
import { handleHealthAggregationRequest } from "../../server/healthAggregation/handler.mjs";
import { ensureNodeRequestId } from "../../server/observability/requestId.mjs";

const ORIGIN = "https://www.rcat.ac.th";
const AUTH_PATHS = new Set(CMS_AUTH_ROUTE_TABLE.map((route) => route.publicPath));
const HANDLERS = new Map([
  ["/api/admin-proxy", handleAdminProxyRequest],
  ["/api/apps-script-proxy", handleAppsScriptProxyRequest],
  ["/api/complaint", handleComplaintRequest],
  ["/api/csp-report", handleCspReportRequest],
  ["/api/health-aggregation", handleHealthAggregationRequest]
]);
const BROWSER_HEADERS = [
  "accept",
  "content-type",
  "cookie",
  "origin",
  "user-agent",
  "x-rcat-csrf-token",
  "x-rcat-expected-revision"
];
// Bound ordinary protected responses; the canonical authorized backup attachment
// uses a separate streaming seam after the shared handler has validated the request.
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const FETCH_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function failure(status, requestId) {
  return Response.json(
    {
      error:
        status === 502
          ? "Protected request outcome unavailable; do not automatically retry"
          : "Protected route unavailable"
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "X-Content-Type-Options": "nosniff",
        ...(requestId ? { "X-RCAT-Request-ID": requestId } : {})
      }
    }
  );
}

function makeNodeRequest(request, url, trustedClientIp) {
  // ASVS 4.1.3: reconstruct forwarding metadata from the canonical URL and server-owned context.
  const headers = { host: url.host, "x-forwarded-host": url.host, "x-forwarded-proto": "https" };
  if (typeof trustedClientIp === "string" && isIP(trustedClientIp)) headers["x-forwarded-for"] = trustedClientIp;
  for (const name of BROWSER_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers[name] = value;
  }
  return {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    async *[Symbol.asyncIterator]() {
      if (!request.body) return;
      // Existing handlers own route-specific byte, JSON, file, auth and CSRF validation.
      // ASVS 2.2.2: do not pre-parse the body or synthesize a second authority.
      yield* request.body;
    }
  };
}

function makeNodeResponse(method) {
  const headers = new Headers();
  const chunks = [];
  let length = 0;
  let ended = false;
  let failed = false;
  let stream = null;
  const response = {
    statusCode: 200,
    headersSent: false,
    setHeader(name, value) {
      if (response.headersSent) throw new Error("Response already committed");
      headers.delete(name);
      for (const entry of Array.isArray(value) ? value : [value]) headers.append(name, String(entry));
    },
    status(statusCode) {
      response.statusCode = statusCode;
      return response;
    },
    write(chunk) {
      if (ended || failed) throw new Error("Response already closed");
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      length += bytes.byteLength;
      // ASVS 2.2.1: bound the buffered parity adapter on actual bytes.
      if (length > MAX_RESPONSE_BYTES) {
        failed = true;
        throw new RangeError("Protected response budget exceeded");
      }
      response.headersSent = true;
      chunks.push(bytes);
      return true;
    },
    // Transfer ownership directly: Fetch consumes the upstream stream with backpressure,
    // and cancellation/error propagate without accumulating a second full export.
    // ASVS 2.2.1: only the shared admin handler can select this seam.
    streamBody(body) {
      if (ended || failed || response.headersSent || length !== 0 || !body || body.locked)
        throw new Error("Cannot transfer protected response body");
      stream = body;
      ended = true;
      response.headersSent = true;
    },
    end(chunk) {
      if (chunk !== undefined && chunk !== null) response.write(chunk);
      ended = true;
      response.headersSent = true;
    },
    destroy() {
      failed = true;
      ended = true;
    },
    toFetchResponse() {
      if (!ended || failed) return failure(502, headers.get("x-rcat-request-id"));
      headers.set("Cache-Control", "no-store");
      headers.set("X-Robots-Tag", "noindex, nofollow");
      headers.set("X-Content-Type-Options", "nosniff");
      for (const name of [
        "content-length",
        "transfer-encoding",
        "connection",
        "cdn-cache-control",
        "vercel-cdn-cache-control",
        "cloudflare-cdn-cache-control",
        "surrogate-control"
      ])
        headers.delete(name);
      const noBody = method === "HEAD" || [204, 205, 304].includes(response.statusCode);
      return new Response(noBody ? null : (stream ?? (length === 0 ? null : Buffer.concat(chunks, length))), {
        status: response.statusCode,
        headers
      });
    }
  };
  return response;
}

export function isProtectedCandidatePath(pathname) {
  return AUTH_PATHS.has(pathname) || HANDLERS.has(pathname);
}

export async function handleProtectedCandidate(request, { env, fetchImpl, trustedClientIp } = {}) {
  const url = new URL(request.url);
  const auth = AUTH_PATHS.has(url.pathname);
  const handler = HANDLERS.get(url.pathname);
  // ASVS 1.2.2 / 2.2.1: direct canonical routes only; never interpret provider rewrite metadata.
  if (
    url.origin !== ORIGIN ||
    (!auth && !handler) ||
    [...url.searchParams.keys()].some((key) => key.startsWith("_rcat") || key === "_vercel_share")
  )
    return failure(404);
  if (url.pathname !== "/api/admin-proxy" && url.search) return failure(404);
  if (!env || typeof fetchImpl !== "function") return failure(503);

  const nodeRequest = makeNodeRequest(request, url, trustedClientIp);
  const response = makeNodeResponse(request.method);
  const requestId = ensureNodeRequestId(nodeRequest, response);
  // Explicit single handler selection. Never retry a request on another runtime or substitute a successful response.
  // The shared handlers retain their own approved upstream protocols, auth, lifecycle, revision and bridge rules.
  const options = {
    env,
    async fetchImpl(input, init = {}) {
      // Workerd rejects the Fetch "error" redirect mode at Request construction.
      // ASVS 1.2.2 / 4.1.3: emulate it with one manual dispatch and reject redirect responses;
      // never downgrade to follow or forward a protected request to a redirect target.
      const rejectRedirect = init.redirect === "error";
      const target = new URL(input);
      // Google ContentService returns its output at a one-time googleusercontent
      // URL. Follow only that read-only result, never replay the original POST or
      // send bridge credentials/complaint data to a redirect destination.
      const appsScriptPost =
        init.redirect === "follow" &&
        init.method === "POST" &&
        target.origin === "https://script.google.com" &&
        /^\/macros\/s\/[^/]+\/exec$/.test(target.pathname);
      const signal = init.signal ? AbortSignal.any([request.signal, init.signal]) : request.signal;
      const upstream = await fetchImpl(input, {
        ...init,
        ...(rejectRedirect || appsScriptPost ? { redirect: "manual" } : {}),
        signal
      });
      if (
        appsScriptPost &&
        (FETCH_REDIRECT_STATUSES.has(upstream.status) || upstream.redirected || upstream.type === "opaqueredirect")
      ) {
        const location = upstream.headers.get("location");
        await upstream.body?.cancel().catch(() => undefined);
        if (upstream.redirected || ![302, 303].includes(upstream.status) || !location)
          throw new TypeError("Apps Script write redirect rejected");
        const resultUrl = new URL(location);
        if (
          resultUrl.origin !== "https://script.googleusercontent.com" ||
          resultUrl.pathname !== "/macros/echo" ||
          resultUrl.username ||
          resultUrl.password ||
          resultUrl.hash
        )
          throw new TypeError("Apps Script result origin rejected");
        const result = await fetchImpl(resultUrl, {
          method: "GET",
          headers: { Accept: "application/json" },
          redirect: "manual",
          signal
        });
        if (FETCH_REDIRECT_STATUSES.has(result.status) || result.redirected || result.type === "opaqueredirect") {
          await result.body?.cancel().catch(() => undefined);
          throw new TypeError("Apps Script result redirect rejected");
        }
        return result;
      }
      if (
        rejectRedirect &&
        (FETCH_REDIRECT_STATUSES.has(upstream.status) || upstream.type === "opaqueredirect" || upstream.redirected)
      ) {
        await upstream.body?.cancel().catch(() => undefined);
        throw new TypeError("Protected upstream redirect rejected");
      }
      return upstream;
    }
  };
  try {
    if (auth) {
      const handlers = Object.fromEntries(
        CMS_AUTH_ROUTE_TABLE.map((route) => [route.id, (req, res, opts) => route.handler(req, res, { ...opts, env })])
      );
      await handleCmsAuthDispatch(nodeRequest, response, { fetchImpl: options.fetchImpl, handlers });
    } else {
      await handler(nodeRequest, response, options);
    }
    return response.toFetchResponse();
  } catch {
    // A write may already have executed. No fallback, retry, or fabricated success.
    return failure(502, requestId);
  }
}
