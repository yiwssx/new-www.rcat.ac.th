import { appendFileSync, lstatSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { auditSourceImportGraph, loadSourceModules, testLane } from "./audit-functional-imports.mjs";
import { isAllowlistedMainSource, isSafeMainDocument } from "./detect-impact.mjs";

// Explicit, reviewable *candidate* owners; this is not a transitive dependency graph.
// A hit is useful for comparing outcomes against full E2E, never for skipping tests.
export const FUNCTIONAL_OWNER_CANDIDATES = Object.freeze({
  // /content/:slug is reached by direct navigation and SPA transitions.
  // Keep cross-domain auth isolation, responsive UI, CLS and telemetry
  // contracts in the diagnostic owners, not just the media regression.
  "src/public/pages/PublicContentDetailPage.tsx": [
    "tests/functional/cms-auth.spec.ts",
    "tests/functional/designSystemUiUx.spec.ts",
    "tests/functional/publicMediaPerformance.spec.ts",
    "tests/functional/publicShellClsStability.spec.ts",
    "tests/functional/publicTelemetry.spec.ts"
  ],
  "src/public/components/PublicHomeCarousel.tsx": [
    "tests/functional/carousel.spec.ts",
    "tests/functional/smoke.spec.ts"
  ],
  "src/public/utils/homeCarouselInteraction.ts": ["tests/functional/carousel.spec.ts"],
  "src/public/components/PublicCookieConsent.tsx": [
    "tests/functional/publicCookieConsent.spec.ts",
    "tests/functional/publicTelemetry.spec.ts"
  ],
  "src/public/cookies/usePublicCookieConsent.ts": [
    "tests/functional/publicCookieConsent.spec.ts",
    "tests/functional/publicTelemetry.spec.ts"
  ],
  "src/shared/telemetry/PublicTelemetry.tsx": [
    "tests/functional/publicTelemetry.spec.ts",
    "tests/functional/publicCookieConsent.spec.ts"
  ],
  "src/public/components/OrganizationChartView.tsx": ["tests/functional/organizationAccessibility.spec.ts"],
  "src/admin/components/OrganizationAssignmentTransferDialog.tsx": [
    "tests/functional/organizationAssignmentTransfer.spec.ts"
  ]
});

const API_OWNER_CANDIDATES = Object.freeze({
  "cloudflare/public-api/src/routes/publicContent.ts": ["tests/functional/publicMediaPerformance.spec.ts"]
});

const DOC_PATH = /^(?:docs\/[A-Za-z0-9_./-]+|README\.md|CHANGELOG\.md|CONTRIBUTING\.md)$/;
const SOURCE_PATH = /^(?:src\/|server\/|cloudflare\/public-api\/)/;

function isSafePath(path) {
  return (
    typeof path === "string" &&
    path === path.trim() &&
    /^[A-Za-z0-9_./-]+$/.test(path) &&
    !path.startsWith("/") &&
    !path.split("/").some((part) => part === "." || part === ".." || part === "")
  );
}

/**
 * Shadow-mode diagnostic only: always execute the existing full E2E command for
 * source changes, even when every changed source path has a candidate owner.
 * Unknown, unsafe, mixed-source, auth, config, renamed and deleted changes
 * yield no narrower candidate. No selection output is a release-gate input.
 */
export function observeFunctionalOwnership(plan, eventName, isRegularFile) {
  const unavailable = (reason) => ({ mode: "full-e2e-only", reason, candidateSpecs: [], sourceFiles: 0 });
  if (
    eventName !== "pull_request" ||
    plan?.mode !== "affected" ||
    plan.gateReady !== true ||
    plan.verifiedIntegration !== true ||
    !Array.isArray(plan.changedPaths) ||
    plan.changedPaths.length === 0 ||
    plan.changedPaths.length > 20 ||
    !Array.isArray(plan.requiredLanes) ||
    !plan.requiredLanes.includes("functional")
  ) {
    return unavailable("unverified-or-broad-impact");
  }

  const sources = [];
  for (const path of plan.changedPaths) {
    if (!isSafePath(path)) return unavailable("unsafe-or-invalid-path");
    if (DOC_PATH.test(path)) continue;
    if (!SOURCE_PATH.test(path) || !Object.hasOwn(FUNCTIONAL_OWNER_CANDIDATES, path)) {
      return unavailable("unmapped-source-or-mixed-change");
    }
    if (!isRegularFile(path)) return unavailable("missing-or-nonregular-source");
    sources.push(path);
  }
  if (!sources.length || new Set(sources).size !== sources.length) return unavailable("no-distinct-source-paths");

  const specs = [...new Set(sources.flatMap((path) => FUNCTIONAL_OWNER_CANDIDATES[path]))].sort();
  if (specs.some((path) => !isRegularFile(path))) return unavailable("missing-or-nonregular-owner-spec");

  return {
    mode: "candidate-only",
    reason: "explicit-static-owner-candidates-not-proven-complete",
    candidateSpecs: specs,
    sourceFiles: sources.length
  };
}

export function formatFunctionalOwnershipReport(result) {
  const lines = [
    "### Functional E2E source ownership — shadow-mode canary",
    "",
    "- Execution: **full Functional E2E is unchanged and remains required**.",
    "- Candidate mapping: manual, exact-path hints; no dynamic/import/transitive completeness proof.",
    `- Observation: ${result.mode} (${result.reason})`,
    `- Reviewed source files: ${result.sourceFiles}`,
    `- Candidate browser specs: ${result.candidateSpecs.length}`
  ];
  if (result.candidateSpecs.length) {
    lines.push("", "Candidate specs (diagnostic only):", ...result.candidateSpecs.map((path) => `- \`${path}\``));
  }
  lines.push(
    "",
    "Do not use this result to skip a spec or to satisfy the required quality gate. " +
      "Source-to-E2E coverage, dynamic imports, and cross-area dependencies must be canary-verified first."
  );
  return lines.join("\n") + "\n";
}

/**
 * One bounded, read-only shadow graph for Unit / Integration / E2E.
 * ASVS 2.2.1: validate plan shape, path, ownership and scan bounds before use.
 * Candidate names are never consumed by runners or the required quality gate.
 * A missing edge, mock or route can hide a dependency, so even zero candidates
 * never means zero tests. Auth/MFA/user lifecycle integration remains mandatory.
 */
export function observeDependencyOwnership(
  plan,
  eventName,
  isRegularFile,
  load = () => loadSourceModules(process.cwd(), { includeTests: true })
) {
  const unavailable = (reason) => ({ mode: "unavailable", reason, safeToSelect: false });
  if (
    eventName !== "pull_request" ||
    plan?.mode !== "affected" ||
    plan.gateReady !== true ||
    plan.verifiedIntegration !== true ||
    !Array.isArray(plan.changedPaths) ||
    plan.changedPaths.length === 0 ||
    plan.changedPaths.length > 20 ||
    new Set(plan.changedPaths).size !== plan.changedPaths.length ||
    !Array.isArray(plan.requiredLanes) ||
    !plan.requiredLanes.some((lane) => ["unit", "integration", "functional"].includes(lane))
  ) {
    return unavailable("unverified-or-broad-impact");
  }
  const changed = [];
  for (const path of plan.changedPaths) {
    if (!isSafePath(path)) return unavailable("unsafe-path");
    if (isSafeMainDocument(path)) continue;
    if ((!isAllowlistedMainSource(path) && !testLane(path)) || !isRegularFile(path)) {
      return unavailable("unmapped-or-nonregular-change");
    }
    changed.push(path);
  }
  if (!changed.length) return unavailable("no-source-or-test-path");
  try {
    const files = load();
    const graph = auditSourceImportGraph(files, changed, { ...FUNCTIONAL_OWNER_CANDIDATES, ...API_OWNER_CANDIDATES });
    const allTests = [...graph.candidateUnitTests, ...graph.candidateIntegrationTests, ...graph.candidateSpecs];
    if (allTests.some((path) => !files.has(path) || !isRegularFile(path))) return unavailable("missing-candidate");
    return { mode: "candidate-only", reason: "static-and-explicit-edges-not-complete", safeToSelect: false, graph };
  } catch {
    return unavailable("dependency-graph-unavailable");
  }
}

export function formatDependencyOwnershipReport(observation) {
  const lines = [
    "### Dependency-aware CI V2 shadow evidence",
    "",
    "- Observation: " + observation.mode + " (" + observation.reason + ")",
    "- Execution: existing commands and required lanes unchanged; safeToSelect=false.",
    "- Integration: retain all existing required auth/router, MFA D1 and lifecycle D1 tests."
  ];
  if (observation.graph) {
    const graph = observation.graph;
    lines.push(
      "- Audited modules: " + graph.scanned,
      "- Opaque/unresolved modules (whole graph): " + graph.opaqueGlobalCount,
      "- Reachable modules: " + graph.reached,
      "- Uncertainty categories (module counts, overlap possible): " +
        Object.entries(graph.uncertaintyCounts ?? {})
          .map(([reason, count]) => reason + "=" + count)
          .join(", "),
      ...((graph.uncertaintyExamples ?? []).length
        ? [
            "- Example uncertain modules: " +
              graph.uncertaintyExamples
                .map(([path, reasons]) => path.replace(/[^A-Za-z0-9_./-]/g, "?") + " (" + reasons.join(", ") + ")")
                .join("; ")
          ]
        : []),
      "",
      "| Lane | Candidate files | Audited test-like inventory |",
      "| --- | ---: | ---: |"
    );
    for (const [lane, paths] of [
      ["unit", graph.candidateUnitTests],
      ["integration", graph.candidateIntegrationTests],
      ["functional", graph.candidateSpecs]
    ]) {
      lines.push("| " + lane + " | " + paths.length + " | " + graph.inventory[lane] + " |");
    }
    lines.push(
      "",
      "Candidate paths (not a runner command):",
      ...[...graph.candidateUnitTests, ...graph.candidateIntegrationTests, ...graph.candidateSpecs]
        .slice(0, 60)
        .map((path) => "- " + path.replace(/[^A-Za-z0-9_./-]/g, "?"))
    );
  }
  lines.push(
    "",
    "Inventory is static file discovery, not executed test counts. Runtime routing, mocks, aliases, CSS, dynamic loading and non-import dependencies can hide effects. Full-suite outcomes and independent canaries are required before enabling selection.",
    ""
  );
  return lines.join("\n");
}

function regularFile(path) {
  try {
    const stat = lstatSync(resolve(path));
    return stat.isFile() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  let plan;
  try {
    plan = JSON.parse(process.env.CI_PLAN ?? "null");
  } catch {
    plan = null;
  }
  const observation = observeDependencyOwnership(plan, process.env.GITHUB_EVENT_NAME, regularFile);
  const report = formatDependencyOwnershipReport(observation);
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
    } catch (error) {
      console.warn(
        "Could not append optional E2E observation:",
        error instanceof Error ? error.message : String(error)
      );
    }
  }
}
