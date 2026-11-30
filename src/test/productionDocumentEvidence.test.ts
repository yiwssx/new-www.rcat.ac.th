// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { describeUnexpectedDocumentResponse } from "../../tests/production/documentResponseEvidence";

function fixture(status: number, headers: Record<string, string | undefined> = {}, body = "") {
  return {
    status: () => status,
    headerValue: vi.fn(async (name: string) => headers[name] ?? null),
    text: vi.fn(async () => body)
  };
}

describe("production document failure evidence", () => {
  it("does not inspect successful responses or add a network request", async () => {
    const response = fixture(200);
    expect(await describeUnexpectedDocumentResponse(response, "home")).toBe("");
    expect(response.headerValue).not.toHaveBeenCalled();
    expect(response.text).not.toHaveBeenCalled();
  });

  it("retains bounded provider correlation markers and classifies the gateway body without exposing it", async () => {
    const body = '{"error":"Selected runtime unavailable; automatic retry is disabled"}';
    const response = fixture(
      503,
      {
        "cf-ray": "1234567890abcdef-IAD",
        "x-vercel-id": "iad1::iad1::abcde-123",
        "x-rcat-request-id": "aeb01abe-1234-4567-89ab-aabbccddeeff",
        "content-type": "application/json; charset=utf-8",
        "content-length": String(body.length)
      },
      body
    );
    const evidence = JSON.parse(await describeUnexpectedDocumentResponse(response, "search"));
    expect(evidence).toMatchObject({
      route: "search",
      status: 503,
      cfRay: "1234567890abcdef-IAD",
      vercelId: "iad1::iad1::abcde-123",
      requestId: "aeb01abe-1234-4567-89ab-aabbccddeeff",
      bodyMarker: "matches-gateway-unavailable"
    });
    expect(JSON.stringify(evidence)).not.toContain("automatic retry");
  });

  it.each([
    "wrong-hostname",
    "canonical-loop",
    "runtime-unconfigured",
    "runtime-exception",
    "standby-ingress-rejected"
  ])("retains only an allowlisted gateway marker (%s)", async (marker) => {
    const response = fixture(503, { "x-rcat-gateway": marker });
    expect(JSON.parse(await describeUnexpectedDocumentResponse(response, "home")).gatewayMarker).toBe(marker);
    expect(response.text).not.toHaveBeenCalled();
  });

  it("classifies the known plain SSR error without equating it with confirmed origin", async () => {
    const response = fixture(503, { "content-type": "text/plain", "content-length": "19" }, "Service Unavailable");
    expect(JSON.parse(await describeUnexpectedDocumentResponse(response, "home")).bodyMarker).toBe(
      "matches-ssr-unavailable"
    );
  });

  it("redacts untrusted headers and never copies raw error bodies into diagnostics", async () => {
    const response = fixture(
      503,
      {
        "cf-ray": "1234567890abcdef-IAD\n",
        "x-vercel-id": "bearer-token",
        "x-rcat-request-id": "session-secret",
        "x-rcat-gateway": "unknown-secret",
        "content-type": "text/plain",
        "content-length": "16"
      },
      "private-data-123"
    );
    const detail = await describeUnexpectedDocumentResponse(response, "documents");
    expect(detail).not.toMatch(/secret|token|private-data/);
    expect(JSON.parse(detail)).toMatchObject({
      status: 503,
      cfRay: null,
      vercelId: null,
      requestId: null,
      gatewayMarker: null,
      bodyMarker: "other"
    });
  });

  it.each([
    { "content-type": "text/html", "content-length": "100" },
    { "content-type": "text/plain", "content-length": "2048" },
    { "content-type": "text/plain" },
    { "content-type": "text/plain", "content-length": "16", "content-encoding": "gzip" }
  ])("does not consume unsupported or unbounded bodies (%j)", async (headers) => {
    const response = fixture(503, headers);
    expect(JSON.parse(await describeUnexpectedDocumentResponse(response, "home")).bodyMarker).toBe("not-inspected");
    expect(response.text).not.toHaveBeenCalled();
  });

  it("does not expose a diagnostic body-read error", async () => {
    const response = fixture(503, { "content-type": "text/plain", "content-length": "19" });
    response.text.mockRejectedValue(new Error("private-response-data"));
    const detail = await describeUnexpectedDocumentResponse(response, "home");
    expect(JSON.parse(detail).bodyMarker).toBe("unavailable");
    expect(detail).not.toContain("private-response-data");
  });

  it("preserves missing response and diagnostic read failures as failure evidence", async () => {
    expect(JSON.parse(await describeUnexpectedDocumentResponse(null, "home")).status).toBeNull();
    const response = fixture(503);
    response.headerValue.mockRejectedValue(new Error("secret"));
    const detail = await describeUnexpectedDocumentResponse(response, "login");
    expect(JSON.parse(detail).status).toBe(503);
    expect(detail).not.toContain("secret");
  });
});
