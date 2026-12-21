import { execFileSync, spawnSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { auditSourceImportGraph, loadSourceModules, scanModuleImports } from "./audit-functional-imports.mjs";
import { isSafeMainDocument } from "./detect-impact.mjs";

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

// Reviewed #869 public content change only. Preserve every unknown/opaque
// consumer, non-frontend test, and changed regression; never narrow main, E2E,
// integration or critical coverage. This is a bounded policy, not a proof that
// arbitrary dynamic frontend behavior is statically discoverable.
const REVIEWED_SOURCE = "src/public/pages/PublicContentDetailPage.tsx";
const REVIEWED_UNIT = "src/test/publicContentDetailPage.test.tsx";
const REVIEWED_SPEC = "tests/functional/publicMediaPerformance.spec.ts";
const SHA = /^[a-f0-9]{40}$/i;
const SAFE_TEST = /^[A-Za-z0-9_./-]+\.(?:test|spec)\.(?:[cm]?[jt]sx?)$/;
const MAX_INVENTORY = 1000;
const SENSITIVE_TEST =
  /auth|token|session|mfa|csrf|rate.?limit|security|guard|governance|permission|role|access|secret|sanitiz|privacy|cookie|policy|credential|consent|integrity|lifecycle|inject|abuse|header|waf/i;
function mandatoryTest(path) {
  return (
    path === "src/features/public-read/request.test.ts" ||
    !path.startsWith("src/") ||
    path.startsWith("src/admin/") ||
    path.startsWith("src/features/cms-") ||
    path.startsWith("src/features/admin-") ||
    SENSITIVE_TEST.test(path)
  );
}

export function stableSourceImports(plan, cwd = process.cwd()) {
  if (!SHA.test(plan?.baseSha ?? "") || !SHA.test(plan?.checkoutSha ?? "")) return false;
  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 2 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"]
    });
  let before, after;
  try {
    const [head, firstParent] = git("rev-parse", "HEAD", "HEAD^1").trim().split(/\s+/);
    if (head !== plan.checkoutSha || firstParent !== plan.baseSha) return false;
    before = git("show", plan.baseSha + ":" + REVIEWED_SOURCE);
    after = readFileSync(resolve(cwd, REVIEWED_SOURCE), "utf8");
    if (after !== git("show", plan.checkoutSha + ":" + REVIEWED_SOURCE)) return false;
  } catch {
    return false;
  }
  const signature = (source) => scanModuleImports(REVIEWED_SOURCE, source);
  const a = signature(before),
    b = signature(after);
  return (
    a.opaqueImports === 0 &&
    b.opaqueImports === 0 &&
    a.reasons.length === 0 &&
    b.reasons.length === 0 &&
    JSON.stringify(a) === JSON.stringify(b)
  );
}

function discoverUnitFiles() {
  const result = spawnSync("node", [BASE_ARGS[0], "list", "--filesOnly", "--json", ...INTEGRATION_EXCLUDES], {
    encoding: "utf8",
    timeout: 30000,
    maxBuffer: 2 * 1024 * 1024
  });
  if (result.error || result.status !== 0) throw new Error("Vitest inventory unavailable");
  const files = JSON.parse(result.stdout);
  if (!Array.isArray(files)) throw new Error("Invalid Vitest inventory");
  return files.map(({ file }) => {
    if (typeof file !== "string" || !isAbsolute(file)) throw new Error("Invalid discovered file");
    return relative(process.cwd(), file).replaceAll("\\", "/");
  });
}

export function selectReviewedSourceUnitCommand(
  plan,
  eventName,
  fileIsRegular,
  {
    load = () => loadSourceModules(process.cwd(), { includeTests: true }),
    discover = discoverUnitFiles,
    stable = stableSourceImports
  } = {}
) {
  const full = (reason) => ({ mode: "full", args: ["test:unit"], reason });
  if (
    eventName !== "pull_request" ||
    plan?.mode !== "affected" ||
    plan.gateReady !== true ||
    plan.verifiedIntegration !== true ||
    !SHA.test(plan.baseSha ?? "") ||
    !SHA.test(plan.checkoutSha ?? "") ||
    plan.baseSha === plan.checkoutSha ||
    !Array.isArray(plan.changedPaths) ||
    plan.changedPaths.length > 10 ||
    new Set(plan.changedPaths).size !== plan.changedPaths.length ||
    !plan.changedPaths.includes(REVIEWED_SOURCE) ||
    !plan.changedPaths.every(
      (path) => [REVIEWED_SOURCE, REVIEWED_UNIT, REVIEWED_SPEC].includes(path) || isSafeMainDocument(path)
    ) ||
    !Array.isArray(plan.areas) ||
    !plan.areas.includes("public") ||
    plan.areas.some((area) => !["public", "unit", "functional", "documentation"].includes(area)) ||
    !Array.isArray(plan.requiredLanes) ||
    !["static-quality", "unit", "build", "governance", "functional"].every((lane) => plan.requiredLanes.includes(lane))
  )
    return full("not-reviewed-source-scope");
  try {
    if (
      ![REVIEWED_SOURCE, REVIEWED_UNIT, REVIEWED_SPEC].every(fileIsRegular) ||
      !plan.changedPaths.every(fileIsRegular) ||
      !stable(plan)
    )
      return full("source-contract-changed");
    const modules = load();
    const changed = plan.changedPaths.filter((path) => !isSafeMainDocument(path));
    const graph = auditSourceImportGraph(modules, changed, {});
    if (!graph.candidateUnitTests.includes(REVIEWED_UNIT)) return full("missing-reviewed-test-edge");
    // Every test importing any opaque module, directly or transitively, joins
    // the affected-test union. Files not in the graph and every non-frontend
    // test are also retained from the actual Vitest runner inventory.
    const conservative = auditSourceImportGraph(modules, [...new Set([...changed, ...graph.opaqueModules])], {});
    const keep = new Set(conservative.candidateUnitTests);
    const inventory = discover();
    if (
      !Array.isArray(inventory) ||
      inventory.length > MAX_INVENTORY ||
      !inventory.includes(REVIEWED_UNIT) ||
      new Set(inventory).size !== inventory.length ||
      inventory.some(
        (path) =>
          typeof path !== "string" ||
          !SAFE_TEST.test(path) ||
          path.split("/").some((part) => !part || part === "." || part === "..") ||
          !fileIsRegular(path)
      )
    )
      return full("invalid-runner-inventory");
    if (graph.candidateUnitTests.some((path) => !inventory.includes(path))) return full("graph-runner-mismatch");
    const selected = inventory.filter((path) => keep.has(path) || !modules.has(path) || mandatoryTest(path)).sort();
    if (!selected.includes(REVIEWED_UNIT) || selected.length >= inventory.length * 0.9)
      return full("no-meaningful-safe-reduction");
    return {
      mode: "reviewed-source",
      args: [...BASE_ARGS, ...INTEGRATION_EXCLUDES, ...selected],
      reason: "reviewed-content-source-with-opaque-and-unmapped-tests-retained",
      selected: selected.length,
      inventory: inventory.length,
      opaque: graph.opaqueModules.length
    };
  } catch {
    return full("source-admission-evidence-unavailable");
  }
}

function isRegularFile(path) {
  try {
    const stat = lstatSync(resolve(path));
    return stat.isFile() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

// Replace the previous historical candidate-only canary with one bounded
// same-checkout validation of the actual reviewed admission policy. Ordinary
// PRs/main never incur the duplicate full/selected experiment.
const P1_CANARY_BRANCH = "ci/dependency-aware-v2-unit-admission";
export function selectUnitShadowCanary(
  plan,
  eventName,
  headRef,
  fileIsRegular,
  select = selectReviewedSourceUnitCommand
) {
  if (
    eventName !== "pull_request" ||
    headRef !== P1_CANARY_BRANCH ||
    plan?.mode !== "full" ||
    !Array.isArray(plan.changedPaths) ||
    !plan.changedPaths.includes("scripts/ci/run-affected-unit.mjs") ||
    !Array.isArray(plan.requiredLanes) ||
    !plan.requiredLanes.includes("unit")
  )
    return null;
  return select(
    {
      mode: "affected",
      gateReady: true,
      verifiedIntegration: true,
      baseSha: plan.baseSha,
      checkoutSha: plan.checkoutSha,
      changedPaths: [REVIEWED_SOURCE, REVIEWED_UNIT, REVIEWED_SPEC],
      areas: ["public", "unit", "functional"],
      requiredLanes: ["static-quality", "unit", "build", "governance", "functional"]
    },
    "pull_request",
    fileIsRegular
  );
}

function runCIUnitTests(env = process.env) {
  let plan;
  try {
    plan = JSON.parse(env.CI_PLAN ?? "null");
  } catch {
    plan = null;
  }

  try {
    const candidate = selectUnitShadowCanary(plan, env.GITHUB_EVENT_NAME, env.GITHUB_HEAD_REF, isRegularFile);
    if (candidate?.mode === "reviewed-source") {
      const started = Date.now();
      const canary = spawnSync("node", candidate.args, {
        stdio: "inherit",
        env,
        shell: process.platform === "win32",
        timeout: 180000
      });
      console.log(
        "[CI Unit reviewed #869 canary] " +
          JSON.stringify({
            selected: candidate.selected,
            inventory: candidate.inventory,
            opaque: candidate.opaque,
            elapsedMs: Date.now() - started,
            exitCode: canary.status,
            failedToExecute: Boolean(canary.error),
            gating: false
          })
      );
      console.log("[CI Unit reviewed #869 canary] Full suite follows independently.");
    } else if (candidate) {
      console.log("[CI Unit reviewed #869 canary] fallback: " + candidate.reason);
    }
  } catch {
    console.warn("[CI Unit reviewed #869 canary] Diagnostic unavailable; original suite follows independently.");
  }
  let choice = selectUnitTestCommand(plan, env.GITHUB_EVENT_NAME, isRegularFile);
  if (choice.mode === "full") {
    const reviewed = selectReviewedSourceUnitCommand(plan, env.GITHUB_EVENT_NAME, isRegularFile);
    if (reviewed.mode === "reviewed-source") {
      choice = reviewed;
      console.log(
        "[CI Unit reviewed admission] " +
          JSON.stringify({
            selected: reviewed.selected,
            inventory: reviewed.inventory,
            opaque: reviewed.opaque
          })
      );
    } else if (plan?.changedPaths?.includes(REVIEWED_SOURCE)) {
      console.log("[CI Unit reviewed admission] fallback: " + reviewed.reason);
    }
  }
  console.log("[CI Unit Tests] " + choice.mode + ": " + choice.reason);

  const isSelected = ["selected-tests", "related-source", "reviewed-source"].includes(choice.mode);
  const command = isSelected ? "node" : "pnpm";
  const args = choice.args;
  const result = spawnSync(command, args, { stdio: "inherit", env, shell: process.platform === "win32" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

if (process.argv[1] && process.argv[1].replaceAll("\\", "/").endsWith("/run-affected-unit.mjs")) {
  runCIUnitTests();
}
