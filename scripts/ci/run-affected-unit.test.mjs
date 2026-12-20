// @vitest-environment node

import { describe, expect, it } from "vitest";
import { selectUnitShadowCanary, selectUnitTestCommand } from "./run-affected-unit.mjs";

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

it("executes the bounded historical candidate only on the explicit P1 controller PR", () => {
  const plan = { mode: "full", changedPaths: ["scripts/ci/run-affected-unit.mjs"], requiredLanes: ["unit"] };
  const anchor = "src/test/publicContentDetailPage.test.tsx";
  const observe = () => ({ mode: "candidate-only", graph: { candidateUnitTests: [anchor, "src/test/other.test.ts"] } });
  expect(selectUnitShadowCanary(plan, "pull_request", "ci/dependency-aware-v2-p1", exists, observe)).toEqual([
    "src/test/other.test.ts",
    anchor
  ]);
  expect(selectUnitShadowCanary(plan, "push", "ci/dependency-aware-v2-p1", exists, observe)).toEqual([]);
  expect(selectUnitShadowCanary(plan, "pull_request", "other", exists, observe)).toEqual([]);
  expect(selectUnitShadowCanary(plan, "pull_request", "ci/dependency-aware-v2-p1", () => false, observe)).toEqual([]);
  expect(selectUnitTestCommand(plan, "pull_request", exists).mode).toBe("full");
  const bad = () => ({ mode: "candidate-only", graph: { candidateUnitTests: [anchor, "../outside.test.ts"] } });
  expect(selectUnitShadowCanary(plan, "pull_request", "ci/dependency-aware-v2-p1", exists, bad)).toEqual([]);
});
