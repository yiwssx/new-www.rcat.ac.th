import assert from "node:assert/strict";
import test from "node:test";
import { createPublicFailover } from "./automatic-public-failover.mjs";
import { releaseParity, verifyPrimaryRelease } from "./release-parity.mjs";
import { runtimeFingerprint } from "../../scripts/public-release-fingerprint.mjs";

const SITE = "https://www.rcat.ac.th";
const fingerprint = "1".repeat(64);
const manifest = (provider, environment, overrides = {}) => ({
  schemaVersion: 1,
  repository: "yiwssx/new-www.rcat.ac.th",
  ref: "main",
  sha: "a".repeat(40),
  runtimeFingerprint: fingerprint,
  provider,
  environment,
  ...overrides
});
const primary = manifest("vercel", "production");
const candidate = manifest("cloudflare", "candidate", { sha: "b".repeat(40) });

test("runtime source identity permits only equivalent content, independent of docs-only revision", () => {
  assert.equal(releaseParity(primary, candidate), true);
  assert.equal(releaseParity({ ...primary, runtimeFingerprint: "2".repeat(64) }, candidate), false);
  for (const invalid of [null, {}, { ...primary, sha: "" }, { ...primary, repository: "other/repo" }]) {
    assert.equal(releaseParity(invalid, candidate), false);
  }
  const row = (path, sha) => "100644 blob " + sha.repeat(40) + "\t" + path + "\0";
  const base = row("src/app.ts", "a");
  assert.equal(runtimeFingerprint(base), runtimeFingerprint(base + row("docs/readme.md", "f")));
  assert.notEqual(runtimeFingerprint(base), runtimeFingerprint(row("src/app.ts", "b")));
  assert.throws(() => runtimeFingerprint(""));
});

test("version probes use fixed anonymous endpoints and reject oversized, malformed and nonmatching responses", async () => {
  const check = async (data = candidate) => {
    const seen = [];
    const result = await verifyPrimaryRelease(
      {
        primary: async (r) => {
          seen.push(new URL(r.url).pathname);
          assert.equal(r.headers.get("Cookie"), null);
          assert.equal(r.headers.get("Authorization"), null);
          return Response.json(primary);
        },
        standby: async (r) => {
          seen.push(new URL(r.url).pathname);
          assert.equal(r.headers.get("Cookie"), null);
          return data instanceof Response ? data : Response.json(data);
        }
      },
      new AbortController().signal
    );
    assert.deepEqual(seen, ["/rcat-release.json", "/assets/rcat-parity-release.json"]);
    return result;
  };
  assert.equal(await check(), true);
  assert.equal(await check({ ...candidate, runtimeFingerprint: "0".repeat(64) }), false);
  assert.equal(await check(new Response("x".repeat(5000), { headers: { "Content-Type": "application/json" } })), false);
  assert.equal(await check(new Response("not-json")), false);
});

test("failback stays on Candidate while primary is stale and resumes only after a matching release", async () => {
  let now = 100;
  let matched = false;
  let primaryStatus = 402;
  let probes = 0;
  const auto = createPublicFailover({
    now: () => now,
    cooldown: 100,
    verifyRelease: async () => {
      probes++;
      return matched;
    }
  });
  const upstream = {
    primary: async () =>
      new Response("primary", {
        status: primaryStatus,
        headers: primaryStatus === 402 ? { "x-vercel-error": "DEPLOYMENT_DISABLED" } : {}
      }),
    standby: async () => new Response("candidate", { headers: { "Content-Type": "text/html" } })
  };
  const run = (path = "/") => auto(new Request(SITE + path), upstream);
  assert.equal((await run()).headers.get("X-RCAT-Failover"), "primary-402");
  assert.equal(probes, 0);
  now += 100;
  primaryStatus = 200;
  assert.equal((await run()).headers.get("X-RCAT-Failover"), "primary-version-mismatch");
  assert.equal(probes, 1);
  assert.equal((await run()).headers.get("X-RCAT-Failover"), "circuit-open");
  now += 100;
  matched = true;
  assert.equal(await (await run()).text(), "primary");
  assert.equal(await (await run("/news")).text(), "primary");
  assert.equal(probes, 2);
  now += 100;
  matched = false;
  upstream.standby = async () => new Response(null, { status: 503 });
  assert.equal((await run()).status, 503);
  assert.equal(await (await run("/api/admin-proxy")).text(), "primary");
});
