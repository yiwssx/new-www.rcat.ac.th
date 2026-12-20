// @vitest-environment node

import { describe, expect, it } from "vitest";
import {
  selectReviewedSourceUnitCommand,
  selectUnitShadowCanary,
  selectUnitTestCommand
} from "./run-affected-unit.mjs";

const verifiedPlan = {
  mode: "affected",
  gateReady: true,
  verifiedIntegration: true,
  areas: ["unit"],
  requiredLanes: ["static-quality", "unit"],
  changedPaths: ["src/test/ciVercelCompatibility.test.ts"]
};

const exists = () => true;

describe("P3 CI unit test scope selection", () => {
  it("runs only a directly modified unit test on a verified pull request", () => {
    const result = selectUnitTestCommand(verifiedPlan, "pull_request", exists);
    expect(result.mode).toBe("selected-tests");
    expect(result.args).toEqual(["scripts/run-vitest.mjs", "run", "src/test/ciVercelCompatibility.test.ts"]);
  });

  it("permits documentation to accompany existing test-file changes", () => {
    const plan = {
      ...verifiedPlan,
      areas: ["documentation", "unit"],
      changedPaths: ["docs/ci-guide.md", "src/test/ciVercelCompatibility.test.ts"]
    };
    expect(selectUnitTestCommand(plan, "pull_request", exists).mode).toBe("selected-tests");
  });

  it.each(["push", "workflow_dispatch", "merge_group"])("keeps full tests for event %s", (event) => {
    expect(selectUnitTestCommand(verifiedPlan, event, exists).mode).toBe("full");
  });

  it.each([
    { ...verifiedPlan, gateReady: false },
    { ...verifiedPlan, verifiedIntegration: false },
    { ...verifiedPlan, mode: "full" },
    { ...verifiedPlan, areas: ["unit", "public"] },
    { ...verifiedPlan, requiredLanes: ["static-quality"] },
    { ...verifiedPlan, changedPaths: [] },
    { ...verifiedPlan, changedPaths: ["src/test/setup.ts"] },
    { ...verifiedPlan, changedPaths: ["src/test/integration/content.test.ts"] },
    { ...verifiedPlan, changedPaths: ["src/public/pages/PublicNewsPage.tsx"] },
    { ...verifiedPlan, changedPaths: ["scripts/ci/impact-plan.test.mjs"] },
    { ...verifiedPlan, changedPaths: ["src/test/ciVercelCompatibility.test.ts", "src/theme.ts"] },
    { ...verifiedPlan, changedPaths: ["src/test/../server/cmsAuth/handlers.test.mjs"] }
  ])("defaults to full unit tests for broader or unverified changes: %j", (plan) => {
    expect(selectUnitTestCommand(plan, "pull_request", exists).mode).toBe("full");
  });

  it("runs the full suite if a renamed/deleted test path is absent", () => {
    expect(selectUnitTestCommand(verifiedPlan, "pull_request", () => false).mode).toBe("full");
  });

  it("avoids huge or ambiguous test-only scopes", () => {
    const manyFiles = Array.from({ length: 31 }, (_, i) => `src/test/item${i}.test.ts`);
    const plan = { ...verifiedPlan, changedPaths: manyFiles };
    expect(selectUnitTestCommand(plan, "pull_request", exists).mode).toBe("full");
  });

  it("selects statically related calendar unit tests only under an audited source plan", () => {
    const plan = {
      ...verifiedPlan,
      areas: ["admin"],
      requiredLanes: ["static-quality", "unit", "integration", "build", "governance", "functional"],
      changedPaths: ["src/utils/calendar.ts"]
    };
    const selected = selectUnitTestCommand(plan, "pull_request", exists);
    expect(selected.mode).toBe("related-source");
    expect(selected.args).toEqual([
      "scripts/run-vitest.mjs",
      "related",
      "--run",
      "--exclude",
      "src/test/integration/**",
      "--exclude",
      "cloudflare/public-api/test/cmsMfaD1Integration.test.ts",
      "--exclude",
      "cloudflare/public-api/test/cmsUserLifecycleD1Integration.test.ts",
      "src/utils/calendar.ts"
    ]);
  });

  it("fails closed on mixed source changes, missing anchor tests and unverified PR integration", () => {
    const plan = {
      ...verifiedPlan,
      areas: ["admin"],
      requiredLanes: ["static-quality", "unit", "integration", "build", "governance", "functional"],
      changedPaths: ["src/utils/calendar.ts"]
    };
    const mode = (overrides, eventName = "pull_request", fileExists = exists) =>
      selectUnitTestCommand({ ...plan, ...overrides }, eventName, fileExists).mode;

    expect(mode({}, "push")).toBe("full");
    expect(mode({ verifiedIntegration: false })).toBe("full");
    expect(mode({ changedPaths: [...plan.changedPaths, "src/theme.ts"] })).toBe("full");
    expect(mode({ areas: ["admin", "public"] })).toBe("full");
    expect(mode({}, "pull_request", (path) => path !== "src/utils/calendar.test.ts")).toBe("full");
  });

  it("rejects malformed plans by using the full command", () => {
    expect(selectUnitTestCommand(null, "pull_request", exists).args).toEqual(["test:unit"]);
  });
});

const source = "src/public/pages/PublicContentDetailPage.tsx";
const anchor = "src/test/publicContentDetailPage.test.tsx";
const spec = "tests/functional/publicMediaPerformance.spec.ts";
const reviewed = {
  mode: "affected",
  gateReady: true,
  verifiedIntegration: true,
  baseSha: "a".repeat(40),
  checkoutSha: "b".repeat(40),
  areas: ["public", "unit", "functional"],
  requiredLanes: ["static-quality", "unit", "build", "governance", "functional"],
  changedPaths: [source, anchor, spec]
};
const fsTest = "src/test/fsReader.test.ts";
const fsHelper = "src/test/helper.ts";
const unknown = "src/test/outsideGraph.test.ts";
const independent = "src/test/unrelated.test.ts";
const backend = "cloudflare/public-api/test/example.test.ts";
const security = "src/test/authContract.test.ts";
const modules = new Map([
  [source, "export const v = 1;"],
  [anchor, 'import "../public/pages/PublicContentDetailPage";'],
  [spec, "export {};"],
  [fsHelper, 'import { readFileSync } from "node:fs";'],
  [fsTest, 'import "./helper";'],
  [independent, "export {};"],
  [backend, "export {};"],
  [security, "export {};"]
]);
const inventory = [anchor, fsTest, unknown, independent, backend, security];
const inputs = { load: () => modules, discover: () => inventory, stable: () => true };

it("admits only the reviewed source with actual runner inventory, opaque closure and mandatory tests", () => {
  const result = selectReviewedSourceUnitCommand(reviewed, "pull_request", exists, inputs);
  expect(result.mode).toBe("reviewed-source");
  expect(result.selected).toBe(5);
  expect(result.inventory).toBe(6);
  for (const keep of [anchor, fsTest, unknown, backend, security]) expect(result.args).toContain(keep);
  expect(result.args).not.toContain(independent);
});

it.each([
  { verifiedIntegration: false },
  { gateReady: false },
  { baseSha: "invalid" },
  { changedPaths: [source, "src/theme.ts"] },
  { changedPaths: [source, source] },
  { requiredLanes: ["unit"] },
  { areas: ["public", "auth"] }
])("fails closed for unverified scope: %j", (override) => {
  expect(selectReviewedSourceUnitCommand({ ...reviewed, ...override }, "pull_request", exists, inputs).mode).toBe(
    "full"
  );
});

it("keeps main and missing source/graph/inventory evidence full", () => {
  expect(selectReviewedSourceUnitCommand(reviewed, "push", exists, inputs).mode).toBe("full");
  expect(
    selectReviewedSourceUnitCommand(reviewed, "pull_request", exists, { ...inputs, stable: () => false }).mode
  ).toBe("full");
  expect(
    selectReviewedSourceUnitCommand(reviewed, "pull_request", exists, { ...inputs, discover: () => [fsTest] }).mode
  ).toBe("full");
  expect(
    selectReviewedSourceUnitCommand(reviewed, "pull_request", exists, {
      ...inputs,
      discover: () => [...inventory, anchor]
    }).mode
  ).toBe("full");
  expect(
    selectReviewedSourceUnitCommand(reviewed, "pull_request", exists, {
      ...inputs,
      discover: () => [...inventory, "../outside.test.ts"]
    }).mode
  ).toBe("full");
  expect(
    selectReviewedSourceUnitCommand(reviewed, "pull_request", exists, {
      ...inputs,
      load: () => {
        throw Error("broken");
      }
    }).mode
  ).toBe("full");
  expect(
    selectReviewedSourceUnitCommand(reviewed, "pull_request", exists, {
      ...inputs,
      discover: () => inventory.filter((p) => p !== independent)
    }).mode
  ).toBe("full");
});

it("runs the reviewed admission comparison only on the explicit controller PR", () => {
  const plan = { ...reviewed, mode: "full", changedPaths: ["scripts/ci/run-affected-unit.mjs"] };
  const select = () => ({ mode: "reviewed-source", args: [anchor] });
  expect(
    selectUnitShadowCanary(plan, "pull_request", "ci/dependency-aware-v2-unit-admission", exists, select)?.mode
  ).toBe("reviewed-source");
  expect(selectUnitShadowCanary(plan, "push", "ci/dependency-aware-v2-unit-admission", exists, select)).toBeNull();
  expect(selectUnitShadowCanary(plan, "pull_request", "other", exists, select)).toBeNull();
  expect(selectUnitTestCommand(plan, "pull_request", exists).mode).toBe("full");
});
