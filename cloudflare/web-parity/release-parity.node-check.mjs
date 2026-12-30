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
  assert.equal(await check(), "verified");
  assert.equal(await check({ ...candidate, runtimeFingerprint: "0".repeat(64) }), "mismatch");
  assert.equal(
    await check(new Response("x".repeat(5000), { headers: { "Content-Type": "application/json" } })),
    "unavailable"
  );
  assert.equal(await check(new Response("not-json")), "unavailable");
});

test("failback stays on Candidate while primary is stale and resumes only after a matching release", async () => {
  let now = 100;
  let matched = true;
  let primaryStatus = 402;
  let probes = 0;
  const auto = createPublicFailover({
    now: () => now,
    cooldown: 100,
    verifyRelease: async () => {
      probes++;
      return matched ? "verified" : "mismatch";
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
  assert.equal(probes, 1);
  matched = false;
  now += 100;
  primaryStatus = 200;
  assert.equal((await run()).headers.get("X-RCAT-Failover"), "primary-version-mismatch");
  assert.equal(probes, 2);
  assert.equal((await run()).headers.get("X-RCAT-Failover"), "primary-version-mismatch");
  now += 100;
  matched = true;
  assert.equal(await (await run()).text(), "primary");
  assert.equal(await (await run("/news")).text(), "primary");
  assert.equal(probes, 3);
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
  const auto = createPublicFailover({ verifyRelease: async () => "mismatch" });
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
    "/api/public/site-view?unexpected=1"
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

test("a stalled owner loses its lease and cannot publish an obsolete result in either direction", async () => {
  for (const newerMatches of [true, false]) {
    const delayed = Promise.withResolvers();
    const mismatch = { ...primary, runtimeFingerprint: "4".repeat(64) };
    const f = scenario({
      beforeManifest: (n) => (n === 1 ? delayed.promise : Response.json(newerMatches ? primary : mismatch))
    });
    const old = f.run();
    f.advance(3001);
    const expected = newerMatches ? "primary" : "candidate";
    assert.equal(await (await f.run()).text(), expected);
    delayed.resolve(Response.json(newerMatches ? mismatch : primary));
    assert.equal(await (await old).text(), expected);
    assert.equal(await (await f.run()).text(), expected);
    assert.equal(f.counts.primaryManifest, 2);
    assert.equal(f.counts[newerMatches ? "standby" : "primary"], 0);
  }
});

test("aborting a waiting reader or the probe owner never commits a denial or replays a body", async () => {
  for (const owner of [true, false]) {
    const first = Promise.withResolvers();
    const f = scenario({ beforeManifest: (n) => (n === 1 ? first.promise : undefined) });
    const controller = new AbortController();
    const init = { method: "POST", body: "fixture", signal: controller.signal };
    const a = owner ? f.run("/api/complaint", init) : f.run();
    const b = owner ? f.run() : f.run("/api/complaint", init);
    controller.abort();
    assert.equal((await (owner ? a : b)).status, 503);
    first.resolve(Response.json(primary));
    assert.equal(await (await (owner ? b : a)).text(), "primary");
    assert.equal(f.counts.primary, 1);
    assert.equal(f.counts.standby, 0);
    assert.equal(f.counts.primaryManifest, owner ? 2 : 1);
  }
});

test("probe timeout is bounded and an unavailable release is not a mismatch", async () => {
  const delayed = Promise.withResolvers();
  const f = scenario({
    probeTimeout: 25,
    beforeManifest: (n) => (n === 1 ? delayed.promise : undefined),
    standbyStatus: 503
  });
  const response = await f.run();
  assert.equal(response.status, 503);
  assert.equal(f.counts.primary, 0);
  assert.equal(await (await f.run()).text(), "primary");
  delayed.resolve(Response.json({ ...primary, runtimeFingerprint: "5".repeat(64) }));
  assert.equal(await (await f.run()).text(), "primary");
  assert.equal(f.counts.primaryManifest, 2);
  const unavailable = scenario({ primaryManifest: { ...primary, runtimeFingerprint: undefined } });
  assert.equal((await unavailable.run()).headers.get("X-RCAT-Failover"), "primary-release-unavailable");
});

test("metadata and actual 401/403/429 remain denials, never replayed or shared", async () => {
  for (const status of [401, 403, 429]) {
    for (const metadata of [true, false]) {
      const f = scenario({ beforeManifest: (n) => (metadata && n === 1 ? new Response(null, { status }) : undefined) });
      const primaryHandler = f.handlers.primary;
      if (!metadata)
        f.handlers.primary = async (r) =>
          new URL(r.url).pathname === "/news" ? new Response(null, { status }) : primaryHandler(r);
      assert.equal((await f.run("/news")).status, status);
      assert.equal((await f.run("/")).status, 200);
      assert.equal(f.counts.standby, 0);
    }
  }
});

test("provider pause on metadata and concurrent recovery require one bounded check per window", async () => {
  for (const [status, marker] of [
    [402, "DEPLOYMENT_DISABLED"],
    [503, "DEPLOYMENT_PAUSED"]
  ]) {
    let paused = true;
    const f = scenario({
      beforeManifest: () => (paused ? new Response(null, { status, headers: { "X-Vercel-Error": marker } }) : undefined)
    });
    const burst = () => Promise.all(Array.from({ length: 10 }, () => f.run("/news")));
    const results = await burst();
    assert.ok(
      results.every(
        (r) => r.status === 200 && ["primary-" + status, "circuit-open"].includes(r.headers.get("X-RCAT-Failover"))
      )
    );
    assert.equal(f.counts.primaryManifest, 1);
    assert.equal(f.counts.primary, 0);
    paused = false;
    f.advance(30000);
    assert.ok((await burst()).every((r) => r.status === 200 && !r.headers.has("X-RCAT-Failover")));
    assert.equal(f.counts.primaryManifest, 2);
    assert.equal(f.counts.primary, 10);
  }
});

test("the pinned workerd supports manual redirect handling only and release reads never follow a redirect", async () => {
  for (const redirected of ["primary", "candidate"]) {
    const seen = [];
    const read = (side) => async (request) => {
      seen.push([side, request.redirect, new URL(request.url).pathname]);
      return side === redirected
        ? new Response(null, { status: 302, headers: { Location: "https://untrusted.invalid" } })
        : Response.json(side === "primary" ? primary : candidate);
    };
    const verdict = await verifyPrimaryRelease(
      { primary: read("primary"), standby: read("candidate") },
      new AbortController().signal
    );
    assert.equal(verdict, "unavailable");
    assert.deepEqual(seen, [
      ["primary", "manual", "/rcat-release.json"],
      ["candidate", "manual", "/assets/rcat-parity-release.json"]
    ]);
  }
});

test("in-flight public responses respect refreshed incompatibility without replaying denials or writes", async () => {
  for (const [path, status, method] of [
    ["/news", 200, "GET"],
    ["/news", 429, "GET"],
    ["/api/complaint", 201, "POST"]
  ]) {
    const entered = Promise.withResolvers();
    const releaseResponse = Promise.withResolvers();
    const f = scenario({
      beforeManifest: (n) => (n === 1 ? undefined : Response.json({ ...primary, runtimeFingerprint: "9".repeat(64) }))
    });
    const read = f.handlers.primary;
    let dispatches = 0;
    f.handlers.primary = async (r) => {
      if (new URL(r.url).pathname !== path) return read(r);
      dispatches++;
      entered.resolve();
      await releaseResponse.promise;
      return new Response("old", { status });
    };
    const delayed = f.run(path, { method });
    await entered.promise;
    f.advance(30001);
    assert.equal(await (await f.run("/")).text(), "candidate");
    releaseResponse.resolve();
    const result = await delayed;
    assert.equal(result.status, status);
    assert.equal(await result.text(), status === 200 ? "candidate" : "old");
    assert.equal(dispatches, 1);
    assert.equal(f.counts.standby, status === 200 ? 2 : 1);
    assert.equal(f.counts.primaryManifest, 2);
  }
});

test("a local ingress rejection on a protected request cannot poison release selection for a trusted visitor", async () => {
  const f = scenario();
  const candidateHandler = f.handlers.standby;
  f.handlers.standby = async () =>
    new Response(null, { status: 503, headers: { "X-RCAT-Gateway": "standby-ingress-rejected" } });
  assert.equal((await f.run("/api/complaint", { method: "POST" })).status, 503);
  f.handlers.standby = candidateHandler;
  assert.equal(await (await f.run()).text(), "primary");
  assert.equal(f.counts.primaryManifest, 2);
});

test("when only Candidate is eligible its explicit denial is not converted to an outage", async () => {
  for (const status of [401, 403, 429]) {
    const f = scenario({ primaryManifest: {}, standbyStatus: status });
    const response = await f.run("/news");
    assert.equal(response.status, status);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(f.counts.primary, 0);
    assert.equal(f.counts.standby, 1);
  }
});
