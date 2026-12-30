// @vitest-environment node

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const currentFacingPaths = [
  "README.md",
  ".github/copilot-instructions.md",
  "AGENTS.md",
  "docs/architecture/current-project-state.md",
  "docs/architecture/reliability-roadmap-v2.md",
  "docs/architecture/current-runtime-ownership.md",
  "docs/deployment/runtime-deployment-guide.md",
  "docs/development/environment-variables.md",
  "docs/development/current-warning-inventory.md",
  "docs/operations/phase-a-field-qa-foundation.md",
  "docs/operations/phase-b-operational-visibility.md",
  "docs/operations/admin-backup.md",
  "docs/operations/facebook-page-import.md",
  "docs/production-readiness-checklist.md",
  "docs/production-smoke-checklist.md",
  "docs/launch-data-runbook.md",
  "docs/features/site-view-tracking.md",
  "docs/features/public-documents.md",
  "docs/production-smoke-test-report-template.md",
  "cloudflare/public-api/README.md",
  "cloudflare/public-api/seed/README.md"
] as const;

const currentFacingSources = Object.fromEntries(
  currentFacingPaths.map((relativePath) => [relativePath, readFileSync(join(repositoryRoot, relativePath), "utf8")])
) as Record<(typeof currentFacingPaths)[number], string>;

const readme = currentFacingSources["README.md"];
const canonicalState = currentFacingSources["docs/architecture/current-project-state.md"];
const reliabilityRoadmap = currentFacingSources["docs/architecture/reliability-roadmap-v2.md"];
const currentRuntime = currentFacingSources["docs/architecture/current-runtime-ownership.md"];
const deploymentGuide = currentFacingSources["docs/deployment/runtime-deployment-guide.md"];
const environmentVariables = currentFacingSources["docs/development/environment-variables.md"];
const warningInventory = currentFacingSources["docs/development/current-warning-inventory.md"];
const phaseARunbook = currentFacingSources["docs/operations/phase-a-field-qa-foundation.md"];
const phaseBRunbook = currentFacingSources["docs/operations/phase-b-operational-visibility.md"];
const adminBackupRunbook = currentFacingSources["docs/operations/admin-backup.md"];
const facebookImportRunbook = currentFacingSources["docs/operations/facebook-page-import.md"];
const workerReadme = currentFacingSources["cloudflare/public-api/README.md"];
const seedReadme = currentFacingSources["cloudflare/public-api/seed/README.md"];
const copilotInstructions = currentFacingSources[".github/copilot-instructions.md"];
const agents = currentFacingSources["AGENTS.md"];
const historicalPostP5hState = readFileSync(
  join(repositoryRoot, "docs/architecture/post-p5h-current-project-state.md"),
  "utf8"
);
const environmentRetirementVerification = readFileSync(
  join(repositoryRoot, "docs/operations/environment-retirement-verification-2026-09-11.md"),
  "utf8"
);
const cmsAuthClosure = readFileSync(join(repositoryRoot, "docs/cms-auth-project-closure.md"), "utf8");
const cmsAuthCutover = readFileSync(join(repositoryRoot, "docs/cms-auth-final-cutover.md"), "utf8");

const staleActiveStatusPatterns = [
  /M21 owns remaining/i,
  /M21 stabilization is open/i,
  /M21\s+รับผิดชอบงาน\s+stabilization/i,
  /preview field verification in progress\.\s*M20 production cutover remains gated/i,
  /B3 Health Aggregation remains planned/i,
  /B3 is the only planned Phase B roadmap item/i,
  /Phase B(?: Operational Visibility)? (?:is|remains) (?:the )?active/i,
  /VITE_PUBLIC_API_PROVIDER\s*=\s*cloudflare/i,
  /A full public `\/documents` archive route is not included yet/i,
  /Search is client-side\/public snapshot search/i,
  /The server renderer is non-streaming/i
];

const staleProductionD1Command =
  /d1\s+(?:info|export|execute|time-travel\s+(?:info|restore))\s+rcat-public-api-production/i;
const stalePreviewD1Command = /d1\s+(?:migrations\s+apply|execute)[\s\S]{0,100}--env\s+preview/i;

describe("current project-state consistency", () => {
  it("uses GitHub Issues rather than Markdown trackers for workstream state", () => {
    const governanceSkill = readFileSync(
      join(repositoryRoot, ".agents/skills/rcat-workstream-governance/SKILL.md"),
      "utf8"
    );
    for (const guidance of [agents, copilotInstructions, canonicalState, governanceSkill]) {
      expect(guidance).toContain("GitHub Issues are the sole work-tracking source of truth");
    }
    expect(agents).not.toMatch(/create a concise tracker under/);
    expect(governanceSkill).not.toContain("Search `docs/workstreams/`");

    const trackedDocs = readdirSync(join(repositoryRoot, "docs"), { recursive: true });
    expect(trackedDocs.filter((path) => /(?:^|[\\/])[^\\/]*tracker\.md$/i.test(String(path)))).toEqual([]);
    expect(trackedDocs).toContain(join("workstreams", "documentation-reconciliation-audit-manifest.md"));
    for (const [path, source] of Object.entries(currentFacingSources)) {
      const withoutImmutableLinks = source.replace(/https:\/\/github\.com\/[^\s)]+\/blob\/[0-9a-f]{40}\/[^\s)]+/g, "");
      expect(withoutImmutableLinks, path).not.toMatch(/(?:docs\/|\.\.\/)workstreams\/[^\s)\x60]*tracker\.md/);
    }
  });
  it("keeps stale current-state/runtime language out of current-facing guidance", () => {
    for (const [relativePath, source] of Object.entries(currentFacingSources)) {
      for (const pattern of staleActiveStatusPatterns) {
        expect(source, `${relativePath} contains stale current-facing wording: ${pattern}`).not.toMatch(pattern);
      }
    }
  });

  it("keeps v3.3.2 as the canonical current release and supersedes the post-P5H snapshot", () => {
    expect(readme).toContain("**Current version:** `3.3.2`");
    expect(readme).toContain("docs/architecture/current-project-state.md");

    expect(canonicalState).toContain("Status: **CURRENT**");
    expect(canonicalState).toContain("Default branch: `main`");
    expect(canonicalState).toContain("Current release: `v3.3.2 — Content Editor Performance`");
    expect(canonicalState).toContain("The v3.3.2 Content Editor Performance workstream is complete");
    expect(canonicalState).toContain("There is no active feature-development, migration, release, P6");
    expect(canonicalState).toContain("Final integration PR #520");
    expect(canonicalState).toContain("Main CI #3255, run `37187823374` — PASS");
    expect(canonicalState).toContain("Production Verification #117, run `37188044774` — PASS");
    expect(canonicalState).toContain("Authenticated Admin editor smoke was operator-verified");
    expect(canonicalState).toContain("`docs/architecture/post-p5h-current-project-state.md` is the preceding");

    expect(historicalPostP5hState).toContain("Updated: 2026-09-20");
    expect(canonicalState).not.toBe(historicalPostP5hState);
  });

  it("keeps the canonical reliability and environment state unambiguous", () => {
    expect(canonicalState).toContain(
      "Completed production-governance/reliability scope remains closed: P5H, P6B, P6C, P6D, Reliability Roadmap v2"
    );
    expect(canonicalState).toContain("Production Observability remains deliberate/manual-only");
    expect(canonicalState).toContain("C3 remains deliberate/manual-only as Production Data Operations operation");

    expect(reliabilityRoadmap).toContain("| Phase B | Operational Visibility   | Complete");
    expect(reliabilityRoadmap).toContain(
      "B1 protected live health checks, B2 privacy-safe Runtime Incident Feed, and B3 server-owned Health Aggregation are complete and production-verified"
    );
    expect(reliabilityRoadmap).toContain("### B3 — Health Aggregation");
    expect(reliabilityRoadmap).toContain("Status: complete and production-verified.");
    expect(reliabilityRoadmap).toContain("| Phase C | Deep Field Verification  | Complete");
  });

  it("keeps current runtime/deployment/environment guidance aligned with main and the implemented runtime", () => {
    for (const source of [currentRuntime, deploymentGuide]) {
      expect(source).toContain("renderRouterToStream");
      expect(source).toContain("/api/health-aggregation");
      expect(source).toContain("runtime-incidents");
      expect(source).toContain("/content/:slug");
      expect(source).toContain("no-store");
      expect(source).toContain("environment-retirement-verification-2026-09-11.md");
    }

    expect(currentRuntime).toContain("Public Search is Worker/D1-owned");
    expect(currentRuntime).toContain(
      "There is no `PUBLIC_API_PROVIDER` or `VITE_PUBLIC_API_PROVIDER` runtime selector"
    );
    expect(currentRuntime).toContain("Vercel deploys `main` through Git integration");
    expect(currentRuntime).toContain("must run from `main`");
    expect(currentRuntime).not.toContain("Vercel deploys `master` through Git integration");
    expect(currentRuntime).not.toContain("must run from `master`");
    expect(currentRuntime).toContain("retired `VITE_COMPLAINT_API_URI` is absent from the live Vercel environment");

    expect(deploymentGuide).toContain("Verified Live Environment Baseline");
    expect(deploymentGuide).toContain("`main` is the production deployment branch");
    expect(deploymentGuide).toContain("retired `VITE_COMPLAINT_API_URI` is absent from the live Vercel environment");
    expect(deploymentGuide).not.toContain("remove the old `VITE_COMPLAINT_API_URI` value from Vercel");

    expect(environmentVariables).toContain("Verified Production Environment State");
    expect(environmentVariables).toContain("`COMPLAINT_API_URI` for the dedicated complaint endpoint");
    expect(environmentVariables).toContain("`VITE_COMPLAINT_API_URI` is absent from the live Vercel environment");
    expect(environmentVariables).toContain("v3.3.2 production-governance and governed-maintenance baseline");
    expect(environmentVariables).toContain("docs/architecture/current-project-state.md");
  });

  it("keeps the Worker README aligned with the current release, main, and migration inventory", () => {
    expect(workerReadme).toContain("v3.3.2 production-governance and governed-maintenance baseline");
    expect(workerReadme).toContain("docs/architecture/current-project-state.md");
    expect(workerReadme).toContain("The previous empty Worker and D1 named `rcat-public-api-production`");
    expect(workerReadme).toContain("are not recreated");
    expect(workerReadme).not.toContain("recreates the Worker service with that name");
    expect(workerReadme).toContain("`0014_b2_runtime_incidents.sql`");
    expect(workerReadme).toContain("`0018_content_revision_history_hardening.sql`");
    expect(workerReadme).toContain("`0019_content_revision_write_boundary.sql`");
    expect(workerReadme).toContain("from `main`");
    expect(workerReadme).not.toContain("from `master`");
    expect(workerReadme).toContain("Runtime Incident Feed");
    expect(workerReadme).toContain("latest 2,000 rows");
    expect(workerReadme).toContain("environment-retirement-verification-2026-09-11.md");
  });

  it("keeps current D1 operator instructions on the canonical production resource", () => {
    expect(adminBackupRunbook).toContain("d1 info rcat-public-api-preview");
    expect(adminBackupRunbook).toContain("--env production");
    expect(adminBackupRunbook).not.toMatch(staleProductionD1Command);

    expect(facebookImportRunbook).toContain("d1 execute rcat-public-api-preview");
    expect(facebookImportRunbook).toContain("d1 execute rcat-public-api-local");
    expect(facebookImportRunbook).toContain("--env production");
    expect(facebookImportRunbook).not.toMatch(staleProductionD1Command);
    expect(facebookImportRunbook).not.toContain("pnpm facebook:import:preview");
    expect(facebookImportRunbook).not.toMatch(stalePreviewD1Command);

    expect(seedReadme).toContain("There is no persistent remote Preview environment");
    expect(seedReadme).not.toContain("--remote --env preview");
    expect(seedReadme).not.toMatch(stalePreviewD1Command);
  });

  it("keeps the current warning inventory on the live toolchain and green repository baseline", () => {
    expect(warningInventory).toContain("Node `26.x`");
    expect(warningInventory).toContain("`.node-version` tracks Node major `26`");
    expect(warningInventory).toContain("pnpm `12.x`");
    expect(warningInventory).toContain("no known current warning blocker");
    expect(warningInventory).not.toContain("Node `22.23.1`; pnpm `10.34.5`");
    expect(warningInventory).not.toContain("Main-tree unit guards intentionally fail");
  });

  it("keeps Phase A wording aligned with the exact-SHA GitHub deployment fallback and completed later phases", () => {
    expect(phaseARunbook).toContain("read-only GitHub Deployments API");
    expect(phaseARunbook).toContain("latest terminal Deployment Status");
    expect(phaseARunbook).toContain("Canceled by Ignored Build Step");
    expect(phaseARunbook).toContain("Reliability Roadmap v2 is complete");
    expect(phaseARunbook).toContain("Phase C3 is a manual/protected authenticated disposable CMS regression tool");
  });

  it("records B1, B2, and B3 as completed Phase B work while preserving historical evidence", () => {
    expect(phaseBRunbook).toContain(
      "B1 System Health Dashboard, B2 Runtime Incident Feed, and B3 Health Aggregation are complete and production-verified"
    );
    expect(phaseBRunbook).toContain("## B3 — Health Aggregation");
    expect(phaseBRunbook).toContain(
      "implementation PR #270 merged to the then-default `master` branch as `cda947149fee0e79791bfc401efbc5c33f3adbb9`"
    );
    expect(phaseBRunbook).toContain("CI #2007, run `34547284821`");
    expect(phaseBRunbook).toContain("Vercel production deployment `dpl_94AZDYbaLc61t2XbmxMFCw1GQZyP`");
    expect(phaseBRunbook).toContain("Phase B Operational Visibility is complete and production-verified");
    expect(phaseBRunbook).toContain("Vercel commit-status metadata for `main`");
  });

  it("records operator-verified production environment retirement as completed", () => {
    expect(environmentRetirementVerification).toContain("Status: completed and operator-verified.");
    expect(environmentRetirementVerification).toContain(
      "`COMPLAINT_API_URI` is the configured production complaint endpoint variable"
    );
    expect(environmentRetirementVerification).toContain(
      "`VITE_COMPLAINT_API_URI` is not present in the live Vercel environment"
    );
    expect(environmentRetirementVerification).toContain(
      "CMS-authentication Legacy-secret retirement and its associated observation follow-up are complete"
    );

    expect(cmsAuthClosure).toMatch(/\| Observation window\s+\| Completed/);
    expect(cmsAuthClosure).toMatch(/\| Legacy-secret retirement\s+\| Completed/);
    expect(cmsAuthClosure).toContain("environment-retirement-verification-2026-09-11.md");

    expect(cmsAuthCutover).toContain(
      "The observation-window follow-up and remote Legacy-secret retirement are also complete"
    );
    expect(cmsAuthCutover).toContain("It no longer represents an open Legacy-secret-retirement task");
  });

  it("keeps repository AI guidance on the v3.3.2 current-state baseline", () => {
    for (const source of [copilotInstructions, agents]) {
      expect(source).toContain("v3.3.2 production-governance and governed-maintenance baseline");
      expect(source).toContain("docs/architecture/current-project-state.md");
      expect(source).toContain(
        "B1 System Health Dashboard, B2 Runtime Incident Feed, and B3 Health Aggregation are complete and production-verified"
      );
      expect(source).toMatch(/production environment retirement follow-ups are complete and operator-verified/i);
      expect(source).toContain("C3");
      expect(source).toMatch(/manual(?: protected|-only)/i);
    }
  });
});
