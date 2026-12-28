// Cloudflare's documented Access service-token JWT has no human subject.
// Pin the reviewed path-only application and dedicated non-secret Client ID.
// https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/
// https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
export const FACEBOOK_IMPORT_ACCESS_AUD = "ca5e6d8fcb17deaebc23f8f2cc93956aef435ec85c7464bc6fa2a5b77b1cadb5";
const ISSUER = "https://rcat-101.cloudflareaccess.com";
const JWKS = ISSUER + "/cdn-cgi/access/certs";
const CLIENT_ID = "75ae0877b1c317e993e377f1aaf7a4b6.access";
const CACHE_MS = 5 * 60 * 1000;
const ROTATION_COOLDOWN_MS = 10 * 1000;
const MAX_JWKS = 64 * 1024;
type JsonObject = Record<string, unknown>;
export type AccessJwtResult =
  | "PASS"
  | "JWT_FORMAT_REFUSED"
  | "JWT_ISSUER_REFUSED"
  | "JWT_AUDIENCE_REFUSED"
  | "JWT_IDENTITY_REFUSED"
  | "JWT_TIME_REFUSED"
  | "JWT_JWKS_TRANSPORT_REFUSED"
  | "JWT_JWKS_RESPONSE_REFUSED"
  | "JWT_KID_REFUSED"
  | "JWT_SIGNATURE_REFUSED";
class JwksTransportRefused extends Error {}

function object(value: unknown): JsonObject {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid JSON object");
  return value as JsonObject;
}
function decode(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("invalid base64url");
  const bytes = atob(
    value
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(value.length / 4) * 4, "=")
  );
  return Uint8Array.from(bytes, (ch) => ch.charCodeAt(0));
}
function decodeJson(part: string) {
  return object(JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(decode(part))));
}
function validKid(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}
function integer(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}
async function loadKeys(fetcher: typeof fetch) {
  let response: Response;
  try {
    response = await fetcher(JWKS, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000)
    });
  } catch {
    throw new JwksTransportRefused();
  }
  if (!response.ok || Number(response.headers.get("content-length") || 0) > MAX_JWKS) throw new Error("JWKS refused");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("JWKS missing");
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });
  let length = 0;
  let json = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > MAX_JWKS) throw new Error("JWKS oversized");
      json += decoder.decode(value, { stream: true });
    }
    json += decoder.decode();
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const keys = object(JSON.parse(json)).keys;
  if (!Array.isArray(keys) || keys.length < 1 || keys.length > 16) throw new Error("invalid JWKS");
  const result = new Map<string, CryptoKey>();
  for (const raw of keys) {
    const key = object(raw);
    if (
      !validKid(key.kid) ||
      result.has(key.kid) ||
      key.kty !== "RSA" ||
      key.alg !== "RS256" ||
      key.use !== "sig" ||
      typeof key.n !== "string" ||
      typeof key.e !== "string"
    )
      throw new Error("invalid JWK");
    const modulus = decode(key.n);
    if (modulus.length < 256 || modulus.length > 1024 || decode(key.e).length > 8) throw new Error("invalid RSA key");
    result.set(
      key.kid,
      await crypto.subtle.importKey(
        "jwk",
        { kty: "RSA", n: key.n, e: key.e, alg: "RS256", ext: true },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"]
      )
    );
  }
  return result;
}

// Cache only public signing keys, not assertions or claims, and refresh once on a
// previously unknown key after a short cooldown to accommodate Access key rotation.
export function createFacebookImportAccessVerifier(
  fetcher: typeof fetch = (...args) => fetch(...args),
  clock = Date.now
) {
  let cache: { keys: Map<string, CryptoKey>; fetched: number } | undefined;
  let pending: Promise<void> | undefined;
  async function refresh() {
    if (!pending) {
      pending = loadKeys(fetcher)
        .then((keys) => {
          cache = { keys, fetched: clock() };
        })
        .finally(() => {
          pending = undefined;
        });
    }
    await pending;
  }
  async function signingKey(kid: string) {
    if (!cache || clock() - cache.fetched >= CACHE_MS) await refresh();
    else if (!cache.keys.has(kid) && clock() - cache.fetched >= ROTATION_COOLDOWN_MS) await refresh();
    return cache?.keys.get(kid);
  }
  return async (assertion: string): Promise<AccessJwtResult> => {
    let header: JsonObject;
    let payload: JsonObject;
    let signature: Uint8Array<ArrayBuffer>;
    let signed: Uint8Array<ArrayBuffer>;
    try {
      if (assertion.length > 8192) return "JWT_FORMAT_REFUSED";
      const parts = assertion.split(".");
      if (parts.length !== 3) return "JWT_FORMAT_REFUSED";
      const [headerPart, payloadPart, signaturePart] = parts;
      header = decodeJson(headerPart);
      if (
        header.alg !== "RS256" ||
        !validKid(header.kid) ||
        (header.typ !== undefined && header.typ !== "JWT") ||
        header.crit !== undefined ||
        header.jku !== undefined ||
        header.jwk !== undefined ||
        header.x5u !== undefined
      )
        return "JWT_FORMAT_REFUSED";
      payload = decodeJson(payloadPart);
      signature = decode(signaturePart);
      signed = new Uint8Array(new TextEncoder().encode(headerPart + "." + payloadPart));
    } catch {
      return "JWT_FORMAT_REFUSED";
    }
    const now = Math.floor(clock() / 1000);
    if (payload.iss !== ISSUER) return "JWT_ISSUER_REFUSED";
    if (!Array.isArray(payload.aud) || !payload.aud.includes(FACEBOOK_IMPORT_ACCESS_AUD)) return "JWT_AUDIENCE_REFUSED";
    if (payload.type !== "app" || payload.sub !== "" || payload.common_name !== CLIENT_ID)
      return "JWT_IDENTITY_REFUSED";
    if (
      !integer(payload.exp) ||
      payload.exp <= now ||
      !integer(payload.iat) ||
      payload.iat <= 0 ||
      payload.iat > now + 30 ||
      payload.iat >= payload.exp ||
      (payload.nbf !== undefined && (!integer(payload.nbf) || payload.nbf > now))
    )
      return "JWT_TIME_REFUSED";
    let key: CryptoKey | undefined;
    try {
      key = await signingKey(header.kid as string);
    } catch (error) {
      return error instanceof JwksTransportRefused ? "JWT_JWKS_TRANSPORT_REFUSED" : "JWT_JWKS_RESPONSE_REFUSED";
    }
    if (!key) return "JWT_KID_REFUSED";
    try {
      return (await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, signed))
        ? "PASS"
        : "JWT_SIGNATURE_REFUSED";
    } catch {
      return "JWT_SIGNATURE_REFUSED";
    }
  };
}

export const verifyFacebookImportAccessAssertion = createFacebookImportAccessVerifier();
