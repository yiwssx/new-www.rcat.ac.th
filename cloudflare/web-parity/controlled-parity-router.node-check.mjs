import assert from "node:assert/strict";
import test from "node:test";
import { dispatchControlledParity } from "./controlled-parity-router.mjs";

const ORIGIN = "https://www.rcat.ac.th";
function fixture() {
  const calls = [];
  let sequence = 0;
  const runtime = (name) => async (request) => {
    const body = await request.text();
    calls.push({ name, url: request.url, method: request.method, body });
    if (request.method === "POST") {
      sequence += 1; // one canonical fixture store shared by both runtimes
      if (body === "lost") throw new Error("write happened, response lost");
    }
    return Response.json({ sequence, runtime: name });
  };
  return {
    calls,
    primary: runtime("primary"),
    standby: runtime("standby"),
    get sequence() {
      return sequence;
    }
  };
}

test("controlled same-host primary → standby → primary selects exactly one runtime per request", async () => {
  const f = fixture();
  const path = ORIGIN + "/api/complaint";
  for (const mode of ["primary", "standby", "primary"]) {
    const r = await dispatchControlledParity(
      new Request(path, {
        method: "POST",
        body: mode,
        headers: { "X-RCAT-Failover": mode === "primary" ? "standby" : "primary" }
      }),
      { ...f, mode }
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).runtime, mode);
  }
  assert.equal(f.sequence, 3);
  assert.deepEqual(
    f.calls.map((c) => c.name),
    ["primary", "standby", "primary"]
  );
  assert.ok(f.calls.every((c) => c.url === path));
});

test("unknown mode and host fail closed; selected runtime failure is never replayed", async () => {
  const f = fixture();
  const path = ORIGIN + "/api/admin-proxy";
  for (const [url, mode, reason] of [
    ["https://other.invalid/api/admin-proxy", "primary", "wrong-hostname"],
    [path, "auto", "runtime-unconfigured"],
    [path, undefined, "runtime-unconfigured"]
  ]) {
    const response = await dispatchControlledParity(new Request(url), { ...f, mode });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("x-rcat-gateway"), reason);
  }
  assert.equal(f.calls.length, 0);
  const failed = await dispatchControlledParity(new Request(path, { method: "POST", body: "lost" }), {
    ...f,
    mode: "standby"
  });
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.get("cache-control"), "no-store");
  assert.equal(failed.headers.get("x-rcat-gateway"), "runtime-exception");
  assert.equal((await failed.text()).includes("write happened"), false);
  assert.equal(f.sequence, 1);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].name, "standby");
});

test("503/409/403 from selected runtime are returned unchanged rather than retried", async () => {
  for (const status of [503, 409, 403]) {
    let primaryCalls = 0;
    let standbyCalls = 0;
    const response = await dispatchControlledParity(new Request(ORIGIN + "/api/admin-proxy"), {
      mode: "primary",
      primary: async () => {
        primaryCalls += 1;
        return new Response(null, { status });
      },
      standby: async () => {
        standbyCalls += 1;
        return new Response(null, { status: 200 });
      }
    });
    assert.equal(response.status, status);
    assert.equal(response.headers.get("x-rcat-gateway"), null);
    assert.equal(primaryCalls, 1);
    assert.equal(standbyCalls, 0);
  }
});
