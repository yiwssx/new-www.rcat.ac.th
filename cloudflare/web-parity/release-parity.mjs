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
    SHA.test(manifest.sha) &&
    FINGERPRINT.test(manifest.runtimeFingerprint)
  );
}

export function releaseParity(primary, candidate) {
  return (
    valid(primary, "vercel", "production") &&
    valid(candidate, "cloudflare", "candidate") &&
    primary.runtimeFingerprint === candidate.runtimeFingerprint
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

// Read only two fixed release metadata endpoints, not user cookies or request headers.
// The outer failover controller caches a positive result as a scalar per isolate.
export async function verifyPrimaryRelease({ primary, standby }, signal) {
  const boundedSignal = AbortSignal.any([signal, AbortSignal.timeout(3000)]);
  const request = (path) =>
    new Request(SITE_ORIGIN + path, {
      headers: { Accept: "application/json", "Cache-Control": "no-cache" },
      signal: boundedSignal,
      redirect: "error"
    });
  if (boundedSignal.aborted) return false;
  let abort;
  const timeout = new Promise((resolve) => {
    abort = () => resolve(false);
    boundedSignal.addEventListener("abort", abort, { once: true });
  });
  try {
    const check = Promise.all([
      primary(request("/rcat-release.json"), boundedSignal).then((r) => boundedManifest(r, boundedSignal)),
      standby(request("/assets/rcat-parity-release.json")).then((r) => boundedManifest(r, boundedSignal))
    ]).then(
      ([primaryManifest, candidateManifest]) => releaseParity(primaryManifest, candidateManifest),
      () => false
    );
    return await Promise.race([check, timeout]);
  } catch {
    return false;
  } finally {
    boundedSignal.removeEventListener("abort", abort);
  }
}
