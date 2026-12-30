import { SITE_ORIGIN } from "./production-boundary.mjs";

const REPO = "yiwssx/new-www.rcat.ac.th";
const SHA = /^[0-9a-f]{40}$/;
const FINGERPRINT = /^[0-9a-f]{64}$/;

function valid(manifest, provider, environment) {
  return (
    manifest?.schemaVersion === 1 &&
    manifest.provider === provider &&
    manifest.environment === environment &&
    manifest.repository === REPO &&
    manifest.ref === "main" &&
    typeof manifest.sha === "string" &&
    SHA.test(manifest.sha) &&
    typeof manifest.runtimeFingerprint === "string" &&
    FINGERPRINT.test(manifest.runtimeFingerprint)
  );
}

function compareReleases(primary, candidate) {
  if (!valid(primary, "vercel", "production") || !valid(candidate, "cloudflare", "candidate")) return "unavailable";
  return primary.runtimeFingerprint === candidate.runtimeFingerprint ? "verified" : "mismatch";
}

export function releaseParity(primary, candidate) {
  return compareReleases(primary, candidate) === "verified";
}

export function providerPaused(response) {
  const marker = response.headers.get("x-vercel-error");
  return (
    (response.status === 503 && marker === "DEPLOYMENT_PAUSED") ||
    (response.status === 402 && marker === "DEPLOYMENT_DISABLED")
  );
}

async function boundedManifest(response, signal) {
  if (
    response.status !== 200 ||
    !/^application\/json(?:\s*;|$)/i.test(response.headers.get("Content-Type") || "") ||
    !response.body
  ) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  const reader = response.body.getReader();
  const abort = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  const decoder = new TextDecoder();
  let size = 0;
  let json = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) return null;
      json += decoder.decode(value, { stream: true });
    }
    return signal.aborted ? null : JSON.parse(json + decoder.decode());
  } finally {
    signal.removeEventListener("abort", abort);
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

// Anonymous metadata only. A missing/invalid manifest cannot prove a version mismatch.
// Keep explicit provider pauses distinct for the existing outage witnesses.
export async function verifyPrimaryRelease({ primary, standby }, signal) {
  const request = (path) =>
    new Request(SITE_ORIGIN + path, {
      headers: { Accept: "application/json", "Cache-Control": "no-cache" },
      signal,
      redirect: "manual"
    });
  if (signal.aborted) return "unavailable";
  const readPrimary = async () => {
    const response = await primary(request("/rcat-release.json"), signal);
    if (providerPaused(response) || [401, 403, 429].includes(response.status)) {
      void response.body?.cancel().catch(() => undefined);
      return { status: response.status };
    }
    return { manifest: await boundedManifest(response, signal) };
  };
  const readCandidate = async () => boundedManifest(await standby(request("/assets/rcat-parity-release.json")), signal);
  const originRead = readPrimary().catch(() => null);
  const candidateRead = readCandidate().catch(() => null);
  const origin = await originRead;
  if (signal.aborted) return "unavailable";
  // A stalled Candidate must not turn an explicit Primary denial into a retry.
  if (origin?.status) return origin.status;
  const backup = await candidateRead;
  return signal.aborted ? "unavailable" : compareReleases(origin?.manifest, backup);
}
