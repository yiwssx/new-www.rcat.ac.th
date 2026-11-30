// This is browser-test evidence only. Never log response bodies, cookies, query
// strings, arbitrary header values or credentials. ASVS 2.2.1, 16.2.1–16.2.5.
type DocumentRoute = "home" | "documents" | "search" | "organization" | "login" | "admin-auth-boundary";

type DocumentResponse = {
  status(): number;
  headerValue(name: string): Promise<string | null>;
  text(): Promise<string>;
};

const gatewayUnavailable = '{"error":"Selected runtime unavailable; automatic retry is disabled"}';
const vercelSsrUnavailable = "Service Unavailable";

export async function describeUnexpectedDocumentResponse(response: DocumentResponse | null, route: DocumentRoute) {
  const status = response?.status() ?? null;
  if (status === 200) return "";

  // This helper does not dispatch another request or change the assertion.
  // Classifications are evidence, not proof of which provider originated a 503.
  const evidence = {
    route,
    status,
    observedAt: new Date().toISOString(),
    cfRay: null as string | null,
    vercelId: null as string | null,
    requestId: null as string | null,
    gatewayMarker: null as string | null,
    bodyMarker: "not-inspected"
  };

  if (!response) return JSON.stringify(evidence);
  const received = response;

  async function readHeader(name: string) {
    try {
      return await received.headerValue(name);
    } catch {
      return null;
    }
  }

  const [cfRay, vercelId, requestId, gatewayMarker, contentType, contentLength, contentEncoding] = await Promise.all(
    [
      "cf-ray",
      "x-vercel-id",
      "x-rcat-request-id",
      "x-rcat-gateway",
      "content-type",
      "content-length",
      "content-encoding"
    ].map(readHeader)
  );

  // Provider correlation identifiers have strict syntactic allowlists.
  if (cfRay && cfRay === cfRay.trim() && /^[0-9a-f]{16}-[A-Z]{3}$/.test(cfRay)) evidence.cfRay = cfRay;
  if (vercelId && vercelId === vercelId.trim() && /^[a-z]{3}[0-9]::(?:[a-z]{3}[0-9]::)?[a-z0-9-]{1,80}$/.test(vercelId))
    evidence.vercelId = vercelId;
  if (requestId && requestId === requestId.trim() && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId))
    evidence.requestId = requestId;
  if (
    gatewayMarker &&
    [
      "wrong-hostname",
      "canonical-loop",
      "runtime-unconfigured",
      "runtime-exception",
      "standby-ingress-rejected"
    ].includes(gatewayMarker)
  )
    evidence.gatewayMarker = gatewayMarker;

  // Inspect only small, identity-encoded plain text/JSON 503s; emit a fixed
  // marker even when the upstream body contains arbitrary data. No body is logged.
  const mediaType = contentType?.split(";", 1)[0]?.trim().toLowerCase();
  const boundedLength = contentLength !== null && /^[0-9]{1,4}$/.test(contentLength) && Number(contentLength) <= 1024;
  if (
    status === 503 &&
    boundedLength &&
    (!contentEncoding || contentEncoding === "identity") &&
    (mediaType === "text/plain" || mediaType === "application/json")
  ) {
    try {
      const body = await response.text();
      evidence.bodyMarker =
        body === gatewayUnavailable
          ? "matches-gateway-unavailable"
          : body === vercelSsrUnavailable
            ? "matches-ssr-unavailable"
            : "other";
    } catch {
      evidence.bodyMarker = "unavailable";
    }
  }
  return JSON.stringify(evidence);
}
