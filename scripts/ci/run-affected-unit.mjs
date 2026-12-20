import { spawnSync } from "node:child_process";
import { lstatSync } from "node:fs";
import { resolve } from "node:path";
import { observeDependencyOwnership } from "./observe-functional-ownership.mjs";

const UNIT_TEST_PATH = /^src\/test\/(?!integration\/)[A-Za-z0-9_./-]+\.(?:test|spec)\.(?:ts|tsx|js|jsx|mjs)$/;
const DOC_PATH = /^(?:docs\/[A-Za-z0-9_./-]+|README\.md|CHANGELOG\.md|CONTRIBUTING\.md)$/;
const BASE_ARGS = ["scripts/run-vitest.mjs", "run"];
const MAX_SCOPED_FILES = 30;
const CALENDAR_SOURCE = "src/utils/calendar.ts";
const CALENDAR_TEST = "src/utils/calendar.test.ts";
const INTEGRATION_EXCLUDES = [
  "--exclude",
  "src/test/integration/**",
  "--exclude",
  "cloudflare/public-api/test/cmsMfaD1Integration.test.ts",
  "--exclude",
  "cloudflare/public-api/test/cmsUserLifecycleD1Integration.test.ts"
];

function realUnitTest(path, fileIsRegular) {
  if (!UNIT_TEST_PATH.test(path) || path.split("/").some((part) => part === ".." || part === ".")) {
    return false;
  }
  return fileIsRegular(path);
}

/**
 * Only direct edits to existing unit-test files are eligible for narrow execution.
 * Source-code, fixture, rename, deletion, and invalid-plan changes always run
 * the original complete unit suite (including its exclusions).
 */
export function selectUnitTestCommand(plan, eventName, fileIsRegular) {
  const full = { mode: "full", args: ["test:unit"], reason: "conservative-default" };
  // First source-code opt-in: keep all cross-domain CI lanes, but select
  // statically related Vitest unit tests for this explicitly reviewed utility.
  // Vitest related cannot track arbitrary dynamic import paths, so unknown,
  // shared, deleted, renamed or multi-source changes keep the full suite.
  if (
    eventName === "pull_request" &&
    plan?.mode === "affected" &&
    plan.gateReady === true &&
    plan.verifiedIntegration === true &&
    Array.isArray(plan.changedPaths) &&
    plan.changedPaths.includes(CALENDAR_SOURCE) &&
    plan.changedPaths.length <= 10 &&
    plan.changedPaths.every(
      (path) =>
        path === CALENDAR_SOURCE ||
        (typeof path === "string" &&
          DOC_PATH.test(path) &&
          !path.split("/").some((part) => part === "." || part === ".."))
    ) &&
    Array.isArray(plan.areas) &&
    plan.areas.includes("admin") &&
    plan.areas.every((area) => area === "admin" || area === "documentation") &&
    Array.isArray(plan.requiredLanes) &&
    ["static-quality", "unit", "integration", "build", "governance", "functional"].every((lane) =>
      plan.requiredLanes.includes(lane)
    ) &&
    fileIsRegular(CALENDAR_SOURCE) &&
    fileIsRegular(CALENDAR_TEST)
  ) {
    return {
      mode: "related-source",
      args: [...BASE_ARGS.slice(0, 1), "related", "--run", ...INTEGRATION_EXCLUDES, CALENDAR_SOURCE],
      reason: "verified-calendar-module-with-direct-test-anchor"
    };
  }

  if (
    eventName !== "pull_request" ||
    !plan ||
    plan.mode !== "affected" ||
    plan.gateReady !== true ||
    plan.verifiedIntegration !== true ||
    !Array.isArray(plan.changedPaths) ||
    plan.changedPaths.length === 0 ||
    plan.changedPaths.length > MAX_SCOPED_FILES ||
    !Array.isArray(plan.areas) ||
    !plan.areas.includes("unit") ||
    plan.areas.some((area) => !["unit", "documentation"].includes(area)) ||
    !Array.isArray(plan.requiredLanes) ||
    !plan.requiredLanes.includes("unit")
  ) {
    return full;
  }

  const files = [];
  for (const path of plan.changedPaths) {
    if (typeof path !== "string" || path.startsWith("/") || path.includes("\\") || path.includes("\0")) {
      return full;
    }

    if (DOC_PATH.test(path)) {
      continue;
    }
    if (!realUnitTest(path, fileIsRegular)) {
      return full;
    }
    files.push(path);
  }

  if (!files.length || new Set(files).size !== files.length) return full;
  return {
    mode: "selected-tests",
    args: [...BASE_ARGS, ...files.sort()],
    reason: "verified-pr-changed-existing-unit-tests"
  };
}

function isRegularFile(path) {
  try {
    const stat = lstatSync(resolve(path));
    return stat.isFile() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

// One bounded controller-PR replay of #869. This compares candidate execution
// and the unchanged full suite on the same checkout, not coverage equivalence.
// Ordinary source PRs/main never incur a duplicate run.
const P1_CANARY_BRANCH = "ci/dependency-aware-v2-p1";
const P1_HISTORY = [
  "src/public/pages/PublicContentDetailPage.tsx",
  "src/test/publicContentDetailPage.test.tsx",
  "tests/functional/publicMediaPerformance.spec.ts"
];

export function selectUnitShadowCanary(plan, eventName, headRef, fileIsRegular, observe = observeDependencyOwnership) {
  if (
    eventName !== "pull_request" ||
    headRef !== P1_CANARY_BRANCH ||
    plan?.mode !== "full" ||
    !Array.isArray(plan.changedPaths) ||
    !plan.changedPaths.includes("scripts/ci/run-affected-unit.mjs") ||
    !Array.isArray(plan.requiredLanes) ||
    !plan.requiredLanes.includes("unit")
  )
    return [];
  // The real full plan remains authoritative. Only the observer receives a
  // historical fixture plan and its output cannot satisfy any required lane.
  const observation = observe(
    {
      mode: "affected",
      gateReady: true,
      verifiedIntegration: true,
      changedPaths: P1_HISTORY,
      requiredLanes: ["unit", "integration", "functional"]
    },
    "pull_request",
    fileIsRegular
  );
  const candidates = observation.graph?.candidateUnitTests;
  if (
    observation.mode !== "candidate-only" ||
    !Array.isArray(candidates) ||
    !candidates.includes(P1_HISTORY[1]) ||
    candidates.length > MAX_SCOPED_FILES ||
    new Set(candidates).size !== candidates.length ||
    candidates.some(
      (path) =>
        typeof path !== "string" ||
        !/^(?:src|shared|server|api|cloudflare\/public-api\/test|scripts)\/[A-Za-z0-9_./-]+\.(?:test|spec)\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(
          path
        ) ||
        path.split("/").some((part) => !part || part === "." || part === "..") ||
        !fileIsRegular(path)
    )
  )
    return [];
  return [...candidates].sort();
}

function runCIUnitTests(env = process.env) {
  let plan;
  try {
    plan = JSON.parse(env.CI_PLAN ?? "null");
  } catch {
    plan = null;
  }

  try {
    const candidates = selectUnitShadowCanary(plan, env.GITHUB_EVENT_NAME, env.GITHUB_HEAD_REF, isRegularFile);
    if (candidates.length) {
      const started = Date.now();
      const canary = spawnSync("node", [...BASE_ARGS, ...INTEGRATION_EXCLUDES, ...candidates], {
        stdio: "inherit",
        env,
        shell: process.platform === "win32",
        timeout: 180000
      });
      console.log(
        "[CI Unit shadow #869] " +
          JSON.stringify({
            files: candidates.length,
            elapsedMs: Date.now() - started,
            exitCode: canary.status,
            failedToExecute: Boolean(canary.error),
            gating: false
          })
      );
      console.log("[CI Unit shadow #869] Full suite follows independently.");
    }
  } catch {
    console.warn("[CI Unit shadow #869] Diagnostic unavailable; original suite follows independently.");
  }
  const choice = selectUnitTestCommand(plan, env.GITHUB_EVENT_NAME, isRegularFile);
  console.log("[CI Unit Tests] " + choice.mode + ": " + choice.reason);

  const isSelected = choice.mode === "selected-tests" || choice.mode === "related-source";
  const command = isSelected ? "node" : "pnpm";
  const args = choice.args;
  const result = spawnSync(command, args, { stdio: "inherit", env, shell: process.platform === "win32" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

if (process.argv[1] && process.argv[1].replaceAll("\\", "/").endsWith("/run-affected-unit.mjs")) {
  runCIUnitTests();
}
