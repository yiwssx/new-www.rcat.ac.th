// @vitest-environment node

import { describe, expect, it } from "vitest";
import {
  auditSourceImportGraph,
  formatSourceGraphAudit,
  scanModuleImports,
  testLane
} from "./audit-functional-imports.mjs";

const owners = {
  "src/public/Carousel.tsx": ["tests/functional/carousel.spec.ts"],
  "src/public/Cookie.tsx": ["tests/functional/publicCookieConsent.spec.ts"]
};
const files = new Map([
  ["src/public/helper.ts", "export const value = 1;"],
  ["src/public/wrapper.ts", 'export { value } from "./helper";'],
  ["src/public/Carousel.tsx", 'import { value } from "./wrapper"; export const slider = value;'],
  ["src/public/Cookie.tsx", 'import type { Consent } from "./helper"; export const cookie = true;'],
  ["src/public/lazy.tsx", 'export const view = import("./Carousel");'],
  ["src/public/opaque.tsx", "const lazy = import(getModulePath()); void lazy;"]
]);

describe("source import graph shadow audit", () => {
  it("follows transitive consumers through static and literal dynamic imports", () => {
    const output = auditSourceImportGraph(files, ["src/public/helper.ts"], owners);
    expect(output.reached).toBe(5);
    expect(output.ownerAnchors).toEqual(["src/public/Carousel.tsx", "src/public/Cookie.tsx"]);
    expect(output.candidateSpecs).toEqual([
      "tests/functional/carousel.spec.ts",
      "tests/functional/publicCookieConsent.spec.ts"
    ]);
    expect(output.safeToSkipFullE2E).toBe(false);
    expect(formatSourceGraphAudit(output)).toContain("Full browser suite remains required");
  });

  it("marks unresolved relative dependencies and opaque dynamic expressions as uncertain", () => {
    const fixture = new Map([
      ["src/public/a.ts", 'export { x } from "./missing"; const unknown = import("./" + name);'],
      ["src/public/b.tsx", 'import "./a"; import.meta.glob("./widgets/*.tsx");']
    ]);
    const output = auditSourceImportGraph(fixture, ["src/public/a.ts"], owners);
    expect(output.opaqueCount).toBe(2);
    expect(output.opaqueReachable).toEqual(["src/public/a.ts", "src/public/b.tsx"]);
    expect(output.candidateSpecs).toEqual([]);
    expect(output.safeToSkipFullE2E).toBe(false);
  });

  it("does not treat an import keyword in comments or strings as an import edge", () => {
    expect(scanModuleImports("src/example.ts", '// import("./file");\nconst note = "import x";').requests).toEqual([]);
  });

  it("resolves index modules, TSX and re-exports while excluding outside-src imports", () => {
    const fixture = new Map([
      ["src/shared/index.ts", "export const name = 'RCAT';"],
      ["src/public/route.tsx", 'import { name } from "../shared"; export { name } from "../shared/index";'],
      ["src/public/unrelated.ts", 'import thing from "library";']
    ]);
    const output = auditSourceImportGraph(fixture, ["src/shared/index.ts"], owners);
    expect(output.reached).toBe(2);
    expect(output.opaqueCount).toBe(0);
  });

  it("rejects missing changed source and malformed/unbounded graphs", () => {
    expect(() => auditSourceImportGraph(files, ["src/public/not-found.ts"], owners)).toThrow("Missing changed file");
    expect(() => auditSourceImportGraph(new Map(), [], owners)).not.toThrow();
    expect(() => auditSourceImportGraph({}, [], owners)).toThrow();
    const huge = new Map(Array.from({ length: 2501 }, (_, index) => [`src/n${index}.ts`, "export {};"]));
    expect(() => auditSourceImportGraph(huge, [], owners)).toThrow("Invalid or unbounded");
  });

  it("retains exact-path, deterministic suggestions without claiming transitive test completeness", () => {
    const output = auditSourceImportGraph(files, ["src/public/Carousel.tsx"], owners);
    expect(output.candidateSpecs).toEqual(["tests/functional/carousel.spec.ts"]);
    expect(output.safeToSkipFullE2E).toBe(false);
  });
});

it("recognizes mock edges and reports repository alias uncertainty", () => {
  const fixture = new Map([
    ["src/public/source.ts", "export {};"],
    ["src/test/source.test.ts", 'vi.mock("../public/source"); import "@/alias";'],
    ["src/test/integration/router-auth.integration.test.tsx", 'import "../../public/source";'],
    ["cloudflare/public-api/test/cmsMfaD1Integration.test.ts", 'import "../../../src/public/source";']
  ]);
  const output = auditSourceImportGraph(fixture, ["src/public/source.ts"], {});
  expect(output.candidateUnitTests).toEqual(["src/test/source.test.ts"]);
  expect(output.candidateIntegrationTests).toEqual([
    "cloudflare/public-api/test/cmsMfaD1Integration.test.ts",
    "src/test/integration/router-auth.integration.test.tsx"
  ]);
  expect(output.opaqueGlobalCount).toBe(1);
  expect(output.safeToSkipFullE2E).toBe(false);
  expect(testLane("cloudflare/public-api/test/cmsUserLifecycleD1Integration.test.ts")).toBe("integration");
  expect(testLane("tests/production/smoke.spec.ts")).toBeNull();
});

it("connects raw source reads, shared modules and typed mock imports without claiming completeness", () => {
  const fixture = new Map([
    ["shared/model.ts", "export const value = 1;"],
    ["src/public/source.ts", 'export { value } from "../../shared/model";'],
    ["src/test/raw.test.ts", 'import source from "../public/source.ts?raw";'],
    ["src/test/typed.test.ts", 'vi.mock(import("../public/source"));'],
    ["src/test/fs.test.ts", 'import { readFileSync } from "node:fs"; readFileSync(path);'],
    ["src/test/unknown.test.ts", 'import x from "../public/source.ts?unknown";']
  ]);
  const output = auditSourceImportGraph(fixture, ["shared/model.ts"], {});
  expect(output.candidateUnitTests).toEqual(["src/test/raw.test.ts", "src/test/typed.test.ts"]);
  expect(output.uncertaintyCounts).toEqual({ "filesystem-consumer": 1, "unresolved-relative": 1 });
  expect(output.safeToSkipFullE2E).toBe(false);
});
