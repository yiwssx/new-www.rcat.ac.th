// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest";
import middleware, { config } from "../../middleware";
import { P6B_EDGE_WAF_MARKER } from "../../server/security/edgeWafPolicy";

const canonical = "https://www.rcat.ac.th";
const gatewayAlias = "https://new-wwwrcatacth-rcat-it-dev-team.vercel.app";
const deploymentAlias = "https://new-wwwrcatac-216tvtmj3-rcat-it-dev-team.vercel.app";
const bridgeHeaders = { "X-RCAT-Origin-Bridge": "rcat-origin-v1" };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Vercel middleware fast path", () => {
  it("keeps the global Node matcher until a host-aware routing equivalent is proven", () => {
    expect(config).toEqual({ matcher: "/:path*", runtime: "nodejs" });
  });

  it("continues canonical static, public and admin page requests without WAF marker injection", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    for (const origin of [canonical, "https://rcat.ac.th"]) {
      for (const path of ["/", "/news", "/assets/index-a1.js", "/fonts/font.woff2", "/admin/content"]) {
        const response = middleware(new Request(origin + path));
        expect(response.headers.get("x-middleware-next")).toBe("1");
        expect(response.headers.get("Location")).toBeNull();
        expect(response.headers.get("X-RCAT-Edge-WAF")).toBeNull();
      }
    }
  });

  it("preserves the uncached redirect on all unmarked production deployment hosts and paths", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    for (const origin of [gatewayAlias, deploymentAlias]) {
      for (const path of ["/", "/assets/index-a1.js?v=2", "/api/internal/cms-auth/login", "/news?page=2"]) {
        const response = middleware(new Request(origin + path));
        expect(response.status).toBe(308);
        expect(response.headers.get("Location")).toBe(canonical + path);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");
        expect(response.headers.get("Vary")).toBe("X-RCAT-Origin-Bridge");
        expect(response.headers.get("x-middleware-next")).toBeNull();
      }
    }
  });

  it("only exempts the exact HTTPS gateway alias with the bridge marker", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(
      middleware(new Request(gatewayAlias + "/news", { headers: bridgeHeaders })).headers.get("x-middleware-next")
    ).toBe("1");
    for (const origin of [deploymentAlias, gatewayAlias.replace("https:", "http:")]) {
      expect(middleware(new Request(origin + "/news", { headers: bridgeHeaders })).status).toBe(308);
    }
    expect(
      middleware(new Request(gatewayAlias + "/news", { headers: { "X-RCAT-Origin-Bridge": "wrong" } })).status
    ).toBe(308);
  });

  it("preserves preview and development access without dropping API enforcement", () => {
    for (const environment of ["preview", "development", ""]) {
      vi.stubEnv("VERCEL_ENV", environment);
      expect(middleware(new Request(deploymentAlias + "/news")).headers.get("x-middleware-next")).toBe("1");
      const response = middleware(new Request(deploymentAlias + "/api/internal/cms-auth/login"));
      expect(response.status).toBe(403);
      expect(response.headers.get("X-RCAT-Edge-WAF")).toBe(P6B_EDGE_WAF_MARKER);
    }
  });

  it("preserves all API WAF outcomes for canonical and marked gateway traffic", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    for (const [origin, headers] of [
      [canonical, {}],
      [gatewayAlias, bridgeHeaders]
    ] as const) {
      for (const path of ["/api", "/api/ssr", "/api/cms-auth/session"]) {
        const response = middleware(new Request(origin + path, { headers }));
        expect(response.headers.get("x-middleware-next")).toBe("1");
        expect(response.headers.get("X-RCAT-Edge-WAF")).toBe(P6B_EDGE_WAF_MARKER);
      }
      const denied = [
        ["/api/internal/cms-auth/login", {}, 403],
        ["/api/cms-auth/login", { method: "POST", headers: { "Sec-Fetch-Site": "cross-site" } }, 403],
        ["/api/cms-auth/login", { method: "POST", headers: { "Content-Length": String(16 * 1024 + 1) } }, 413],
        ["/api/admin-proxy", { method: "POST", headers: { "Content-Length": String(1024 * 1024 + 1) } }, 413]
      ] as const;
      for (const [path, init, status] of denied) {
        const response = middleware(
          new Request(origin + path, { ...init, headers: { ...headers, ...("headers" in init ? init.headers : {}) } })
        );
        expect(response.status).toBe(status);
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(response.headers.get("X-RCAT-Edge-WAF")).toBe(P6B_EDGE_WAF_MARKER);
        expect(response.headers.get("x-middleware-next")).toBeNull();
        expect(await response.json()).toEqual({ error: "request denied by edge security policy" });
      }
    }
  });
});
