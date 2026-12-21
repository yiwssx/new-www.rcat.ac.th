// @vitest-environment node

import { describe, expect, it } from "vitest";
import { lstatSync } from "node:fs";
import {
  FUNCTIONAL_OWNER_CANDIDATES,
  formatFunctionalOwnershipReport,
  formatDependencyOwnershipReport,
  observeDependencyOwnership,
  observeFunctionalOwnership
} from "./observe-functional-ownership.mjs";
import { selectFunctionalTestCommand } from "./run-affected-functional.mjs";

const base = {
  mode: "affected",
  gateReady: true,
  verifiedIntegration: true,
  changedPaths: ["src/public/components/PublicHomeCarousel.tsx"],
  areas: ["public"],
  requiredLanes: ["static-quality", "unit", "build", "governance", "functional"]
};
const exists = () => true;

describe("source-to-E2E shadow-mode ownership canary", () => {
  it("records reviewable candidate specs but retains the full browser suite", () => {
    const observed = observeFunctionalOwnership(base, "pull_request", exists);
    expect(observed.mode).toBe("candidate-only");
    expect(observed.candidateSpecs).toEqual(["tests/functional/carousel.spec.ts", "tests/functional/smoke.spec.ts"]);
    expect(selectFunctionalTestCommand(base, "pull_request", exists).mode).toBe("full");
    expect(formatFunctionalOwnershipReport(observed)).toContain("full Functional E2E is unchanged");
  });

  it("deduplicates multiple related source owners and tolerates docs-only companions", () => {
    const plan = {
      ...base,
      changedPaths: [
        "docs/architecture/ci-guide.md",
        "src/public/components/PublicCookieConsent.tsx",
        "src/public/cookies/usePublicCookieConsent.ts"
      ]
    };
    const observed = observeFunctionalOwnership(plan, "pull_request", exists);
    expect(observed.sourceFiles).toBe(2);
    expect(observed.candidateSpecs).toEqual([
      "tests/functional/publicCookieConsent.spec.ts",
      "tests/functional/publicTelemetry.spec.ts"
    ]);
  });

  it("anchors every declared candidate in the trusted functional suite", () => {
    for (const [source, specs] of Object.entries(FUNCTIONAL_OWNER_CANDIDATES)) {
      expect(source).toMatch(/^src\//);
      expect(specs.length).toBeGreaterThan(0);
      for (const spec of specs) expect(spec).toMatch(/^tests\/functional\/[\w.-]+\.spec\.ts$/);
    }
  });

  it.each([
    { ...base, changedPaths: ["src/public/components/PublicHomeCarousel.tsx", "src/types.ts"] },
    { ...base, changedPaths: ["src/public/components/PublicHomeCarousel.tsx", "server/cmsAuth/handlers.mjs"] },
    { ...base, changedPaths: ["src/shared/telemetry/publicTelemetryRoutes.ts"] },
    { ...base, changedPaths: ["src/public/components/PublicHomeCarousel.tsx", "tests/functional/smoke.spec.ts"] },
    { ...base, changedPaths: ["src/public/components/../components/PublicHomeCarousel.tsx"] },
    { ...base, changedPaths: ["src/public/components/PublicHomeCarousel.tsx", ".github/workflows/ci.yml"] },
    { ...base, changedPaths: ["docs/guide.md"] },
    { ...base, changedPaths: [] },
    { ...base, verifiedIntegration: false },
    { ...base, gateReady: false },
    { ...base, mode: "full" },
    { ...base, requiredLanes: ["unit"] }
  ])("emits no candidate when owner coverage or integration identity is uncertain: %j", (plan) => {
    expect(observeFunctionalOwnership(plan, "pull_request", exists).mode).toBe("full-e2e-only");
    expect(selectFunctionalTestCommand(plan, "pull_request", exists).mode).toBe("full");
  });

  it.each(["push", "workflow_dispatch", "merge_group"])(
    "does not claim selective source ownership on %s",
    (eventName) => {
      expect(observeFunctionalOwnership(base, eventName, exists).candidateSpecs).toEqual([]);
    }
  );

  it("fails closed when source or candidate spec is absent or symlinked", () => {
    expect(observeFunctionalOwnership(base, "pull_request", () => false).mode).toBe("full-e2e-only");
    expect(
      observeFunctionalOwnership(base, "pull_request", (path) => path !== "tests/functional/carousel.spec.ts").mode
    ).toBe("full-e2e-only");
  });

  it("rejects untrusted paths and malformed plans", () => {
    for (const path of ["/src/public/components/PublicHomeCarousel.tsx", "src/public/../../evil", "src/\0bad"]) {
      expect(
        observeFunctionalOwnership({ ...base, changedPaths: [path] }, "pull_request", exists).candidateSpecs
      ).toEqual([]);
    }
    expect(observeFunctionalOwnership(null, "pull_request", exists).mode).toBe("full-e2e-only");
  });
});

describe("V2 dependency ownership shadow", () => {
  const page = "src/public/pages/PublicContentDetailPage.tsx";
  const unit = "src/test/publicContentDetailPage.test.tsx";
  const spec = "tests/functional/publicMediaPerformance.spec.ts";
  const browserOwners = [
    "tests/functional/cms-auth.spec.ts",
    "tests/functional/designSystemUiUx.spec.ts",
    spec,
    "tests/functional/publicShellClsStability.spec.ts",
    "tests/functional/publicTelemetry.spec.ts"
  ];
  const api = "cloudflare/public-api/src/routes/publicContent.ts";
  const integration = "src/test/integration/router-auth.integration.test.tsx";
  const files = new Map([
    [page, "export const page = true;"],
    [unit, 'import "../public/pages/PublicContentDetailPage";'],
    ...browserOwners.map((owner) => [owner, "export {};"]),
    [api, "export {};"],
    [integration, 'import "../../public/pages/PublicContentDetailPage";'],
    ["src/test/opaque.test.ts", "vi.mock(getModulePath());"]
  ]);
  const plan = { ...base, changedPaths: [page, unit, spec] };

  it("unions direct regressions, reverse import candidates and explicit browser owners without narrowing execution", () => {
    const result = observeDependencyOwnership(plan, "pull_request", exists, () => files);
    expect(result.mode).toBe("candidate-only");
    expect(result.safeToSelect).toBe(false);
    expect(result.graph.candidateUnitTests).toEqual([unit]);
    expect(result.graph.candidateIntegrationTests).toEqual([integration]);
    expect(result.graph.candidateSpecs).toEqual(browserOwners);
    expect(result.graph.opaqueGlobalCount).toBe(1);
    expect(selectFunctionalTestCommand(plan, "pull_request", exists).mode).toBe("full");
    expect(formatDependencyOwnershipReport(result)).toContain("safeToSelect=false");
  });

  it("refuses incomplete content-route ownership when a cross-domain witness is absent", () => {
    const missingAuth = new Map(files);
    missingAuth.delete(browserOwners[0]);
    expect(observeDependencyOwnership(plan, "pull_request", exists, () => missingAuth).mode).toBe("unavailable");
    expect(selectFunctionalTestCommand(plan, "pull_request", exists).mode).toBe("full");
  });

  it("recognizes reviewed API-to-browser contract as a diagnostic hint only", () => {
    const result = observeDependencyOwnership({ ...plan, changedPaths: [api] }, "pull_request", exists, () => files);
    expect(result.graph.candidateSpecs).toEqual([spec]);
    expect(result.safeToSelect).toBe(false);
  });

  it.each([
    { ...plan, mode: "full" },
    { ...plan, changedPaths: [page, "src/test/setup.ts"] },
    { ...plan, changedPaths: [page, page] },
    { ...plan, changedPaths: [page, "tests/production/smoke.spec.ts"] },
    { ...plan, changedPaths: [page, "src/test/../bad.test.ts"] },
    { ...plan, verifiedIntegration: false }
  ])("refuses uncertain ownership inputs: %j", (badPlan) => {
    expect(observeDependencyOwnership(badPlan, "pull_request", exists, () => files).mode).toBe("unavailable");
  });

  it("fails closed on absent candidates, graph failures and unverified events", () => {
    expect(
      observeDependencyOwnership(
        plan,
        "pull_request",
        (path) => path !== integration,
        () => files
      ).mode
    ).toBe("unavailable");
    expect(
      observeDependencyOwnership(plan, "pull_request", exists, () => {
        throw new Error("unavailable");
      }).mode
    ).toBe("unavailable");
    expect(observeDependencyOwnership(plan, "push", exists, () => files).mode).toBe("unavailable");
  });
});

// Run against the checked-out repository, not just fabricated graph vertices.
// This is a historical #869 path replay, not a new real source PR or coverage proof.
it("replays the #869 mixed regression paths through the real checked-out module graph", () => {
  const paths = [
    "src/public/pages/PublicContentDetailPage.tsx",
    "src/test/publicContentDetailPage.test.tsx",
    "tests/functional/publicMediaPerformance.spec.ts"
  ];
  const plan = { ...base, changedPaths: paths };
  const result = observeDependencyOwnership(plan, "pull_request", (path) => {
    try {
      return lstatSync(path).isFile();
    } catch {
      return false;
    }
  });
  expect(result.mode).toBe("candidate-only");
  expect(result.graph.candidateUnitTests).toContain(paths[1]);
  // Verified explicit cross-domain route witnesses; keep them as shadow
  // candidates and deliberately retain full E2E for the source change.
  for (const owner of [
    "tests/functional/cms-auth.spec.ts",
    "tests/functional/designSystemUiUx.spec.ts",
    "tests/functional/publicMediaPerformance.spec.ts",
    "tests/functional/publicShellClsStability.spec.ts",
    "tests/functional/publicTelemetry.spec.ts"
  ]) {
    expect(result.graph.candidateSpecs).toContain(owner);
  }
  expect(result.graph.inventory.integration).toBeGreaterThanOrEqual(3);
  expect(result.safeToSelect).toBe(false);
  expect(selectFunctionalTestCommand(plan, "pull_request", exists).mode).toBe("full");
}, 15000);
