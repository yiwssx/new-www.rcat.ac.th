import assert from "node:assert/strict";
import test from "node:test";
import { handleProtectedCandidate } from "./protected-candidate.mjs";
import { CMS_AUTH_ROUTE_TABLE } from "../../server/cmsAuth/dispatcher.mjs";

const ORIGIN = "https://www.rcat.ac.th";
const worker = "https://canonical-fixture.invalid";
const env = {
  CLOUDFLARE_ADMIN_API_URL: worker,
  CMS_AUTH_PROXY_SECRET: "fixture-secret-not-real".repeat(2),
  GOOGLE_APPS_SCRIPT_URL: "https://script.google.com/macros/s/fixture-media/exec",
  APPS_SCRIPT_BRIDGE_TOKEN: "fixture-bridge-token",
  COMPLAINT_API_URI: "https://script.google.com/macros/s/fixture-complaint/exec"
};
const csrf = "c".repeat(43);
const session = "s".repeat(43);
const cookies = "__Host-rcat_cms_session=" + session + "; __Host-rcat_cms_csrf=" + csrf;
const authHeaders = { Cookie: cookies, "X-RCAT-CSRF-Token": csrf, Origin: ORIGIN };
const loginPayload = { identifier: "fixture@example.invalid", password: "fixture-only" };
const now = new Date().toISOString();
const user = {
  id: "fixture",
  email: "fixture@example.invalid",
  username: null,
  name: "Fixture",
  role: "editor",
  isRoot: false,
  sessionId: "fixture-session",
  sessionVersion: 1,
  reauthenticatedAt: now,
  mfaVerifiedAt: now
};
const complaint = { subject: "ระบบไอที", name: "Fixture", phone: "0000000000", complaint: "fixture only", files: [] };
const json = (method, payload, headers = {}) => ({
  method,
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(payload)
});
function fixture(respond = () => Response.json({ error: "unexpected upstream" }, { status: 503 })) {
  const calls = [];
  const dispatch = (path, init) =>
    handleProtectedCandidate(new Request(new URL(path, ORIGIN), init), {
      env,
      trustedClientIp: "192.0.2.17",
      async fetchImpl(input, options) {
        // Simulate the locked workerd constructor's redirect-mode restriction on every fixture call.
        if (options.redirect === "error") throw new TypeError("Unsupported redirect mode: error");
        const call = { url: new URL(input), ...options, headers: new Headers(options.headers) };
        calls.push(call);
        return respond(call);
      }
    });
  return { calls, dispatch };
}

test("protected route table is canonical and never uses provider marker or unsafe fallback", async () => {
  const { dispatch, calls } = fixture();
  for (const path of [
    "https://wrong.invalid/api/cms-auth/login",
    "/api/cms-auth?_rcatCmsRoute=login",
    "/api/cms-auth/login?_rcatCmsRoute=login",
    "/api/complaint?_rcatComplaintRoute=csp-report",
    "/api/admin/users",
    "/admin",
    "/api/cms-auth/%6cogin",
    "/api/unknown"
  ]) {
    const response = await dispatch(path);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  for (const route of CMS_AUTH_ROUTE_TABLE) {
    const response = await dispatch(route.publicPath, { method: "PATCH" });
    assert.equal(response.status, 405, route.publicPath);
  }
  assert.equal(calls.length, 0);
  assert.equal((await handleProtectedCandidate(new Request(ORIGIN + "/api/admin-proxy"))).status, 503);
});

test("CMS login preserves cookie multiplicity, secure attributes, MFA and session identity with trusted forwarding", async () => {
  const { dispatch, calls } = fixture((call) => {
    assert.equal(call.url.origin, worker);
    assert.equal(call.headers.get("x-rcat-cms-auth-proxy-secret"), env.CMS_AUTH_PROXY_SECRET);
    assert.equal(call.headers.get("x-rcat-cms-client-ip"), "192.0.2.17");
    assert.equal(call.headers.get("cookie"), null);
    assert.equal(call.redirect, "manual");
    if (call.url.pathname.endsWith("/login"))
      return Response.json(
        { user },
        { headers: { "X-RCAT-CMS-New-Session-Token": session, "X-RCAT-CMS-New-CSRF-Token": csrf } }
      );
    assert.equal(call.headers.get("x-rcat-cms-session-token"), session);
    return Response.json({ user });
  });
  const login = await dispatch(
    "/api/cms-auth/login",
    json("POST", loginPayload, {
      Origin: ORIGIN,
      "X-Forwarded-For": "203.0.113.99",
      "X-RCAT-CMS-Auth-Proxy-Secret": "spoof"
    })
  );
  assert.equal(login.status, 200);
  const setCookies = login.headers.getSetCookie();
  assert.equal(setCookies.length, 3);
  assert.ok(setCookies.every((value) => /Secure/i.test(value) && /Path=\//i.test(value)));
  assert.ok(setCookies.some((value) => value.startsWith("__Host-rcat_cms_session=") && /HttpOnly/i.test(value)));
  assert.equal((await login.json()).user.role, "editor");
  assert.equal(login.headers.get("x-rcat-request-id"), calls[0].headers.get("x-rcat-request-id"));
  assert.equal((await dispatch("/api/cms-auth/session", { headers: { Cookie: cookies } })).status, 200);
  assert.equal((await dispatch("/api/cms-auth/session")).status, 401);
  assert.equal(calls.length, 2);

  const mfa = fixture(() =>
    Response.json(
      { mfaRequired: true, enrollmentRequired: false },
      { status: 202, headers: { "X-RCAT-CMS-New-MFA-Challenge-Token": "m".repeat(43) } }
    )
  );
  const challenge = await mfa.dispatch("/api/cms-auth/login", json("POST", loginPayload));
  assert.equal(challenge.status, 202);
  assert.deepEqual(await challenge.json(), { mfaRequired: true, enrollmentRequired: false });
  assert.equal(challenge.headers.getSetCookie().length, 3);
  assert.ok(
    challenge.headers
      .getSetCookie()
      .some((value) => value.startsWith("__Host-rcat_cms_mfa_challenge=" + "m".repeat(43)))
  );
});

test("Admin proxy requires session and CSRF, preserves revision/403/409 and never replays ambiguous writes", async () => {
  const path = "/api/admin-proxy?path=" + encodeURIComponent("/api/admin/content/fixture");
  const { dispatch, calls } = fixture((call) => {
    assert.equal(call.url.origin, worker);
    assert.equal(call.method, "PATCH");
    assert.equal(call.headers.get("x-rcat-expected-revision"), "7");
    assert.equal(call.headers.get("x-rcat-cms-session-token"), session);
    assert.equal(call.headers.get("x-rcat-cms-csrf-token"), csrf);
    return Response.json({ error: "revision conflict" }, { status: 409, headers: { ETag: '"rev-8"' } });
  });
  assert.equal((await dispatch(path, json("PATCH", {}))).status, 401);
  assert.equal((await dispatch(path, json("PATCH", {}, { Cookie: cookies }))).status, 403);
  assert.equal(
    (
      await dispatch(
        path,
        json(
          "PATCH",
          {},
          { ...authHeaders, Origin: "https://attacker.invalid", "X-Forwarded-Host": "attacker.invalid" }
        )
      )
    ).status,
    403
  );
  assert.equal(calls.length, 0);
  const result = await dispatch(
    path,
    json("PATCH", { title: "fixture" }, { ...authHeaders, "X-RCAT-Expected-Revision": "7" })
  );
  assert.equal(result.status, 409);
  assert.equal(result.headers.get("etag"), '"rev-8"');
  assert.deepEqual(await result.json(), { error: "revision conflict" });
  assert.equal(result.headers.get("x-rcat-request-id"), calls[0].headers.get("x-rcat-request-id"));
  const denied = fixture(() => Response.json({ error: "forbidden" }, { status: 403 }));
  assert.equal((await denied.dispatch(path, json("PATCH", {}, authHeaders))).status, 403);
  const ambiguous = fixture(() => {
    throw new Error("fixture lost response after dispatch");
  });
  assert.equal((await ambiguous.dispatch(path, json("PATCH", {}, authHeaders))).status, 502);
  assert.equal(ambiguous.calls.length, 1);
});

test("Media status and write preserve canonical capability and step-up, and complaint stays isolated", async () => {
  const denied = fixture(() =>
    Response.json({ error: "reauthentication required", assurance: "mfa" }, { status: 428 })
  );
  const mediaPath = "/api/apps-script-proxy";
  const media = json("POST", { resource: "deleteMedia", payload: { id: "fixture" } }, authHeaders);
  assert.equal((await denied.dispatch(mediaPath, media)).status, 428);
  assert.equal(denied.calls.length, 1);
  assert.equal(denied.calls[0].url.pathname, "/api/admin/media-bridge-authorization");

  const allowed = fixture((call) => {
    if (call.url.origin === worker) {
      if (call.url.pathname === "/api/admin/capabilities") return Response.json({ capabilities: ["media.read"] });
      return new Response(null, { status: 204 });
    }
    assert.equal(call.url.origin, "https://script.google.com");
    if (call.url.pathname.includes("fixture-media")) {
      assert.equal(call.url.searchParams.get("resource"), "media-delete");
      return Response.json({ ok: true });
    }
    assert.ok(call.url.pathname.includes("fixture-complaint"));
    return Response.json({ ok: true, message: "fixture only" });
  });
  assert.equal((await allowed.dispatch(mediaPath, { headers: authHeaders })).status, 200);
  assert.equal((await allowed.dispatch(mediaPath, media)).status, 200);
  assert.equal((await allowed.dispatch("/api/complaint", json("POST", complaint, { Origin: ORIGIN }))).status, 200);
  assert.equal(allowed.calls.length, 4);
  assert.equal(allowed.calls.filter((call) => call.url.pathname.includes("fixture-complaint")).length, 1);
  assert.equal(
    (
      await allowed.dispatch(
        "/api/complaint",
        json("POST", { ...complaint, files: [{ fileName: "x.pdf", mimeType: "application/pdf", data: "AAAA" }] })
      )
    ).status,
    400
  );
  assert.equal(allowed.calls.length, 4);
  const failed = fixture(() => {
    throw new Error("lost response");
  });
  assert.equal((await failed.dispatch("/api/complaint", json("POST", complaint))).status, 502);
  assert.equal(failed.calls.length, 1);
});

test("CSP, health and bounded protected responses have no cache or unapproved fetch", async () => {
  const { dispatch, calls } = fixture((call) => {
    if (call.url.origin === worker) return Response.json({ items: [] });
    assert.equal(call.url.origin, "https://api.github.com");
    return Response.json({});
  });
  const csp = await dispatch("/api/csp-report", json("POST", { "csp-report": {} }));
  assert.equal(csp.status, 204);
  assert.equal(await csp.text(), "");
  assert.equal((await dispatch("/api/health-aggregation")).status, 401);
  assert.equal(calls.length, 0);
  const health = await dispatch("/api/health-aggregation", { headers: authHeaders });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("cache-control"), "no-store");
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url.pathname, "/api/admin/runtime-incidents");

  const oversize = fixture(
    () => new Response(new Uint8Array(8 * 1024 * 1024 + 1), { headers: { "Content-Type": "application/octet-stream" } })
  );
  const result = await oversize.dispatch("/api/admin-proxy?path=" + encodeURIComponent("/api/admin/fixture"), {
    headers: authHeaders
  });
  assert.equal(result.status, 502);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.equal(oversize.calls.length, 1);
});

test("Workerd-compatible manual redirect rejects all Fetch redirect statuses without forwarding or replay", async () => {
  const path = "/api/admin-proxy?path=" + encodeURIComponent("/api/admin/content/fixture");
  for (const status of [301, 302, 303, 307, 308]) {
    let canceled = false;
    const f = fixture((call) => {
      assert.equal(call.url.origin, worker);
      assert.equal(call.redirect, "manual");
      return new Response(
        new ReadableStream({
          cancel() {
            canceled = true;
          }
        }),
        {
          status,
          headers: { Location: "https://attacker.invalid/collect" }
        }
      );
    });
    const result = await f.dispatch(path, json("PATCH", { title: "fixture" }, authHeaders));
    assert.equal(result.status, 502);
    assert.equal(result.headers.get("location"), null);
    assert.equal(f.calls.length, 1);
    assert.equal(canceled, true);
  }
  // HEAD-like 304 is not a redirect under Fetch; preserve the canonical status.
  const notModified = fixture((call) => {
    assert.equal(call.redirect, "manual");
    return new Response(null, { status: 304, headers: { ETag: '"unchanged"' } });
  });
  const result = await notModified.dispatch(path, { headers: authHeaders });
  assert.equal(result.status, 304);
  assert.equal(result.headers.get("etag"), '"unchanged"');
  assert.equal(notModified.calls.length, 1);
});

test("authorized canonical backup download streams >8 MiB with cancellation and no replay", async () => {
  const path = "/api/admin-proxy?path=" + encodeURIComponent("/api/admin/backup/download");
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": 'attachment; filename="rcat-d1-backup-production-2026-11-29.json"',
    "CDN-Cache-Control": "public"
  };
  const chunkSize = 64 * 1024;
  const chunkCount = 160;
  let pulls = 0;
  let canceled = false;
  const makeBody = () =>
    new ReadableStream(
      {
        pull(controller) {
          if (pulls === chunkCount) controller.close();
          else controller.enqueue(new Uint8Array(chunkSize).fill(++pulls % 256));
        },
        cancel() {
          canceled = true;
        }
      },
      { highWaterMark: 0 }
    );
  const f = fixture(() => new Response(makeBody(), { headers }));
  assert.equal((await f.dispatch(path)).status, 401);
  assert.equal(f.calls.length, 0);
  const result = await f.dispatch(path, { headers: authHeaders });
  assert.equal(result.status, 200);
  assert.equal(pulls, 0, "proxy consumed backup before client demand");
  assert.equal(result.headers.get("content-disposition"), headers["Content-Disposition"]);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.equal(result.headers.has("cdn-cache-control"), false);
  const reader = result.body.getReader();
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
  }
  assert.equal(received, chunkSize * chunkCount);
  assert.equal(f.calls.length, 1);
  pulls = 0;
  const second = await f.dispatch(path, { headers: authHeaders });
  const secondReader = second.body.getReader();
  await secondReader.read();
  await secondReader.cancel("client canceled");
  assert.equal(canceled, true);
  assert.equal(pulls, 1);
  assert.equal(f.calls.length, 2);
  const denied = fixture(() => Response.json({ error: "forbidden" }, { status: 403 }));
  assert.equal((await denied.dispatch(path, { headers: authHeaders })).status, 403);
  assert.equal(denied.calls.length, 1);
  const failed = fixture(
    () =>
      new Response(
        new ReadableStream(
          {
            pull(controller) {
              controller.error(new Error("fixture stream failed"));
            }
          },
          { highWaterMark: 0 }
        ),
        { headers }
      )
  );
  const incomplete = await failed.dispatch(path, { headers: authHeaders });
  assert.equal(incomplete.status, 200);
  await assert.rejects(incomplete.arrayBuffer(), /fixture stream failed/);
  assert.equal(failed.calls.length, 1, "failed download replayed");
});

test("Apps Script ContentService redirects retrieve only the one-time result, never replay POST or disclose body", async () => {
  const valid = "https://script.googleusercontent.com/macros/echo?user_content_key=fixture";
  const payload = {
    ...complaint,
    files: [
      {
        fileName: "fixture.pdf",
        mimeType: "application/pdf",
        data: Buffer.from("%PDF-1.4\nfixture").toString("base64")
      }
    ]
  };
  for (const [status, location, expected] of [
    [302, valid, 200],
    [303, valid, 200],
    [307, valid, 502],
    [308, valid, 502],
    [302, "https://attacker.invalid/macros/echo", 502],
    [302, "https://script.googleusercontent.com.attacker.invalid/macros/echo", 502],
    [302, "https://script.googleusercontent.com/other", 502]
  ]) {
    const { dispatch, calls } = fixture((call) => {
      if (call.url.origin === "https://script.google.com") {
        assert.equal(call.method, "POST");
        assert.equal(call.redirect, "manual");
        assert.deepEqual(JSON.parse(call.body).files, payload.files);
        return new Response(null, { status, headers: { Location: location } });
      }
      assert.equal(call.url.href, valid);
      assert.equal(call.method, "GET");
      assert.equal(call.body, undefined);
      assert.deepEqual([...call.headers], [["accept", "application/json"]]);
      assert.equal(call.redirect, "manual");
      return Response.json({ ok: true, message: "fixture only" });
    });
    const response = await dispatch("/api/complaint", json("POST", payload, { Origin: ORIGIN }));
    assert.equal(response.status, expected, location);
    assert.equal(calls.filter((call) => call.method === "POST").length, 1);
    assert.equal(calls.length, expected === 200 ? 2 : 1);
  }
});
