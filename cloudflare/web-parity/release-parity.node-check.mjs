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
  assert.equal((await run("/api/admin-proxy")).status, 503);
});

test("CMS selects one runtime using anonymous release probes before dispatch and never replays writes", async () => {
  let now = 100;
  let primaryReady = false;
  let mutationStatus = 201;
  const calls = [];
  const auto = createPublicFailover({ now: () => now, cooldown: 100, verifyRelease: verifyPrimaryRelease });
  const upstream = {
    primary: async (r) => {
      const path = new URL(r.url).pathname;
      calls.push("primary:" + path);
      if (path === "/rcat-release.json") {
        assert.equal(r.headers.get("cookie"), null);
        assert.equal(r.headers.get("authorization"), null);
        return primaryReady ? Response.json(primary) : new Response(null, { status: 402 });
      }
      if (r.method === "POST") {
        assert.equal(await r.text(), "fixture");
        assert.equal(r.headers.get("cookie"), "session=fixture");
      }
      return new Response("primary", { status: mutationStatus });
    },
    standby: async (r) => {
      const path = new URL(r.url).pathname;
      calls.push("standby:" + path);
      if (path === "/assets/rcat-parity-release.json") {
        assert.equal(r.headers.get("cookie"), null);
        assert.equal(r.headers.get("authorization"), null);
        return Response.json(candidate);
      }
      if (r.method === "POST") {
        assert.equal(await r.text(), "fixture");
        assert.equal(r.headers.get("cookie"), "session=fixture");
        assert.equal(r.headers.get("x-rcat-csrf-token"), "csrf-fixture");
        assert.equal(r.headers.get("x-rcat-expected-revision"), "7");
      }
      return new Response("candidate", {
        status: mutationStatus,
        headers: { "Set-Cookie": "fixture=1; Secure", "Cache-Control": "no-store" }
      });
    }
  };
  function req(path, write = false) {
    return new Request(SITE + path, {
      method: write ? "POST" : "GET",
      ...(write ? { body: "fixture" } : {}),
      headers: { Cookie: "session=fixture", "X-RCAT-CSRF-Token": "csrf-fixture", "X-RCAT-Expected-Revision": "7" }
    });
  }
  const path = "/api/admin-proxy?path=%2Fapi%2Fadmin%2Fcontent";
  const login = await auto(req("/login"), upstream);
  assert.equal(await login.text(), "candidate");
  assert.deepEqual(calls, ["primary:/rcat-release.json", "standby:/assets/rcat-parity-release.json", "standby:/login"]);
  calls.length = 0;
  let result = await auto(req(path, true), upstream);
  assert.equal(result.status, 201);
  assert.equal(result.headers.get("set-cookie"), "fixture=1; Secure");
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.deepEqual(calls, ["standby:/api/admin-proxy"]);
  calls.length = 0;
  mutationStatus = 503;
  result = await auto(req(path, true), upstream);
  assert.equal(result.status, 503);
  assert.deepEqual(calls, ["standby:/api/admin-proxy"]);
  calls.length = 0;
  primaryReady = true;
  mutationStatus = 201;
  now += 101;
  result = await auto(req(path, true), upstream);
  assert.equal(await result.text(), "primary");
  assert.deepEqual(calls, [
    "primary:/rcat-release.json",
    "standby:/assets/rcat-parity-release.json",
    "primary:/api/admin-proxy"
  ]);
  calls.length = 0;
  mutationStatus = 503;
  result = await auto(req(path, true), upstream);
  assert.equal(result.status, 503);
  assert.deepEqual(calls, ["primary:/api/admin-proxy"]);
  calls.length = 0;
  // A different request may choose Candidate; the failed mutation was never replayed.
  mutationStatus = 201;
  result = await auto(req("/api/cms-auth/login", true), upstream);
  assert.equal(await result.text(), "candidate");
  assert.deepEqual(calls, ["standby:/api/cms-auth/login"]);
});

test("CMS auto selection remains a positive allowlist, not public replay or a caller-selected runtime", async () => {
  const calls = [];
  const auto = createPublicFailover({ verifyRelease: async () => false });
  const upstream = {
    primary: async (r) => {
      calls.push("primary:" + new URL(r.url).pathname);
      return new Response(null, { status: 402 });
    },
    standby: async (r) => {
      calls.push("standby:" + new URL(r.url).pathname);
      return new Response(null, { status: 401 });
    }
  };
  for (const path of [
    "/admin",
    "/admin/content",
    "/activate-account",
    "/reset-password",
    "/api/cms-auth/session",
    "/api/apps-script-proxy",
    "/api/health-aggregation"
  ]) {
    assert.equal((await auto(new Request(SITE + path), upstream)).status, 401, path);
    assert.equal(calls.at(-1), "standby:" + path);
  }
  for (const path of [
    "/adminish",
    "/admin/%2Fprivate",
    "/api/admin/content",
    "/api/cms-auth/unknown",
    "/api/complaint?unexpected=1",
    "/complaint",
    "/api/admin-proxy?_rcatPath=/admin",
    "/api/cms-auth/login?_vercel_share=secret",
    "/api/public/site-view"
  ]) {
    const r = new Request(SITE + path, { method: "POST", body: "fixture", headers: { "X-RCAT-Failover": "standby" } });
    assert.equal((await auto(r, upstream)).status, 402, path);
    assert.equal(calls.at(-1), "primary:" + new URL(r.url).pathname);
  }
});

// #905: anonymous release reads and real dispatches are separate counters.
function scenario({ primaryManifest = primary, standbyStatus = 200, beforeManifest, ...options } = {}) {
  const counts = { primary: 0, standby: 0, primaryManifest: 0, candidateManifest: 0 };
  let clock = 1000;
  const auto = createPublicFailover({ now: () => clock, verifyRelease: verifyPrimaryRelease, ...options });
  const handlers = {
    primary: async (request) => {
      if (new URL(request.url).pathname === "/rcat-release.json") {
        const attempt = ++counts.primaryManifest;
        const response = await beforeManifest?.(attempt, request);
        return response ?? Response.json(primaryManifest);
      }
      counts.primary++;
      return new Response("primary");
    },
    standby: async (request) => {
      if (new URL(request.url).pathname === "/assets/rcat-parity-release.json") {
        counts.candidateManifest++;
        return Response.json(candidate);
      }
      counts.standby++;
      return new Response("candidate", { status: standbyStatus, headers: { "Content-Type": "text/html" } });
    }
  };
  return {
    counts,
    handlers,
    advance: (ms) => (clock += ms),
    run: (path = "/", init) => auto(new Request(SITE + path, init), handlers)
  };
}

for (const concurrency of [1, 2, 10]) {
  for (const standbyStatus of [200, 503]) {
    test(`#905 concurrent matching release x${concurrency}, Candidate ${standbyStatus}, cold and warm`, async () => {
      const started = Promise.withResolvers();
      const release = Promise.withResolvers();
      const f = scenario({
        standbyStatus,
        beforeManifest: () => {
          started.resolve();
          return release.promise;
        }
      });
      const first = f.run();
      await started.promise;
      const others = Array.from({ length: concurrency - 1 }, () => f.run("/news"));
      await new Promise((resolve) => setTimeout(resolve, 10));
      release.resolve();
      const responses = await Promise.all([first, ...others]);
      responses.push(await f.run("/privacy-policy"));
      assert.deepEqual(
        responses.map((r) => [r.status, r.headers.get("X-RCAT-Failover")]),
        Array.from({ length: concurrency + 1 }, () => [200, null])
      );
      assert.deepEqual(f.counts, { primary: concurrency + 1, standby: 0, primaryManifest: 1, candidateManifest: 1 });
    });
  }
}

for (const runtimeFingerprint of ["2".repeat(64), undefined]) {
  test(`#905 ${runtimeFingerprint ? "mismatched" : "missing"} fingerprint avoids discarded documents in cold and warm isolates`, async () => {
    const primaryManifest = { ...primary, runtimeFingerprint };
    const warm = scenario({ primaryManifest });
    let coldDispatches = 0;
    for (let i = 0; i < 120; i++) {
      const cold = scenario({ primaryManifest });
      for (const f of [cold, warm]) assert.equal(await (await f.run()).text(), "candidate");
      warm.advance(1000);
      coldDispatches += cold.counts.primary;
    }
    assert.deepEqual([warm.counts.primary, coldDispatches], [0, 0]);
    assert.equal(warm.counts.primaryManifest, 4);
    assert.equal(warm.counts.candidateManifest, 4);
  });
}
for (const path of ["/api/complaint", "/api/cms-auth/login"]) {
  test(`#905 ten concurrent ${path} writes share only the verdict and each dispatch once`, async () => {
    const f = scenario({ primaryManifest: { ...primary, runtimeFingerprint: "2".repeat(64) }, standbyStatus: 503 });
    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, i) => f.run(path, { method: "POST", body: String(i) }))
    );
    assert.ok(responses.every((r) => r.status === 503));
    assert.deepEqual(f.counts, { primary: 0, standby: 10, primaryManifest: 1, candidateManifest: 1 });
  });
}
