// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createFacebookImportAccessVerifier, FACEBOOK_IMPORT_ACCESS_AUD } from "../src/auth/facebookImportAccessJwt";

const issuer = "https://rcat-101.cloudflareaccess.com";
const now = Date.parse("2026-12-28T09:20:00Z");
const client = "75ae0877b1c317e993e377f1aaf7a4b6.access";
const seconds = now / 1000;
const claims = {
  iss: issuer,
  aud: [FACEBOOK_IMPORT_ACCESS_AUD],
  type: "app",
  sub: "",
  common_name: client,
  iat: seconds - 30,
  exp: seconds + 3600
};
const enc = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

async function fixture(kid: string) {
  const pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"]
  )) as CryptoKeyPair;
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid, use: "sig", alg: "RS256" };
  async function sign(payload: Record<string, unknown> = {}, header: Record<string, unknown> = {}) {
    const prefix = enc({ alg: "RS256", kid, typ: "JWT", ...header }) + "." + enc({ ...claims, ...payload });
    const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(prefix));
    return prefix + "." + Buffer.from(signature).toString("base64url");
  }
  return { jwk, sign };
}
function getKeys(keys: unknown[]) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(String(input)).toBe(issuer + "/cdn-cgi/access/certs");
    expect(init?.headers).toEqual({ Accept: "application/json" });
    expect(init?.redirect).toBe("error");
    return Response.json({ keys });
  });
}

describe("exact signed Access machine assertion", () => {
  it("accepts the documented machine claims signed by the pinned issuer key, without human identity", async () => {
    const f = await fixture("key-one");
    const fetcher = getKeys([f.jwk]);
    const verify = createFacebookImportAccessVerifier(fetcher, () => now);
    expect(await verify(await f.sign())).toBe("PASS");
    expect(await verify(await f.sign())).toBe("PASS");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("rejects human identity, foreign issuer/audience/client ID, expired/future/malformed claims and algorithms before JWKS", async () => {
    const f = await fixture("key-one");
    const fetcher = getKeys([f.jwk]);
    const verify = createFacebookImportAccessVerifier(fetcher, () => now);
    for (const payload of [
      { sub: "human", common_name: undefined, email: "fixture@example.test" },
      { common_name: "wrong.access" },
      { iss: issuer + ".evil.test" },
      { aud: ["wrong"] },
      { aud: FACEBOOK_IMPORT_ACCESS_AUD },
      { type: "org" },
      { exp: seconds },
      { exp: "not-a-number" },
      { exp: undefined },
      { iat: seconds + 60 },
      { iat: undefined },
      { iat: seconds + 10, exp: seconds + 5 },
      { nbf: seconds + 1 },
      { nbf: "invalid" }
    ])
      expect(await verify(await f.sign(payload))).not.toBe("PASS");
    for (const header of [
      { alg: "none" },
      { alg: "HS256" },
      { kid: "" },
      { typ: "other" },
      { jku: "https://evil.test/keys" },
      { jwk: {} },
      { x5u: "https://evil.test/cert" },
      { crit: ["fixture"] }
    ])
      expect(await verify(await f.sign({}, header))).not.toBe("PASS");
    for (const token of ["", "bad", "a.b.c.d", "a".repeat(8193), "a..c", "not-json.invalid.signature"])
      expect(await verify(token)).not.toBe("PASS");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("returns only static diagnostic classes for exact claim and transport refusals", async () => {
    const f = await fixture("key-one");
    const verify = createFacebookImportAccessVerifier(getKeys([f.jwk]), () => now);
    for (const [claim, reason] of [
      [{ iss: "wrong" }, "JWT_ISSUER_REFUSED"],
      [{ aud: ["wrong"] }, "JWT_AUDIENCE_REFUSED"],
      [{ common_name: "wrong" }, "JWT_IDENTITY_REFUSED"],
      [{ exp: seconds }, "JWT_TIME_REFUSED"]
    ] as const)
      expect(await verify(await f.sign(claim))).toBe(reason);
    expect(await verify("invalid")).toBe("JWT_FORMAT_REFUSED");
    const token = await f.sign();
    expect(
      await createFacebookImportAccessVerifier(
        vi.fn(async () => {
          throw new Error("private fixture");
        }),
        () => now
      )(token)
    ).toBe("JWT_JWKS_TRANSPORT_REFUSED");
    expect(
      await createFacebookImportAccessVerifier(
        vi.fn(async () => Response.json({ error: "private fixture" }, { status: 503 })),
        () => now
      )(token)
    ).toBe("JWT_JWKS_RESPONSE_REFUSED");
  });
  it("rejects tampered claims, forged signatures and unknown kid, refreshes public keys on bounded rotation", async () => {
    const old = await fixture("old-key");
    const fresh = await fixture("new-key");
    let currentTime = now;
    let keys = [old.jwk];
    const fetcher = vi.fn(async () => Response.json({ keys }));
    const verify = createFacebookImportAccessVerifier(fetcher, () => currentTime);
    const original = await old.sign();
    expect(await verify(original)).toBe("PASS");
    const [header, , signature] = original.split(".");
    expect(await verify(header + "." + enc({ ...claims, exp: seconds + 7200 }) + "." + signature)).toBe(
      "JWT_SIGNATURE_REFUSED"
    );
    expect(await verify(await fresh.sign({}, { kid: old.jwk.kid }))).toBe("JWT_SIGNATURE_REFUSED");
    expect(await verify(await fresh.sign())).toBe("JWT_KID_REFUSED");
    expect(fetcher).toHaveBeenCalledTimes(1);
    keys = [fresh.jwk, old.jwk];
    currentTime += 11_000;
    expect(await verify(await fresh.sign())).toBe("PASS");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(await verify(original)).toBe("PASS");
    keys = [fresh.jwk];
    currentTime += 300_001;
    expect(await verify(original)).toBe("JWT_KID_REFUSED");
    expect(await verify(await fresh.sign())).toBe("PASS");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it("fails closed on fetch/HTTP/size/duplicate or malformed JWK without logging provider data", async () => {
    const f = await fixture("key-one");
    const token = await f.sign();
    for (const fetcher of [
      vi.fn(async () => {
        throw new Error("fixture-private");
      }),
      vi.fn(async () => new Response("fixture-private", { status: 503 })),
      vi.fn(async () => new Response("a".repeat(65_537))),
      getKeys([f.jwk, f.jwk]),
      getKeys([{ ...f.jwk, alg: "HS256" }]),
      getKeys([{ ...f.jwk, n: "short" }]),
      getKeys([]),
      getKeys([{ ...f.jwk, kid: "unknown-key" }])
    ])
      expect(await createFacebookImportAccessVerifier(fetcher, () => now)(token)).not.toBe("PASS");
  });
});
