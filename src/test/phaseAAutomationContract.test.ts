// @vitest-environment node

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const workflow = readFileSync(join(repositoryRoot, ".github", "workflows", "production-verification.yml"), "utf8");

function compact(value: string) {
  return value.replace(/\s+/g, " ");
}

describe("Phase A automation contract", () => {
  it("runs automatically only from successful main CI while retaining manual fallback", () => {
    expect(workflow).toContain("workflow_run:");
    expect(workflow).toContain("- CI");
    expect(workflow).toContain("workflow_dispatch:");

    const normalized = compact(workflow);
    expect(normalized).toContain("workflow_run: workflows: - CI types: - completed branches: - main");
    expect(normalized).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(normalized).toContain("github.event.workflow_run.head_branch == 'main'");
  });

  it("runs trusted main verification code and treats the triggering SHA only as target metadata", () => {
    const browserSmoke = workflow.split("\n  browser-smoke:")[1]?.split("\n  edge-waf:")[0] ?? "";
    expect(browserSmoke).toContain("github.event.workflow_run.event == 'push'");
    expect(browserSmoke).toContain("github.event.workflow_run.head_repository.full_name == github.repository");
    expect(browserSmoke).toContain("ref: ${{ github.sha }}");
    expect(browserSmoke).toContain("persist-credentials: false");
    expect(browserSmoke).toContain("fetch-depth: 0");
    expect(browserSmoke).not.toContain("ref: ${{ env.TARGET_SHA }}");
    expect(browserSmoke).toContain('git merge-base --is-ancestor "$TARGET_SHA" "$TRUSTED_MAIN_SHA"');
    expect(browserSmoke).toContain('git diff --name-only -z "${TARGET_SHA}^" "$TARGET_SHA"');
  });

  it("isolates concurrency across verification trigger sources", () => {
    const normalized = compact(workflow);
    expect(normalized).toContain(
      "group: prod-verification-${{ github.event_name }}-${{ github.event.schedule || inputs.operation || github.ref_name }}"
    );
    expect(normalized).toContain("cancel-in-progress: true");
  });

  it("retains a fail-closed exact-SHA GitHub Deployment fallback when Vercel commit status is pending", () => {
    expect(workflow).toContain("deployments: read");
    expect(workflow.split("node scripts/check-vercel-github-deployment.mjs")).toHaveLength(3);
    expect(workflow).toContain('case "$fallback_exit" in');
    expect(workflow).toContain("11) sleep 10");
    expect(workflow).toContain("Cannot verify exact-SHA production deployment; fail closed.");

    const result = execFileSync(
      process.execPath,
      ["--test", join(repositoryRoot, "scripts", "check-vercel-github-deployment.node-suite.mjs")],
      { cwd: repositoryRoot, encoding: "utf8", timeout: 20_000 }
    );
    expect(result).toContain("accepts only exact-SHA Vercel Production success");
  });

  it("recovers stale provider callbacks only after live canonical exact-SHA production attestation", () => {
    expect(workflow.split("node scripts/check-production-release-manifest.mjs")).toHaveLength(3);
    expect(workflow.split('if [[ "$EXPECTED_IGNORED" == "false" ]]')).toHaveLength(3);
    expect(workflow).toContain("Live production release attestation failed closed.");
    expect(workflow).toContain("skip_smoke=false");

    const result = execFileSync(
      process.execPath,
      ["--test", join(repositoryRoot, "scripts", "production-release-manifest.node-suite.mjs")],
      { cwd: repositoryRoot, encoding: "utf8", timeout: 20_000 }
    );
    expect(result).toContain("a matching SHA alone is insufficient");
    expect(result).toContain("stale, absent or untrusted live witnesses cannot pass");
  });

  it("bounds repeated public-origin attestation without weakening either exact-SHA gate", () => {
    const result = execFileSync(
      process.execPath,
      ["--test", join(repositoryRoot, "scripts", "ci", "production-release-probe-cadence.node-suite.mjs")],
      { cwd: repositoryRoot, encoding: "utf8", timeout: 60_000 }
    );
    expect(result).toContain("polls GitHub 30 times but probes live origin only 11 times, then fails closed");
    expect(result).toContain("CSP browser: exact-SHA attestation may pass on the final attempt");
  }, 65_000);

  it("generates deployment release metadata after the production Vite output is complete", () => {
    const cutover = readFileSync(join(repositoryRoot, "scripts", "prepare-ssr-cutover-output.mjs"), "utf8");
    const vercelConfig = JSON.parse(readFileSync(join(repositoryRoot, "vercel.json"), "utf8")) as {
      headers: { source: string; headers: { key: string; value: string }[] }[];
    };
    expect(cutover).toContain("createProductionReleaseManifest(process.env)");
    expect(cutover.indexOf("await rename(indexPath, csrPath)")).toBeLessThan(
      cutover.indexOf("createProductionReleaseManifest(process.env)")
    );
    const release = vercelConfig.headers.find((entry) => entry.source === "/rcat-release.json");
    expect(release?.headers).toContainEqual({ key: "Cache-Control", value: "no-store, max-age=0" });
    expect(release?.headers).toContainEqual({ key: "X-Robots-Tag", value: "noindex, nofollow" });
  });

  it("waits for the matching Vercel status and only runs browser smoke when deployment exists", () => {
    expect(workflow).toContain("Wait for matching Vercel production deployment");
    expect(workflow).toContain("github.event.workflow_run.head_sha");
    expect(workflow).toContain('status.context === "Vercel"');
    expect(workflow).toContain('case "$state" in');
    expect(workflow).toContain("failure|error)");
    expect(workflow).toContain("skip_smoke=true");
    expect(workflow).toContain("steps.vercel_gate.outputs.skip_smoke != 'true'");
    expect(workflow).toContain("pnpm exec playwright test --config playwright.production.config.ts");
  });
});
