import assert from "node:assert/strict";
import test from "node:test";
import candidateConfig from "./wrangler.candidate.json" with { type: "json" };
import gatewayConfig from "./wrangler.controlled-gateway.json" with { type: "json" };
import {
  SITE_ORIGIN,
  CANONICAL_API_ORIGIN,
  INGRESS_SECRET_HEADER,
  INGRESS_IP_HEADER,
  trustedCandidateIp,
  makeParityBindingRequest,
  createProductionFetch,
  validIngressIp
} from "./production-boundary.mjs";
import { handleControlledParityGateway } from "./controlled-parity-gateway.mjs";

const secret = "fixture-ingress-not-real".repeat(2);
const IP = "192.0.2.17";
const SIGNAL = new AbortController().signal;
const MEDIA = "https://script.google.com/macros/s/fixture-media/exec";
const COMPLAINT = "https://script.google.com/macros/s/fixture-complaint/exec";

test("checked-in candidate release configs have no direct public ingress or D1 and default to primary", () => {
  for (const config of [candidateConfig, gatewayConfig]) {
    assert.equal(config.workers_dev, false);
    assert.equal(config.preview_urls, false);
    assert.deepEqual(config.routes, []);
    assert.equal(config.d1_databases, undefined);
    assert.equal(config.vars?.PARITY_INGRESS_SECRET, undefined);
  }
  assert.equal(gatewayConfig.vars.PARITY_MODE, "primary");
  assert.deepEqual(candidateConfig.services, [
    { binding: "PUBLIC_API", service: "rcat-public-api-preview" },
    { binding: "CANONICAL_API", service: "rcat-public-api-preview" }
  ]);
  assert.equal(candidateConfig.assets.not_found_handling, "none");
});

test("private ingress overwrites caller headers and preserves original body; missing/forged credentials and nonvisitor IP fail closed", async () => {
  const original = new Request(SITE_ORIGIN + "/api/complaint", {
    method: "POST",
    body: "fixture",
    headers: {
      [INGRESS_SECRET_HEADER]: "attacker",
      [INGRESS_IP_HEADER]: "203.0.113.9",
      "CF-Connecting-IP": "203.0.113.9",
      "X-Forwarded-For": "203.0.113.9",
      Cookie: "session=fixture",
      Origin: SITE_ORIGIN
    }
  });
  assert.equal(trustedCandidateIp(original, secret), null);
  const request = makeParityBindingRequest(original, secret, IP);
  assert.equal(trustedCandidateIp(request, secret), IP);
  assert.equal(request.headers.get("cf-connecting-ip"), null);
  assert.equal(request.headers.get("x-forwarded-for"), null);
  assert.equal(request.headers.get("cookie"), "session=fixture");
  assert.equal(await request.text(), "fixture");
  for (const ip of ["", "203.0.113.9, 192.0.2.17", "2a06:98c0:3600::103", "2a06:98c0:3600:0:0:0:0:103", "fe80::1%eth0"])
    assert.equal(validIngressIp(ip), false, ip);
  assert.equal(trustedCandidateIp(request, "wrong".repeat(8)), null);
});

test("canonical auth/admin are service-binding-only; misses cannot access the public network", async () => {
  let bound = 0;
  let external = 0;
  const fetchImpl = createProductionFetch(
    {
      CANONICAL_API: {
        fetch: async (r) => {
          bound++;
          assert.equal(r.redirect, "manual");
          assert.equal(new URL(r.url).origin, CANONICAL_API_ORIGIN);
          throw new Error("binding unavailable");
        }
      }
    },
    SIGNAL,
    async () => {
      external++;
      return new Response("unexpected");
    }
  );
  await assert.rejects(() =>
    fetchImpl(CANONICAL_API_ORIGIN + "/api/internal/cms-auth/login", { method: "POST", body: "{}" })
  );
  await assert.rejects(() => fetchImpl(CANONICAL_API_ORIGIN + "/api/public/home"));
  await assert.rejects(() => fetchImpl("https://attacker.invalid/api/admin/content"));
  assert.equal(bound, 1);
  assert.equal(external, 0);
});

test("outbound transport allows only configured Apps Script endpoints and credential-free result GET; never follows POST redirects", async () => {
  const calls = [];
  const fetchImpl = createProductionFetch(
    { GOOGLE_APPS_SCRIPT_URL: MEDIA, COMPLAINT_API_URI: COMPLAINT },
    SIGNAL,
    async (url, init) => {
      calls.push({ url: String(url), ...init });
      return new Response(null, {
        status: 302,
        headers: { Location: "https://script.googleusercontent.com/macros/echo?key=fixture" }
      });
    }
  );
  const r = await fetchImpl(MEDIA + "?resource=media-upload-start", {
    method: "POST",
    body: "bridge-payload",
    headers: { Cookie: "private", Authorization: "private", "Content-Type": "text/plain" }
  });
  assert.equal(r.status, 302);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].redirect, "manual");
  assert.equal(calls[0].headers.get("cookie"), null);
  assert.equal(calls[0].headers.get("authorization"), null);
  for (const [url, method] of [
    [MEDIA + "?resource=unknown", "POST"],
    [COMPLAINT + "?resource=media", "POST"],
    ["https://script.google.com/macros/s/unapproved/exec", "POST"],
    ["https://script.googleusercontent.com/macros/echo?key=x", "POST"],
    ["https://api.github.com/repos/other/project", "GET"],
    ["https://facebook.com.attacker.invalid/", "GET"]
  ])
    await assert.rejects(() => fetchImpl(url, { method }));
  assert.equal(calls.length, 1);
});

test("Facebook redirects stay on approved HTTPS hosts, no arbitrary redirects or external response overflow", async () => {
  let calls = 0;
  const fetchImpl = createProductionFetch({}, SIGNAL, async () => {
    calls++;
    return new Response(null, { status: 302, headers: { Location: "https://attacker.invalid/collect" } });
  });
  await assert.rejects(() => fetchImpl("https://www.facebook.com/fixture", { redirect: "follow" }));
  assert.equal(calls, 1);
  const big = createProductionFetch({}, SIGNAL, async () => new Response(new Uint8Array(8 * 1024 * 1024 + 1)));
  await assert.rejects(async () => await (await big("https://cdn.fbcdn.net/fixture.png")).arrayBuffer());
});

test("controlled gateway preserves single dispatch A/B/A and never replays on failure", async () => {
  const primary = [];
  const standby = [];
  const releaseProbes = [];
  const release = (provider, environment) =>
    Response.json({
      schemaVersion: 1,
      provider,
      environment,
      repository: "yiwssx/new-www.rcat.ac.th",
      ref: "main",
      sha: "a".repeat(40),
      runtimeFingerprint: "b".repeat(64)
    });
  const env = {
    PARITY_INGRESS_SECRET: secret,
    PARITY: {
      fetch: async (request) => {
        assert.equal(trustedCandidateIp(request, secret), IP);
        if (new URL(request.url).pathname === "/assets/rcat-parity-release.json") {
          releaseProbes.push("candidate");
          return release("cloudflare", "candidate");
        }
        const body = await request.text();
        standby.push(body);
        if (body === "lost") throw new Error("outcome lost");
        return Response.json({ mode: "standby" });
      }
    }
  };
  const fetchOrigin = async (request) => {
    assert.equal(new URL(request.url).origin, "https://new-wwwrcatacth-rcat-it-dev-team.vercel.app");
    assert.equal(request.headers.get("X-RCAT-Parity-Ingress"), null);
    assert.equal(request.headers.get("X-RCAT-Parity-Client-IP"), null);
    if (new URL(request.url).pathname === "/rcat-release.json") {
      releaseProbes.push("primary");
      return release("vercel", "production");
    }
    primary.push(await request.text());
    return Response.json({ mode: "primary" });
  };
  for (const mode of ["primary", "standby", "primary"]) {
    const r = await handleControlledParityGateway(
      new Request(SITE_ORIGIN + "/api/complaint", {
        method: "POST",
        body: mode,
        headers: {
          "X-RCAT-Failover": mode === "primary" ? "standby" : "primary",
          "X-RCAT-Parity-Ingress": "forged",
          "X-RCAT-Parity-Client-IP": "192.0.2.77"
        }
      }),
      { ...env, PARITY_MODE: mode },
      { fetchOrigin, trustedClientIp: IP }
    );
    assert.equal((await r.json()).mode, mode);
  }
  assert.deepEqual(primary, ["primary", "primary"]);
  assert.deepEqual(standby, ["standby"]);
  assert.equal(
    (
      await handleControlledParityGateway(
        new Request(SITE_ORIGIN + "/api/complaint", { method: "POST", body: "lost" }),
        { ...env, PARITY_MODE: "standby" },
        { fetchOrigin, trustedClientIp: IP }
      )
    ).status,
    503
  );
  assert.deepEqual(standby, ["standby", "lost"]);
  assert.equal(primary.length, 2);
  assert.equal(
    (
      await handleControlledParityGateway(
        new Request(SITE_ORIGIN + "/"),
        { ...env, PARITY_MODE: "standby" },
        { fetchOrigin }
      )
    ).status,
    503
  );
  assert.equal(
    (
      await handleControlledParityGateway(
        new Request(SITE_ORIGIN + "/"),
        { ...env, PARITY_MODE: "unrecognized" },
        { fetchOrigin, trustedClientIp: IP }
      )
    ).status,
    503
  );
  assert.equal(standby.length, 2);
  assert.equal(primary.length, 2);

  // Auto is now an explicit valid mode: healthy public reads stay on primary.
  const auto = await handleControlledParityGateway(
    new Request(SITE_ORIGIN + "/"),
    { ...env, PARITY_MODE: "auto" },
    { fetchOrigin, trustedClientIp: IP }
  );
  assert.equal(auto.status, 200);
  assert.equal((await auto.json()).mode, "primary");
  assert.equal(auto.headers.has("X-RCAT-Failover"), false);
  assert.deepEqual(primary, ["primary", "primary", ""]);
  assert.deepEqual(standby, ["standby", "lost"]);
  assert.deepEqual(releaseProbes.sort(), ["candidate", "primary"]);

  // An ambiguous protected write in auto mode must still never be replayed.
  const write = await handleControlledParityGateway(
    new Request(SITE_ORIGIN + "/api/complaint", { method: "POST", body: "auto-lost" }),
    { ...env, PARITY_MODE: "auto" },
    {
      fetchOrigin: async (request) => {
        primary.push(await request.text());
        throw new Error("outcome lost");
      },
      trustedClientIp: IP
    }
  );
  assert.equal(write.status, 503);
  assert.deepEqual(primary, ["primary", "primary", "", "auto-lost"]);
  assert.deepEqual(standby, ["standby", "lost"]);
});

test("controlled primary pins the project alias, preserves auth/CSRF and never retries a 401", async () => {
  const calls = [];
  const cookie = "__Host-rcat_cms_session=" + "a".repeat(43);
  const fetchOrigin = async (request, init) => {
    calls.push({ request, init });
    return new Response(null, { status: 401 });
  };
  const env = { PARITY_MODE: "primary" };
  const dispatch = (request) => handleControlledParityGateway(request, env, { fetchOrigin });
  const session = await dispatch(new Request(SITE_ORIGIN + "/api/cms-auth/session", { headers: { Cookie: cookie } }));
  assert.equal(session.status, 401);
  assert.equal(calls.length, 1);
  for (const [origin, fetchSite, expected] of [
    [SITE_ORIGIN, "same-origin", "https://new-wwwrcatacth-rcat-it-dev-team.vercel.app"],
    [SITE_ORIGIN, "cross-site", SITE_ORIGIN],
    ["https://foreign.invalid", "cross-site", "https://foreign.invalid"]
  ]) {
    const response = await dispatch(
      new Request(SITE_ORIGIN + "/api/admin-proxy?path=%2Fapi%2Fadmin%2Fcontent", {
        method: "POST",
        body: "fixture",
        headers: {
          Origin: origin,
          "Sec-Fetch-Site": fetchSite,
          Cookie: cookie,
          "X-Forwarded-Host": "foreign.invalid",
          Forwarded: "host=foreign.invalid"
        }
      })
    );
    assert.equal(response.status, 401);
    const { request, init } = calls.at(-1);
    assert.equal(
      request.url,
      "https://new-wwwrcatacth-rcat-it-dev-team.vercel.app/api/admin-proxy?path=%2Fapi%2Fadmin%2Fcontent"
    );
    assert.equal(request.headers.get("Origin"), expected);
    assert.equal(request.headers.get("Cookie"), cookie);
    assert.equal(request.headers.get("X-Forwarded-Host"), null);
    assert.equal(request.headers.get("Forwarded"), null);
    assert.equal(request.headers.get("X-RCAT-Origin-Bridge"), "rcat-origin-v1");
    assert.equal(init.redirect, "manual");
    assert.equal(await request.text(), "fixture");
  }
  assert.equal(calls.length, 4);
  const loop = await handleControlledParityGateway(new Request(SITE_ORIGIN + "/news"), env, {
    fetchOrigin: async () => new Response(null, { status: 308, headers: { Location: SITE_ORIGIN + "/news" } })
  });
  assert.equal(loop.status, 508);
});
