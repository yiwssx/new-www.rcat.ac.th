/* global TextDecoder */
// Standby release evidence is deliberately distinct from the Vercel production witness.
// ASVS 2.2.1 / 15.3.1: allowlist fields, source identity, and a hashed local entry asset.
export const STANDBY_RELEASE_PATH = "/_rcat/standby-release.json";
const REPOSITORY = "yiwssx/new-www.rcat.ac.th";
const SHA_PATTERN = /^[0-9a-f]{40}$/;
const ENTRY_PATTERN = /^\/assets\/[a-zA-Z0-9_-]+-[a-zA-Z0-9_-]{6,}\.js$/;
const MAX_MANIFEST_BYTES = 2048;

export function standbyEntryPath(html) {
  const entry = html.match(/<script\b[^>]*\bsrc=["'](\/assets\/[^"']+\.js)["']/i)?.[1];
  if (!ENTRY_PATTERN.test(entry || "")) throw new Error("Missing hashed standby JavaScript entry");
  return entry;
}

export function createStandbyReleaseManifest(env, checkedOutSha, entry) {
  if (
    env.GITHUB_ACTIONS !== "true" ||
    env.GITHUB_REPOSITORY !== REPOSITORY ||
    env.GITHUB_REF !== "refs/heads/main" ||
    !SHA_PATTERN.test(checkedOutSha || "") ||
    checkedOutSha !== env.GITHUB_SHA ||
    !ENTRY_PATTERN.test(entry || "")
  ) {
    throw new Error("Standby release metadata does not match trusted GitHub main checkout");
  }
  return {
    schemaVersion: 1,
    provider: "cloudflare",
    mode: "standby-read-only",
    repository: REPOSITORY,
    ref: "main",
    sha: checkedOutSha,
    entry
  };
}

export function isStandbyReleaseManifest(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === 7 &&
    value.schemaVersion === 1 &&
    value.provider === "cloudflare" &&
    value.mode === "standby-read-only" &&
    value.repository === REPOSITORY &&
    value.ref === "main" &&
    typeof value.sha === "string" &&
    SHA_PATTERN.test(value.sha) &&
    typeof value.entry === "string" &&
    ENTRY_PATTERN.test(value.entry)
  );
}

export function matchesStandbyReleaseSha(manifest, expectedSha) {
  return (
    typeof expectedSha === "string" &&
    SHA_PATTERN.test(expectedSha) &&
    isStandbyReleaseManifest(manifest) &&
    manifest.sha === expectedSha
  );
}

export async function readStandbyReleaseManifest(response) {
  if (
    response.status !== 200 ||
    !/^application\/json(?:\s*;|\s*$)/i.test(response.headers.get("content-type") || "") ||
    !response.body
  ) {
    throw new Error("Standby release asset is unavailable or not JSON");
  }
  // Read only a bounded manifest; a SPA fallback, malformed asset, or oversized
  // upstream response must never be accepted as release evidence.
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let raw = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_MANIFEST_BYTES) throw new Error("Standby release manifest exceeds size limit");
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
    const manifest = JSON.parse(raw);
    if (!isStandbyReleaseManifest(manifest)) throw new Error("Invalid standby release manifest");
    return manifest;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
