import test from "node:test";
import assert from "node:assert/strict";
import { buildFieldRequest, classifyRemoteSessionFailure, runPrivateFieldChecks } from "./private-field.mjs";

const SECRET = "synthetic-fixture-not-a-real-secret".repeat(2);
const ORIGIN = "https://www.rcat.ac.th";

test("field requests only allow fixed read paths and hashed build assets, never protected endpoints or writes", () => {
  for (const path of [
    "/api/cms-auth/session",
    "/api/admin-proxy",
    "/api/complaint",
    "/api/public/content-view",
    "/api/public/home?x=1",
    "https://evil.invalid/",
    "//evil.invalid",
    "/assets/../admin.js",
    "/assets/foo.js?x=1"
  ]) {
    assert.throws(() => buildFieldRequest(path, SECRET), /path rejected/);
  }
  for (const method of ["POST", "PATCH", "PUT", "DELETE", "OPTIONS"])
    assert.throws(() => buildFieldRequest("/", SECRET, { method }), /method rejected/);
  const marker = buildFieldRequest("/assets/rcat-parity-release.json", SECRET);
  assert.equal(marker.url, ORIGIN + "/assets/rcat-parity-release.json");
  assert.throws(() => buildFieldRequest("/assets/another.json", SECRET), /path rejected/);
  assert.throws(() => buildFieldRequest("/assets/rcat-parity-release.json?x=1", SECRET), /path rejected/);
  const approved = buildFieldRequest("/assets/index-file123.js", SECRET, { method: "HEAD" });
  assert.equal(approved.url, ORIGIN + "/assets/index-file123.js");
  assert.equal(approved.method, "HEAD");
  assert.equal(approved.redirect, "manual");
  assert.equal(approved.headers.get("X-RCAT-Parity-Client-IP"), "192.0.2.17");
  assert.equal(approved.headers.get("X-RCAT-Parity-Ingress"), SECRET);
  assert.equal(approved.headers.get("Cookie"), null);
  assert.equal(buildFieldRequest("/", SECRET, { ingress: false }).headers.has("X-RCAT-Parity-Ingress"), false);
});

function fixture({ uppercaseTags = false } = {}) {
  const calls = [];
  let nonceCounter = 0;
  const candidate = {
    async fetch(url, init) {
      const path = new URL(url).pathname;
      calls.push({ path, method: init.method });
      if (!init.headers.has("X-RCAT-Parity-Ingress")) return new Response(null, { status: 404 });
      if (path === "/" || path === "/privacy-policy") {
        const nonce = ("n" + ++nonceCounter).padEnd(32, "a");
        const html =
          '<html data-rcat-ssr="true"><script nonce="' +
          nonce +
          '" data-rcat-client-entry="true" src="/assets/index-abc.js"></script><link data-rcat-client-stylesheet="true" href="/assets/index-abc.css"><link rel="canonical" href="' +
          ORIGIN +
          path +
          '"></html>';
        const markup = uppercaseTags
          ? html.replace("<script ", "<SCRIPT ").replace("</script>", "</SCRIPT>").replace("<link ", "<LINK ")
          : html;
        return new Response(init.method === "HEAD" ? null : markup, {
          headers: {
            "Content-Type": "text/html",
            "Cache-Control": "no-store",
            "X-RCAT-SSR-Mode": "candidate",
            "Content-Security-Policy": "script-src 'nonce-" + nonce + "'"
          }
        });
      }
      if (path === "/assets/not-a-real-build-asset.js") return new Response(null, { status: 404 });
      if (path.startsWith("/assets/"))
        return new Response("asset", {
          headers: {
            "Content-Type": path.endsWith(".js") ? "text/javascript" : "text/css",
            "X-RCAT-SSR-Asset": "candidate"
          }
        });
      if (path === "/api/public/home")
        return Response.json({
          generatedAt: "2026-11-30T00:00:00Z",
          visitorStats: {},
          carouselSlides: [],
          externalServices: [],
          latestNews: [],
          latestAnnouncements: [],
          procurementItems: [],
          jobOpportunityItems: [],
          achievementItems: [],
          programItems: [],
          documentItems: [],
          eventItems: [],
          media: []
        });
      if (path === "/api/public/shell")
        return Response.json({
          generatedAt: "2026-11-30T00:00:00Z",
          menu: [],
          siteSettings: {},
          homepageSettings: {},
          displaySettings: {}
        });
      if (path === "/sitemap.xml")
        return new Response("<urlset><url><loc>" + ORIGIN + "/</loc></url></urlset>", {
          headers: { "Content-Type": "application/xml", "X-RCAT-Sitemap-Mode": "live" }
        });
      if (path === "/login" || path === "/admin/content")
        return new Response('<div id="root"></div>', {
          headers: {
            "Content-Type": "text/html",
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex, nofollow",
            "X-RCAT-CSR-Mode": "candidate-private"
          }
        });
      if (path === "/home") return new Response(null, { status: 308, headers: { Location: "/" } });
      throw new Error("Unexpected fixture path");
    }
  };
  const gateway = {
    async fetch(url, init) {
      calls.push({ path: new URL(url).pathname, method: init.method });
      assert.equal(init.headers.has("X-RCAT-Parity-Ingress"), false);
      return new Response('<html data-rcat-ssr="true"></html>', { headers: { "Content-Type": "text/html" } });
    }
  };
  return { candidate, gateway, calls };
}

test("read-only harness checks SSR, nonce, assets, API contract, sitemap, private shell and primary gateway without real credentials", async () => {
  const { candidate, gateway, calls } = fixture();
  const evidence = [];
  await runPrivateFieldChecks({ candidate, gateway, secret: SECRET, emit: (x) => evidence.push(x) });
  assert.equal(calls.length, 15);
  assert.ok(calls.every((c) => ["GET", "HEAD"].includes(c.method)));
  assert.ok(evidence.at(-1).startsWith("PRIVATE_FIELD_READ_ONLY=PASS 15 "));
  assert.ok(evidence.every((line) => !line.includes(SECRET)));
});

test("HTML asset witnesses accept case-insensitive SCRIPT and LINK tags without widening the path allowlist", async () => {
  const { candidate, gateway, calls } = fixture({ uppercaseTags: true });
  const evidence = [];
  await runPrivateFieldChecks({ candidate, gateway, secret: SECRET, emit: (x) => evidence.push(x) });
  assert.equal(calls.length, 15);
  assert.ok(evidence.at(-1).startsWith("PRIVATE_FIELD_READ_ONLY=PASS 15 "));
  assert.deepEqual(
    calls.filter((c) => c.path.startsWith("/assets/")).map((c) => c.path),
    ["/assets/index-abc.js", "/assets/index-abc.css", "/assets/not-a-real-build-asset.js"]
  );
});

test("first mismatch stops dispatch and emits no body/secret", async () => {
  let count = 0;
  const evidence = [];
  const candidate = {
    async fetch() {
      count++;
      return new Response(SECRET, { status: 503 });
    }
  };
  await assert.rejects(
    runPrivateFieldChecks({ candidate, gateway: candidate, secret: SECRET, emit: (x) => evidence.push(x) }),
    /Field case failed: ingress-denied/
  );
  assert.equal(count, 1);
  assert.deepEqual(evidence, ["PRIVATE_FIELD_CASE=FAIL ingress-denied HTTP 503 expected 404"]);
});

test("remote-session diagnostic selects fixed categories, HTTP status and numeric code only", () => {
  const inner = Object.assign(new Error("provider response " + SECRET), { name: "APIError", code: 10000, status: 403 });
  const outer = new Error("Failed to obtain a preview token " + SECRET, { cause: inner });
  assert.equal(
    classifyRemoteSessionFailure(outer),
    "PRIVATE_FIELD_REMOTE_DIAGNOSTIC preview-upload,provider-api HTTP=403 CODE=10000"
  );
  assert.equal(
    classifyRemoteSessionFailure(new Error("Cannot convert v4 Miniflare option " + SECRET)),
    "PRIVATE_FIELD_REMOTE_DIAGNOSTIC miniflare-converter"
  );
  assert.equal(
    classifyRemoteSessionFailure(new Error("remote session could not be authenticated " + SECRET)),
    "PRIVATE_FIELD_REMOTE_DIAGNOSTIC provider-auth"
  );
  assert.equal(classifyRemoteSessionFailure(new Error(SECRET)), "PRIVATE_FIELD_REMOTE_DIAGNOSTIC unknown");
  const cycle = { message: SECRET, name: SECRET, code: SECRET, status: SECRET };
  cycle.cause = cycle;
  assert.equal(classifyRemoteSessionFailure(cycle), "PRIVATE_FIELD_REMOTE_DIAGNOSTIC unknown");
});
