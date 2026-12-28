// @vitest-environment node
/* global Response, URL */
import { describe, expect, it, vi } from "vitest";
import { graphRead, runGraphProbe, CALLER_FIELDS, PREFLIGHT_FIELDS } from "../../scripts/facebook/graph-read-probe.mjs";
const page = "1111111111111111",
  post = "2222222222222222",
  hash = "a".repeat(40);
const env = {
  GITHUB_REF: "refs/heads/main",
  GITHUB_SHA: hash,
  EXPECTED_SHA: hash,
  FACEBOOK_IMPORT_OPERATION: "graph-probe",
  FACEBOOK_IMPORT_POST_ID: post,
  FACEBOOK_IMPORT_GRAPH_TOKEN: "fixture-token",
  FACEBOOK_IMPORT_SCOPE: JSON.stringify({
    pageId: page,
    accessAud: "b".repeat(64),
    sourceAliases: [],
    permalinkAliases: []
  }),
  FACEBOOK_IMPORT_PUBLIC_ORIGIN: "https://example.edu"
};
const item = {
  id: page + "_" + post,
  from: { id: page },
  message: "Source headline\nFull original message",
  created_time: "2026-12-28T02:00:00Z",
  permalink_url: "https://www.facebook.com/" + page + "/posts/" + post,
  is_published: true,
  privacy: { value: "EVERYONE" },
  attachments: { data: [{ type: "photo" }] }
};
function fixture({ callerStatus = 200, identity = page } = {}) {
  const log = vi.fn();
  const fetcher = vi.fn(async (raw, init) => {
    const u = new URL(raw);
    expect(init.method).toBe("GET");
    expect(init.redirect).toBe("manual");
    if (u.hostname === "graph.facebook.com") {
      expect(init.headers.Authorization).toBe("Bearer fixture-token");
      if (u.pathname === "/v25.0/me") return Response.json({ id: identity });
      if (u.pathname.endsWith("/posts")) {
        expect(u.searchParams.get("limit")).toBe("10");
        return Response.json({
          data: [
            item,
            { ...item, message: "จดหมายข่าว" },
            { ...item, privacy: { value: "SELF" } },
            { ...item, from: { id: "9999999999999999" } }
          ],
          paging: { next: "https://evil.example/?access_token=fixture-token" }
        });
      }
      if (u.searchParams.get("fields") === CALLER_FIELDS && callerStatus !== 200)
        return Response.json(
          { error: { code: 190, error_subcode: 463, message: "secret message fixture-token" } },
          { status: callerStatus }
        );
      expect([CALLER_FIELDS, PREFLIGHT_FIELDS]).toContain(u.searchParams.get("fields"));
      return Response.json(item);
    }
    expect(u.origin).toBe("https://example.edu");
    expect(init.headers).toBeUndefined();
    return new Response(null, { status: 404 });
  });
  return { fetcher, log };
}
describe("protected Graph read probe", () => {
  it("reads exact Page and both contracts and returns only bounded public original headlines", async () => {
    const { fetcher, log } = fixture();
    await runGraphProbe(env, fetcher, log);
    const logs = log.mock.calls.flat().join("\n");
    expect(logs).toContain("GRAPH_PROBE=PASS; NO_WRITES");
    expect(logs).toContain("CANDIDATES=1; EXCLUDED_OR_UNSUPPORTED=3");
    expect(logs).toContain("Source headline");
    expect(logs).toContain("PUBLIC_SLUG_NOT_FOUND_DEDUP_NOT_PROVEN");
    expect(logs).not.toMatch(/Full original|fixture-token|evil\.example|จดหมายข่าว/);
    expect(fetcher).toHaveBeenCalledTimes(5);
  });
  it("reports only safe provider codes and still discovers without publishing if caller contract fails", async () => {
    const { fetcher, log } = fixture({ callerStatus: 401 });
    await expect(runGraphProbe(env, fetcher, log)).rejects.toThrow("GRAPH_POST_CONTRACT_REFUSED");
    const logs = log.mock.calls.flat().join("\n");
    expect(logs).toContain("GRAPH_CALLER_FIELDS; KIND=HTTP; HTTP=401; META_CODE=190; META_SUBCODE=463");
    expect(logs).toContain("PREFLIGHT_CONTRACT=PASS");
    expect(logs).not.toContain("fixture-token");
  });
  it("fails closed on non-Page identity and invalid main before public discovery", async () => {
    const { fetcher, log } = fixture({ identity: "9999999999999999" });
    await expect(runGraphProbe(env, fetcher, log)).rejects.toThrow("GRAPH_PAGE_IDENTITY_REFUSED");
    expect(fetcher).toHaveBeenCalledTimes(1);
    await expect(runGraphProbe({ ...env, GITHUB_REF: "refs/heads/feature" }, fetcher, log)).rejects.toThrow(
      "GRAPH_PROBE_REFUSED"
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("suppresses unknown numeric codes and raw response detail", async () => {
    const result = await graphRead(
      async () =>
        Response.json(
          { error: { message: "sensitive payload", code: 1234567890, error_subcode: 999999 } },
          { status: 400 }
        ),
      "fixture-token",
      "me",
      "id",
      "ME"
    );
    expect(result).toEqual({
      diagnostic: "GRAPH_ME; KIND=HTTP; HTTP=400; META_CODE=UNAVAILABLE_OR_OTHER; META_SUBCODE=UNAVAILABLE_OR_OTHER",
      value: null
    });
  });
});
