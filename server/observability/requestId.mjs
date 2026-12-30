import { randomUUID } from "node:crypto";

export const RCAT_REQUEST_ID_HEADER = "X-RCAT-Request-ID";

const REQUEST_ID_SYMBOL = Symbol.for("rcat.request-id");
const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export function isValidRequestId(value) {
  return typeof value === "string" && REQUEST_ID_PATTERN.test(value);
}

export function getNodeRequestId(request) {
  const value = request?.[REQUEST_ID_SYMBOL];
  return isValidRequestId(value) ? value.toLowerCase() : "";
}

export function ensureNodeRequestId(request, response, options = {}) {
  const existing = getNodeRequestId(request);
  const createId = options.createId ?? randomUUID;
  const requestId = existing || createId().toLowerCase();

  if (!isValidRequestId(requestId)) {
    throw new Error("request ID generator returned an invalid value");
  }

  if (request && !existing) {
    Object.defineProperty(request, REQUEST_ID_SYMBOL, {
      configurable: false,
      enumerable: false,
      value: requestId,
      writable: false
    });
  }

  if (response && typeof response.setHeader === "function") {
    response.setHeader(RCAT_REQUEST_ID_HEADER, requestId);
  }

  return requestId;
}

export function getSafeRequestPathname(value) {
  try {
    return new URL(value || "/", "https://request.invalid").pathname;
  } catch {
    return "/invalid-request-url";
  }
}

// Fixed resource names from the existing Admin route policy. Dynamic segments
// are never logged, even if an upstream handler accepts them as an identifier.
const ADMIN_LOG_RESOURCES = new Set([
  "backup",
  "capabilities",
  "carousel",
  "content",
  "dashboard-summary",
  "documents",
  "events",
  "external-services",
  "home-sections",
  "media",
  "media-bridge-authorization",
  "menu",
  "organization",
  "public-content-contract",
  "public-document-contract",
  "settings",
  "snapshot",
  "users",
  "visitor-stats"
]);
const LOG_METHODS = new Set(["GET", "HEAD", "POST", "OPTIONS", "PUT", "PATCH", "DELETE"]);
const LOG_ERROR_NAMES = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "ReferenceError",
  "AbortError",
  "TimeoutError"
]);
function operationalRouteTemplate(value) {
  const path = getSafeRequestPathname(value);
  const match = /^\/api\/admin\/([^/]+)(\/.*)?$/.exec(path);
  if (match && ADMIN_LOG_RESOURCES.has(match[1])) return "/api/admin/" + match[1] + (match[2] ? "/:path" : "");
  if (path === "/api/admin-proxy" || path === "/invalid-request-url") return path;
  return "/:other";
}

export function logOperationalError({
  component,
  error,
  event,
  logger = console.error,
  method,
  pathname,
  requestId,
  status
}) {
  const payload = {
    level: "error",
    event,
    component,
    requestId,
    method: LOG_METHODS.has(String(method || "").toUpperCase()) ? String(method).toUpperCase() : "UNKNOWN",
    pathname: operationalRouteTemplate(pathname),
    ...(Number.isInteger(status) && status >= 100 && status <= 599 ? { status } : {}),
    errorName: error instanceof Error && LOG_ERROR_NAMES.has(error.name) ? error.name : "Error"
  };

  logger(JSON.stringify(payload));
}
