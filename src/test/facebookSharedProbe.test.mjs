// @vitest-environment node
/* global URL, Response */
import { describe, expect, it, vi } from "vitest";
import { runSharedProbe } from "../../scripts/facebook/shared-read-probe.mjs";

const PAGE = "1111111111111111";
const WRAPPER = "2222222222222222";
const ORIGIN_OWNER = "3333333333333333";
const ORIGIN = "4444444444444444";
const TOKEN = "fixture-graph-token";
const env = {
  GITHUB_REF: "refs/heads/main",
  GITHUB_SHA: "a".repeat(40),
  EXPECTED_SHA: "a".repeat(40),
  FACEBOOK_IMPORT_SCOPE: JSON.stringify({
    accessAud: "a".repeat(64),
    pageId: PAGE,
    sourceAliases: [],
    permalinkAliases: []
  }),
  FACEBOOK_IMPORT_OPERATION: "shared-probe",
  FACEBOOK_IMPORT_GRAPH_TOKEN: TOKEN
};
const wrapper = {
  id: PAGE + "_" + WRAPPER,
  from: { id: PAGE },
  is_published: true,
  privacy: { value: "EVERYONE" },
  permalink_url: "https://www.facebook.com/" + PAGE + "/posts/" + WRAPPER,
  parent_id: ORIGIN_OWNER + "_" + ORIGIN
};
const origin = {
  id: ORIGIN_OWNER + "_" + ORIGIN,
  from: { id: ORIGIN_OWNER },
  is_published: true,
  privacy: { value: "EVERYONE" },
  permalink_url: "https://www.facebook.com/" + ORIGIN_OWNER + "/posts/" + ORIGIN,
  message: "Original text, never logged",
  attachments: { data: [{ media: { image: { src: "https://signed.example/path?token=secret" } } }] }
};
function fixture(rows, source = origin, feed = rows) {
  const requests = [];
  const logs = [];
  const call = vi.fn(async (raw, init) => {
    const url = new URL(raw);
    expect(url.origin).toBe("https://graph.facebook.com");
    expect(init.method).toBe("GET");
    expect(init.redirect).toBe("manual");
    expect(init.headers.Authorization).toBe("Bearer " + TOKEN);
    expect(url.href).not.toContain(TOKEN);
    requests.push(url.pathname);
    if (url.pathname.endsWith("/me")) return Response.json({ id: PAGE });
    if (url.pathname.endsWith("/posts")) return Response.json({ data: rows });
    if (url.pathname.endsWith("/feed")) return Response.json({ data: feed });
    return Response.json(source);
  });
  const run = () => runSharedProbe(env, call, (line) => logs.push(line));
  return { run, requests, logs, call };
}

describe("shared-source read-only probe", () => {
  it("confirms a provider parent relationship without emitting original data", async () => {
    const f = fixture([wrapper]);
    expect(await f.run()).toMatchObject({ ownPublic: 1, parents: 1, probed: 1 });
    expect(f.requests).toContain("/v25.0/" + ORIGIN_OWNER + "_" + ORIGIN);
    const report = f.logs.join("\n");
    expect(report).toContain('"publicProof":true');
    expect(report).toContain('"publication":"NOT_AUTHORIZED"');
    expect(report).not.toContain(TOKEN);
    expect(report).not.toContain("Original text");
    expect(report).not.toContain("signed.example");
  });

  it("never follows a user-supplied link, foreign wrapper or restricted wrapper", async () => {
    const foreign = { ...wrapper, from: { id: ORIGIN_OWNER } };
    const privatePost = { ...wrapper, privacy: { value: "SELF" } };
    const invalid = { ...wrapper, parent_id: "https://evil.invalid" };
    const f = fixture([foreign, privatePost, invalid]);
    expect(await f.run()).toMatchObject({ probed: 0, unresolved: 1 });
    expect(f.requests).toHaveLength(3);
    expect(f.logs.join("\n")).not.toContain("evil.invalid");
  });

  it("requires parent origin identity and public proof rather than accepting private content", async () => {
    const f = fixture([wrapper], { ...origin, privacy: { value: "SELF" } });
    await f.run();
    expect(f.logs.join("\n")).toContain('"publicProof":false');
    expect(f.logs.join("\n")).not.toContain('"originId"');
  });

  it("only probes an attachment video with an exact matching provider target", async () => {
    const video = {
      ...wrapper,
      parent_id: undefined,
      attachments: { data: [{ type: "share", target: { id: ORIGIN, url: "/reel/" + ORIGIN + "/" } }] }
    };
    const f = fixture([video], {
      id: ORIGIN,
      from: { id: ORIGIN_OWNER },
      published: true,
      privacy: { value: "EVERYONE" },
      permalink_url: "/reel/" + ORIGIN + "/",
      description: "Original video caption",
      picture: "https://fixture.fbcdn.net/picture"
    });
    expect(await f.run()).toMatchObject({ videos: 1, probed: 1 });
    expect(f.logs.join("\n")).toContain('"publicProof":true');
    const spoof = {
      ...video,
      attachments: { data: [{ type: "share", target: { id: ORIGIN, url: "https://evil.invalid/reel/" + ORIGIN } }] }
    };
    expect(await fixture([spoof]).run()).toMatchObject({ probed: 0 });
  });

  it("retains a relationship exposed only by the feed projection", async () => {
    const f = fixture([{ ...wrapper, parent_id: undefined }], origin, [wrapper]);
    expect(await f.run()).toMatchObject({ ownPublic: 1, parents: 1, probed: 1, unresolved: 1 });
    expect(f.logs.join("\\n")).toContain('"edge":"feed"');
  });

  it("refuses execution outside exact reviewed main or correct operation", async () => {
    const call = vi.fn();
    await expect(runSharedProbe({ ...env, GITHUB_REF: "refs/heads/other" }, call)).rejects.toThrow();
    await expect(runSharedProbe({ ...env, FACEBOOK_IMPORT_OPERATION: "publish-one" }, call)).rejects.toThrow();
    expect(call).not.toHaveBeenCalled();
  });
});
