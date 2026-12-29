// @vitest-environment node
/* global URL, Response */
import { describe, expect, it, vi } from "vitest";
import { rotateGraphToken } from "../../scripts/facebook/rotate-graph-token.mjs";
const page = "1111111111111111",
  post = "2222222222222222";
const v1 = "11111111-1111-1111-1111-111111111111",
  v2 = "22222222-2222-2222-2222-222222222222",
  d1 = "33333333-3333-3333-3333-333333333333",
  d2 = "44444444-4444-4444-4444-444444444444";
const sha = "a".repeat(40),
  etag = "b".repeat(64);
const env = {
  GITHUB_REF: "refs/heads/main",
  GITHUB_SHA: sha,
  EXPECTED_SHA: sha,
  FACEBOOK_IMPORT_OPERATION: "rotate-graph",
  EXPECTED_WORKER_VERSION: v1,
  EXPECTED_SCRIPT_ETAG: etag,
  FACEBOOK_IMPORT_POST_ID: post,
  FACEBOOK_IMPORT_GRAPH_TOKEN: "fixture-page-only",
  FACEBOOK_IMPORT_SCOPE: JSON.stringify({
    pageId: page,
    accessAud: "c".repeat(64),
    sourceAliases: [],
    permalinkAliases: []
  }),
  FACEBOOK_IMPORT_ACCOUNT_ID: "a".repeat(32),
  CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  FACEBOOK_IMPORT_WORKER_NAME: "fixture-worker",
  CLOUDFLARE_API_TOKEN: "fixture-cf-only",
  RCAT_PRODUCTION_D1_DATABASE_ID: d1
};
const names = [
  "FACEBOOK_IMPORT_EXPIRES_AT",
  "FACEBOOK_IMPORT_GRAPH_TOKEN",
  "FACEBOOK_IMPORT_MEDIA_BRIDGE_TOKEN",
  "FACEBOOK_IMPORT_MEDIA_BRIDGE_URL",
  "FACEBOOK_IMPORT_TOKEN_SHA256"
];
const item = {
  id: page + "_" + post,
  from: { id: page },
  message: "Source",
  created_time: "2026-12-28T02:00:00Z",
  permalink_url: "https://www.facebook.com/" + page + "/posts/" + post,
  is_published: true,
  privacy: { value: "EVERYONE" },
  attachments: { data: [{ type: "photo" }] }
};
function fixture(options = {}) {
  let rotated = false;
  const writes = [],
    log = vi.fn();
  const bindings = [
    ...names.map((name) => ({ name, type: "secret_text" })),
    { name: "DB", type: "d1", database_id: d1 },
    { name: "ENVIRONMENT", type: "plain_text", text: "production" },
    { name: "FACEBOOK_IMPORT_SCOPE", type: "plain_text", text: env.FACEBOOK_IMPORT_SCOPE },
    { name: "FACEBOOK_IMPORT_ENABLED", type: "plain_text", text: "true" },
    { name: "FACEBOOK_IMPORT_RATE_LIMITER", type: "ratelimit", namespace_id: "fixture" },
    ...Array.from({ length: 14 }, (_, n) => ({ name: "OTHER_" + n, type: "plain_text", text: "untouched-value" }))
  ];
  const fetcher = vi.fn(async (raw, init) => {
    const url = new URL(raw);
    if (url.hostname === "graph.facebook.com") {
      expect(init.headers.Authorization).toBe("Bearer fixture-page-only");
      expect(init.method).toBe("GET");
      return Response.json(url.pathname.endsWith("/me") ? { id: options.badPage ? "9999999999999999" : page } : item);
    }
    expect(url.hostname).toBe("api.cloudflare.com");
    expect(init.headers.Authorization).toBe("Bearer fixture-cf-only");
    const path = url.pathname.split("/workers/scripts/fixture-worker")[1];
    if (init.method === "PATCH") {
      writes.push({ path, body: JSON.parse(init.body) });
      rotated = true;
      if (options.transportFailure) throw new Error("raw token fixture-page-only");
      return Response.json({ success: true, result: {} });
    }
    expect(init.method).toBe("GET");
    let result;
    const b = structuredClone(bindings);
    if (rotated && options.changedBinding) b[10].text = "changed";
    if (path === "/settings")
      result = {
        bindings: b,
        compatibility_date: "2026-01-01",
        annotations: rotated ? { changed: "version metadata" } : {}
      };
    else if (path === "/secrets") result = names.map((name) => ({ name, type: "secret_text" }));
    else if (path === "/deployments")
      result = {
        deployments: [{ id: rotated ? d2 : d1, versions: [{ version_id: rotated ? v2 : v1, percentage: 100 }] }]
      };
    else if (path === "/versions") result = { items: [{ id: options.staleVersion ? v2 : rotated ? v2 : v1 }] };
    else if (path === "/versions/" + (rotated ? v2 : v1))
      result = {
        id: rotated ? v2 : v1,
        resources: {
          script: { etag: rotated && options.changedEtag ? "f".repeat(64) : etag, handlers: ["fetch"] },
          bindings: b,
          script_runtime: { compatibility_date: "2026-01-01" }
        }
      };
    else if (path === "/schedules") result = { schedules: [{ cron: "*/5 * * * *" }, { cron: "0 0 * * *" }] };
    else throw new Error("unexpected route");
    return Response.json({ success: true, result });
  });
  return { fetcher, log, writes };
}
describe("protected single Graph secret rotation", () => {
  it("writes exactly one named secret and verifies the replacement deployment without changing code or config", async () => {
    const f = fixture();
    await rotateGraphToken(env, f.fetcher, f.log);
    expect(f.writes).toEqual([
      {
        path: "/secrets-bulk",
        body: {
          secrets: {
            FACEBOOK_IMPORT_GRAPH_TOKEN: {
              name: "FACEBOOK_IMPORT_GRAPH_TOKEN",
              type: "secret_text",
              text: "fixture-page-only"
            }
          }
        }
      }
    ]);
    expect(f.log.mock.calls.flat().join("\n")).toContain("ROTATE_GRAPH_TOKEN=PASS");
    expect(f.log.mock.calls.flat().join("\n")).not.toMatch(/fixture-page-only|fixture-cf-only|untouched-value/);
  });
  it.each([{ badPage: true }, { staleVersion: true }])(
    "rejects invalid source or non-latest activation before any write",
    async (opts) => {
      const f = fixture(opts);
      await expect(rotateGraphToken(env, f.fetcher, f.log)).rejects.toThrow("ROTATE_");
      expect(f.writes).toHaveLength(0);
    }
  );
  it("rejects unexpected reviewed baseline before any mutation", async () => {
    const f = fixture();
    await expect(rotateGraphToken({ ...env, EXPECTED_WORKER_VERSION: v2 }, f.fetcher, f.log)).rejects.toThrow(
      "ROTATE_REVIEWED_BASELINE_REFUSED"
    );
    expect(f.writes).toHaveLength(0);
  });
  it.each([{ changedBinding: true }, { changedEtag: true }, { transportFailure: true }])(
    "stops after one write on any changed or ambiguous provider state",
    async (opts) => {
      const f = fixture(opts);
      await expect(rotateGraphToken(env, f.fetcher, f.log)).rejects.toThrow("ROTATE_");
      expect(f.writes).toHaveLength(1);
      expect(f.log.mock.calls.flat().join("\n")).not.toContain("ROTATE_GRAPH_TOKEN=PASS");
    }
  );
});
