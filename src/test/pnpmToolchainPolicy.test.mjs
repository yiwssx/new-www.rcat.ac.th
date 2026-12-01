// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validatePnpmRuntime } from "../../scripts/pnpm-toolchain-policy.mjs";

describe("pnpm manifest toolchain policy", () => {
  it("accepts updated stable pnpm 10 pins without changing the major contract", () => {
    expect(validatePnpmRuntime("pnpm@10.34.5", "10.x", "10.34.5")).toBe(true);
    expect(validatePnpmRuntime("pnpm@10.35.1", "10.x", "10.35.1")).toBe(true);
  });

  it("rejects ranges, prereleases, major drift and a runtime different from the manifest", () => {
    for (const pin of ["pnpm@10.x", "pnpm@^10.34.5", "pnpm@11.0.0", "pnpm@10.35.0-rc.1", "npm@10.34.5"]) {
      expect(validatePnpmRuntime(pin, "10.x", "10.34.5")).toBe(false);
    }
    expect(validatePnpmRuntime("pnpm@10.34.5", "11.x", "10.34.5")).toBe(false);
    expect(validatePnpmRuntime("pnpm@10.34.5", "10.x", "10.35.0")).toBe(false);
  });

  it("keeps all 19 pnpm setups manifest-managed", () => {
    const manifest = JSON.parse(readFileSync("package.json", "utf8"));
    expect(manifest.packageManager).toMatch(/^pnpm@10\.\d+\.\d+$/);
    const paths = [
      ".github/actions/setup-project/action.yml",
      ...readdirSync(".github/workflows")
        .filter((name) => /\.ya?ml$/.test(name))
        .map((name) => ".github/workflows/" + name)
    ];
    let setupCount = 0;
    for (const path of paths) {
      const source = readFileSync(path, "utf8");
      const blocks = [
        ...source.matchAll(/uses: pnpm\/action-setup@v\d+([\s\S]*?)(?=\n[ \t]*-(?: name:| uses:| run:)|$)/g)
      ];
      for (const [, options] of blocks) {
        setupCount += 1;
        expect(options, path).not.toMatch(/^\s*package_json_file:/m);
        expect(options, path).not.toMatch(/^\s*version:/m);
        expect(options, path).toContain("run_install: false");
      }
    }
    expect(setupCount).toBe(19);
  });

  it("does not trigger privileged production operations on workflow-only changes", () => {
    const image = readFileSync(".github/workflows/image-production-worker.yml", "utf8");
    const maintenance = readFileSync(".github/workflows/maintenance-recovery.yml", "utf8");
    const pushPaths = (source) => {
      const push = source.match(/^  push:\n([\s\S]*?)(?=^  \w+:)/m)?.[1];
      expect(push).toContain("- main");
      return [...push.matchAll(/^      - "([^"]+)"$/gm)].map((match) => match[1]);
    };
    expect(pushPaths(image)).toEqual(["cloudflare/image-production/**"]);
    expect(pushPaths(maintenance)).toEqual([
      ".github/scripts/cleanup-deployment-history.mjs",
      ".github/scripts/cleanup-unsuccessful-workflow-runs.mjs",
      ".github/scripts/cleanup-actions-caches.mjs",
      ".github/scripts/cleanup-actions-caches.node-test.mjs"
    ]);
    expect(image.split("  push:")[0]).toContain('".github/workflows/image-production-worker.yml"');
    expect(image).toMatch(/^  workflow_dispatch:/m);
    expect(image).toContain("github.event_name != 'pull_request'");
    expect(maintenance).toMatch(/^  workflow_dispatch:/m);
    expect(maintenance).toContain('cron: "37 2 * * *"');
  });
});
