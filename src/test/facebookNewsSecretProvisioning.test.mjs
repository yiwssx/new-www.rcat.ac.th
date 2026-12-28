// @vitest-environment node
/* global URL, Response */
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { runProvisioning, safeProvisioningFailure } from "../../scripts/facebook/provision-automation-secrets.mjs";

const page = "1111111111111111";
const post = "2222222222222222";
const now = Date.parse("2026-12-28T05:00:00Z");
const env = {
  GITHUB_REF: "refs/heads/main",
  GITHUB_SHA: "a".repeat(40),
  EXPECTED_SHA: "a".repeat(40),
  CLOUDFLARE_ACCOUNT_ID: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  FACEBOOK_IMPORT_ACCOUNT_ID: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  FACEBOOK_IMPORT_WORKER_NAME: "fixture-worker",
  FACEBOOK_IMPORT_SCOPE: JSON.stringify({
    accessAud: "b".repeat(64),
    pageId: page,
    sourceAliases: [],
    permalinkAliases: ["3333333333333333"]
  }),
  FACEBOOK_IMPORT_POST_ID: post,
  CLOUDFLARE_API_TOKEN: "fixture-cf",
  RCAT_PRODUCTION_D1_DATABASE_ID: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  FACEBOOK_IMPORT_GRAPH_TOKEN: "fixture-graph",
  FACEBOOK_IMPORT_AUTOMATION_TOKEN: "A".repeat(43),
  FACEBOOK_IMPORT_EXPIRY: "2027-01-01T05:00:00Z",
  GOOGLE_APPS_SCRIPT_URL: "https://script.google.com/macros/s/fixture/exec",
  APPS_SCRIPT_BRIDGE_TOKEN: "fixture-bridge"
};
const graphKeys = ["FACEBOOK_IMPORT_GRAPH_TOKEN", "FACEBOOK_IMPORT_TOKEN_SHA256", "FACEBOOK_IMPORT_EXPIRES_AT"];
const mediaKeys = ["FACEBOOK_IMPORT_MEDIA_BRIDGE_URL", "FACEBOOK_IMPORT_MEDIA_BRIDGE_TOKEN"];
const base = `/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/workers/scripts/fixture-worker`;

function fixture(options = {}) {
  const writes = [];
  const names = new Set(["CMS_AUTH_PROXY_SECRET", ...(options.names || [])]);
  const settings = {
    bindings: [
      {
        name: "DB",
        type: "d1",
        database_id: env.RCAT_PRODUCTION_D1_DATABASE_ID
      },
      { name: "ENVIRONMENT", type: "plain_text", text: "production" },
      { name: "FACEBOOK_IMPORT_SCOPE", type: "plain_text", text: env.FACEBOOK_IMPORT_SCOPE },
      { name: "FACEBOOK_IMPORT_RATE_LIMITER", type: "ratelimit" },
      ...(options.bindings || [])
    ]
  };
  const fetcher = vi.fn(async (raw, init) => {
    const url = new URL(raw);
    expect(init.redirect).toBe("error");
    expect(url.searchParams.has("access_token")).toBe(false);
    if (url.hostname === "graph.facebook.com") {
      expect(init.method).toBe("GET");
      expect(init.headers.Authorization).toBe("Bearer fixture-graph");
      if (url.pathname === "/v25.0/me") {
        if (options.failMe) throw new Error("sensitive fixture");
        if (options.meResponse) return options.meResponse;
        return Response.json({ id: options.me || page });
      }
      if (options.failPost) return Response.json({ error: "sensitive fixture" }, { status: 403 });
      expect(url.pathname).toBe(`/v25.0/${page}_${post}`);
      return Response.json({
        id: `${page}_${post}`,
        from: { id: page },
        is_published: true,
        privacy: { value: "EVERYONE" },
        permalink_url: `https://www.facebook.com/3333333333333333/posts/${post}`,
        attachments: { data: [{ type: "photo" }] },
        ...options.graph
      });
    }
    expect(url.hostname).toBe("api.cloudflare.com");
    expect(init.headers.Authorization).toBe("Bearer fixture-cf");
    if (url.pathname === base + "/settings") {
      if (options.failSettings) throw new Error("sensitive fixture");
      return Response.json({ success: true, result: settings });
    }
    if (url.pathname === base + "/secrets")
      return Response.json({
        success: true,
        result: [...names].map((name) => ({ name, type: "secret_text" }))
      });
    expect(url.pathname).toBe(base + "/secrets-bulk");
    expect(init.method).toBe("PATCH");
    const payload = JSON.parse(init.body);
    writes.push(payload);
    if (options.failWrite)
      return Response.json({ success: false, errors: [{ message: "sensitive fixture" }] }, { status: 403 });
    for (const name of Object.keys(payload.secrets)) names.add(name);
    return Response.json({ success: true, result: {} });
  });
  return { fetcher, writes, names };
}

describe("Facebook initial disabled secret provisioning", () => {
  it("performs both read-only stages without any writes and does not invoke media bridge", async () => {
    const { fetcher, writes } = fixture();
    expect(await runProvisioning("media-preflight", "preflight", env, fetcher, now)).toBe("MEDIA_PREFLIGHT_PASS");
    expect(await runProvisioning("graph", "preflight", env, fetcher, now)).toBe("GRAPH_PREFLIGHT_PASS");
    expect(writes).toEqual([]);
    expect(fetcher.mock.calls.every(([url]) => new URL(url).hostname !== "script.google.com")).toBe(true);
  });
  it("classifies safe preflight failures without exposing provider data or permitting writes", async () => {
    for (const [options, code] of [
      [{ failSettings: true }, "CF_SETTINGS_REQUEST_REFUSED"],
      [{ failMe: true }, "GRAPH_ME_REQUEST_REFUSED"],
      [{ failPost: true }, "GRAPH_POST_REQUEST_REFUSED"],
      [{ me: "wrong" }, "GRAPH_PAGE_IDENTITY_REFUSED"],
      [{ graph: { from: { id: "wrong" } } }, "GRAPH_POST_IDENTITY_REFUSED"],
      [{ graph: { is_published: false } }, "GRAPH_POST_VISIBILITY_REFUSED"],
      [{ graph: { permalink_url: "wrong" } }, "GRAPH_POST_PERMALINK_REFUSED"],
      [{ graph: { attachments: { data: [] } } }, "GRAPH_POST_MEDIA_REFUSED"]
    ]) {
      const { fetcher, writes } = fixture(options);
      const error = await runProvisioning("graph", "preflight", env, fetcher, now).catch((reason) => reason);
      expect(safeProvisioningFailure(error).split(";")[0]).toBe(code);
      expect(writes).toEqual([]);
    }
    expect(safeProvisioningFailure(new Error("sensitive fixture"))).toBe("UNCLASSIFIED");
    expect(safeProvisioningFailure(new Error("GRAPH_POST_REQUEST_REFUSED"))).toBe("UNCLASSIFIED");
  });
  it("only reports allowlisted HTTP and numeric Meta error metadata without raw data or writes", async () => {
    for (const [response, expected] of [
      [
        Response.json(
          { error: { code: 190, error_subcode: 463, message: "sensitive fixture", fbtrace_id: "private" } },
          { status: 400 }
        ),
        "KIND=HTTP; HTTP=400; META_CODE=190; META_SUBCODE=463"
      ],
      [
        Response.json(
          { error: { code: 492, error_subcode: "private", message: "sensitive fixture" } },
          { status: 418 }
        ),
        "KIND=HTTP; HTTP=UNAVAILABLE_OR_OTHER; META_CODE=UNAVAILABLE_OR_OTHER; META_SUBCODE=UNAVAILABLE_OR_OTHER"
      ],
      [
        new Response("sensitive fixture", { status: 503 }),
        "KIND=HTTP; HTTP=503; META_CODE=UNAVAILABLE_OR_OTHER; META_SUBCODE=UNAVAILABLE_OR_OTHER"
      ],
      [
        new Response("sensitive fixture", { status: 200 }),
        "KIND=RESPONSE_INVALID; HTTP=UNAVAILABLE_OR_OTHER; META_CODE=UNAVAILABLE_OR_OTHER; META_SUBCODE=UNAVAILABLE_OR_OTHER"
      ]
    ]) {
      const { fetcher, writes } = fixture({ meResponse: response });
      const error = await runProvisioning("graph", "preflight", env, fetcher, now).catch((reason) => reason);
      const diagnostic = safeProvisioningFailure(error);
      expect(diagnostic).toBe(`GRAPH_ME_REQUEST_REFUSED; ${expected}`);
      expect(diagnostic).not.toContain("sensitive fixture");
      expect(diagnostic).not.toContain("private");
      expect(writes).toEqual([]);
      expect(fetcher.mock.calls.every(([, init]) => init.method === "GET")).toBe(true);
    }
    const { fetcher, writes } = fixture({ failMe: true });
    const error = await runProvisioning("graph", "preflight", env, fetcher, now).catch((reason) => reason);
    expect(safeProvisioningFailure(error)).toBe(
      "GRAPH_ME_REQUEST_REFUSED; KIND=TRANSPORT; HTTP=UNAVAILABLE_OR_OTHER; META_CODE=UNAVAILABLE_OR_OTHER; META_SUBCODE=UNAVAILABLE_OR_OTHER"
    );
    expect(writes).toEqual([]);
  });
  it("uses two exact bulk patches, passes only the digest not the raw service token, preserves existing secrets", async () => {
    const { fetcher, writes, names } = fixture();
    await runProvisioning("media-preflight", "provision-disabled", env, fetcher, now);
    expect(await runProvisioning("graph", "provision-disabled", env, fetcher, now)).toBe(
      "GRAPH_SECRETS_PROVISIONED_DISABLED"
    );
    expect(await runProvisioning("media", "provision-disabled", env, fetcher, now)).toBe(
      "MEDIA_SECRETS_PROVISIONED_DISABLED"
    );
    expect(writes).toHaveLength(2);
    expect(Object.keys(writes[0].secrets)).toEqual(graphKeys);
    expect(Object.keys(writes[1].secrets)).toEqual(mediaKeys);
    expect(writes[0].secrets.FACEBOOK_IMPORT_TOKEN_SHA256.text).toBe(
      createHash("sha256").update(env.FACEBOOK_IMPORT_AUTOMATION_TOKEN).digest("hex")
    );
    expect(JSON.stringify(writes)).not.toContain(env.FACEBOOK_IMPORT_AUTOMATION_TOKEN);
    expect(JSON.stringify(writes)).not.toContain("FACEBOOK_IMPORT_ENABLED");
    expect(names.has("CMS_AUTH_PROXY_SECRET")).toBe(true);
  });
  it("refuses nonmain/wrong SHA, expiry, invalid token, unsafe bridge, and wrong Cloudflare account before writes", async () => {
    const { fetcher, writes } = fixture();
    for (const overrides of [
      { GITHUB_REF: "refs/heads/other" },
      { EXPECTED_SHA: "b".repeat(40) },
      { FACEBOOK_IMPORT_EXPIRY: "2026-12-28T05:05:00Z" },
      { FACEBOOK_IMPORT_EXPIRY: "2027-03-01T05:00:00Z" },
      { FACEBOOK_IMPORT_GRAPH_TOKEN: "" },
      { FACEBOOK_IMPORT_AUTOMATION_TOKEN: "short" },
      { FACEBOOK_IMPORT_SCOPE: "{}" },
      { FACEBOOK_IMPORT_POST_ID: "bad" },
      { FACEBOOK_IMPORT_WORKER_NAME: "../../invalid" },
      { CLOUDFLARE_ACCOUNT_ID: "0".repeat(32) }
    ])
      await expect(
        runProvisioning("graph", "provision-disabled", { ...env, ...overrides }, fetcher, now)
      ).rejects.toThrow();
    for (const url of [
      "https://script.google.com.evil.test/macros/s/fixture/exec",
      "https://script.google.com/macros/s/fixture/exec?token=fixture",
      "http://script.google.com/macros/s/fixture/exec"
    ])
      await expect(
        runProvisioning("media-preflight", "preflight", { ...env, GOOGLE_APPS_SCRIPT_URL: url }, fetcher, now)
      ).rejects.toThrow("BRIDGE_URL_INVALID");
    expect(writes).toHaveLength(0);
  });
  it("refuses enabled or unexpected existing import bindings and no release", async () => {
    for (const options of [
      {
        bindings: [{ name: "FACEBOOK_IMPORT_ENABLED", type: "plain_text", text: "true" }]
      },
      { bindings: [{ name: "FACEBOOK_IMPORT_ENABLED", type: "secret_text" }] },
      { names: ["FACEBOOK_IMPORT_GRAPH_TOKEN"] },
      { bindings: [{ name: "FACEBOOK_IMPORT_SCOPE", type: "plain_text", text: "{}" }] }
    ]) {
      const { fetcher, writes } = fixture(options);
      await expect(runProvisioning("graph", "provision-disabled", env, fetcher, now)).rejects.toThrow();
      expect(writes).toHaveLength(0);
    }
    const { fetcher, writes } = fixture();
    await expect(
      runProvisioning(
        "graph",
        "preflight",
        {
          ...env,
          RCAT_PRODUCTION_D1_DATABASE_ID: "00000000-0000-0000-0000-000000000000"
        },
        fetcher,
        now
      )
    ).rejects.toThrow("D1_IDENTITY_REFUSED");
    await expect(runProvisioning("media", "provision-disabled", env, fetcher, now)).rejects.toThrow(
      "IMPORT_SECRET_STATE_REFUSED"
    );
    expect(writes).toHaveLength(0);
  });
  it("refuses wrong Page, nonpublic or mismatched Graph post and provider refusal without secrets appearing in errors", async () => {
    for (const options of [
      { me: "3333333333333333" },
      { graph: { is_published: false } },
      { graph: { from: { id: "3333333333333333" } } },
      { graph: { privacy: { value: "SELF" } } },
      { graph: { targeting: { countries: ["TH"] } } },
      {
        graph: {
          permalink_url: "https://www.facebook.com/3333333333333333/posts/123"
        }
      }
    ]) {
      const { fetcher, writes } = fixture(options);
      await expect(runProvisioning("graph", "provision-disabled", env, fetcher, now)).rejects.toThrow();
      expect(writes).toHaveLength(0);
    }
    const { fetcher, names } = fixture({ failWrite: true });
    await expect(runProvisioning("graph", "provision-disabled", env, fetcher, now)).rejects.toThrow(
      "CF_PROVISION_REQUEST_REFUSED"
    );
    expect(names.size).toBe(1);
  });
});
