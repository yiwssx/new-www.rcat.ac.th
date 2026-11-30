// @vitest-environment node

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const productionConfig = readFileSync(join(repositoryRoot, "playwright.production.config.ts"), "utf8");
const phaseC3Config = readFileSync(join(repositoryRoot, "playwright.phase-c3.config.ts"), "utf8");
const phaseAWorkflow = readFileSync(
  join(repositoryRoot, ".github", "workflows", "production-verification.yml"),
  "utf8"
);
const phaseC3Workflow = readFileSync(
  join(repositoryRoot, ".github", "workflows", "production-data-operations.yml"),
  "utf8"
);
const workerProductionWorkflow = readFileSync(
  join(repositoryRoot, ".github", "workflows", "worker-production.yml"),
  "utf8"
);
const phaseC3OneTimeDispatcherPath = join(repositoryRoot, ".github", "workflows", "phase-c3-one-time-dispatch.yml");
const accessibilitySpec = readFileSync(
  join(repositoryRoot, "tests", "production", "production.accessibility.pw.ts"),
  "utf8"
);
const performanceSpec = readFileSync(
  join(repositoryRoot, "tests", "production", "production.performance.pw.ts"),
  "utf8"
);
const phaseC3Spec = readFileSync(join(repositoryRoot, "tests", "field-authenticated", "phase-c3.cms.pw.ts"), "utf8");
const phaseC3ContentList = readFileSync(join(repositoryRoot, "tests", "helpers", "phaseC3ContentList.ts"), "utf8");
const phaseC3Local = readFileSync(
  join(repositoryRoot, "tests", "functional", "phaseC3FixtureLifecycle.spec.ts"),
  "utf8"
);
const phaseC3Fixture = readFileSync(join(repositoryRoot, "scripts", "phase-c3-disposable-fixture.mjs"), "utf8");
const phaseC3Cleanup = readFileSync(join(repositoryRoot, "scripts", "ci", "phase-c3-fixture-cleanup.mjs"), "utf8");
const packageJson = JSON.parse(readFileSync(join(repositoryRoot, "package.json"), "utf8")) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const paidOrExternalBrowserStacks = ["@browserstack/playwright", "sentry", "datadog", "newrelic"];

describe("Phase C deep field verification contract", () => {
  it("C1 reuses the deployment-driven production Playwright guard", () => {
    expect(productionConfig).toContain('testDir: "./tests/production"');
    expect(productionConfig).toContain('testMatch: "**/*.pw.ts"');
    expect(phaseAWorkflow).toContain("pnpm exec playwright test --config playwright.production.config.ts");
    expect(accessibilitySpec).toContain("Phase C1 automated accessibility");
    expect(accessibilitySpec).toContain("admin-auth-boundary");
  });

  it("C2 stays bounded inside the read-only production browser guard", () => {
    expect(performanceSpec).toContain("Phase C2 synthetic performance regression");
    expect(performanceSpec).toContain("timeToFirstByte: 5_000");
    expect(performanceSpec).toContain("firstContentfulPaint: 7_000");
    expect(productionConfig).toContain("workers: 1");
  });

  it("C3 is isolated from automatic QA and remains protected manual-only after closure", () => {
    expect(phaseC3Config).toContain('testDir: "./tests/field-authenticated"');
    expect(phaseC3Config).toContain("workers: 1");
    expect(phaseC3Config).toContain("retries: 0");
    expect(phaseC3Config).toContain('trace: "off"');
    expect(phaseAWorkflow).not.toContain("playwright.phase-c3.config.ts");
    expect(phaseC3Workflow).toContain("workflow_dispatch:");
    expect(phaseC3Workflow).toContain("name: production");
    expect(phaseC3Workflow).toContain("deployment: false");
    expect(phaseC3Workflow).toContain("id: fixture_preflight");
    for (const step of ["Deterministic infrastructure cleanup", "Verify deterministic cleanup"]) {
      const block = phaseC3Workflow.split(`- name: ${step}\n`)[1]?.split("\n      - ")[0];
      expect(block).toContain("if: ${{ always() && steps.fixture_preflight.outcome == 'success' }}");
    }
    expect(phaseC3Workflow).toContain("Verify deterministic cleanup");
    expect(workerProductionWorkflow).not.toContain("phase-c3-authenticated-cms-field.yml");
    expect(workerProductionWorkflow).not.toContain("Dispatch Phase C3");
    expect(existsSync(phaseC3OneTimeDispatcherPath)).toBe(false);
  });

  it("C3 provisions only a run-scoped non-root editor and never depends on normal Admin credentials", () => {
    expect(phaseC3Fixture).toContain("'editor', 'active'");
    expect(phaseC3Fixture).toContain("username, is_root, must_change_password, mfa_required");
    expect(phaseC3Fixture).toContain("0, 0, 0, 1");
    expect(phaseC3Fixture).toContain("GITHUB_RUN_ID");
    expect(phaseC3Workflow).toContain("CLOUDFLARE_API_TOKEN");
    expect(phaseC3Workflow).not.toMatch(/CMS_(?:ADMIN|ROOT)_(?:USERNAME|PASSWORD)/);
  });

  it("C3 executes disposable D1 SQL through query mode without nested transaction or file-import noise", () => {
    expect(phaseC3Workflow).toContain('--command "$(cat "$RUNNER_TEMP/phase-c3-verify.sql")"');
    expect(phaseC3Workflow).toContain('--command "$(cat "$RUNNER_TEMP/phase-c3-provision.sql")"');
    expect(phaseC3Workflow).toContain('--command "$(cat "$RUNNER_TEMP/phase-c3-cleanup.sql")"');
    expect(phaseC3Workflow).not.toContain('--file="$RUNNER_TEMP/phase-c3-');
    expect(phaseC3Fixture).not.toContain("BEGIN TRANSACTION;");
    expect(phaseC3Fixture).not.toContain("COMMIT;");
  });

  it("C3 proves Facebook thumbnail fallback, public visibility, deletion, and cleanup", () => {
    expect(phaseC3Spec).toContain("บันทึกเนื้อหาสำเร็จ แต่ยังไม่มี Thumbnail");
    expect(phaseC3Spec).toContain("เผยแพร่เนื้อหาสำเร็จ");
    expect(phaseC3Spec).toContain("getPublicContentPageState");
    expect(phaseC3Spec).toContain("/content/${encodeURIComponent(slug)}");
    expect(phaseC3Spec).not.toContain("/api/public/content/");
    expect(phaseC3Spec).toContain("production public SSR path");
    expect(phaseC3Spec).toContain("ลบเนื้อหาสำเร็จ");
    expect(phaseC3Spec).toContain("waitForResponse");
    expect(phaseC3ContentList).toContain('toHaveAttribute("aria-busy", "false")');
    expect(phaseC3ContentList).toContain('page.locator("tbody tr").filter({ hasText: title })');
    expect(phaseC3ContentList).toContain("filtered content row renders after the successful server response settles");
    expect(phaseC3ContentList).toMatch(/toHaveCount\(\s*expectedCount,\s*\{\s*timeout: 30_000\s*\}\s*\)/);
    expect(phaseC3ContentList).toContain('await page.goto("/admin/content")');
    expect(phaseC3ContentList).toContain("responseUrl.origin !== origin");
    expect(phaseC3ContentList).toContain("await expect(button).toBeEnabled()");
    expect(phaseC3ContentList).toContain("await expect(button).toBeVisible()");
    for (const spec of [phaseC3Spec, phaseC3Local]) {
      expect(spec).toContain("openPhaseC3ContentRow(page, origin, title)");
      expect(spec).toContain('clickPhaseC3ContentAction(row, "เผยแพร่", "ฉบับร่าง")');
      expect(spec).toContain('clickPhaseC3ContentAction(row, "ลบ", "เผยแพร่แล้ว")');
    }
    expect(phaseC3Local).toContain("openPhaseC3ContentRow(page, origin, title, 0)");
    expect(phaseC3Spec).toContain("test.setTimeout(240_000)");
    expect(phaseC3Fixture).toContain("buildPhaseC3CleanupQueries");
    expect(phaseC3Cleanup).toContain("DELETE FROM contents");
    expect(phaseC3Cleanup).toContain("'__deleted__:' || id");
    expect(phaseC3Cleanup).toContain("DELETE FROM app_admin_users");
  });

  it("Phase C does not add a paid or duplicate browser-testing stack", () => {
    const installed = {
      ...(packageJson.dependencies || {}),
      ...(packageJson.devDependencies || {})
    };

    for (const packageName of paidOrExternalBrowserStacks) {
      expect(installed).not.toHaveProperty(packageName);
    }
  });
});
