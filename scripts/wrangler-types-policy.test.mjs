import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { validateWranglerOwnedTypes } from "./wrangler-types-policy.mjs";

const name = "@cloudflare/workers-types";
const version = "5.20261217.1";
const paths = [];

function fixture({ installed = version, declared = version, peerDependencies, packageName = name } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "wrangler-types-policy-"));
  paths.push(dir);
  const wranglerManifest = join(dir, "node_modules", "wrangler", "package.json");
  const config = { name: "wrangler", dependencies: { [name]: declared }, peerDependencies };
  mkdirSync(dirname(wranglerManifest), { recursive: true });
  writeFileSync(wranglerManifest, JSON.stringify(config));
  const rootTypes = join(dir, "node_modules", "@cloudflare", "workers-types", "package.json");
  mkdirSync(dirname(rootTypes), { recursive: true });
  writeFileSync(rootTypes, JSON.stringify({ name, version: "5.20261223.1" }));
  if (installed !== null) {
    const ownedTypes = join(dirname(wranglerManifest), "node_modules", "@cloudflare", "workers-types", "package.json");
    mkdirSync(dirname(ownedTypes), { recursive: true });
    writeFileSync(ownedTypes, JSON.stringify({ name: packageName, version: installed }));
  }
  return validateWranglerOwnedTypes(config, wranglerManifest);
}

afterEach(() => {
  for (const dir of paths.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("Wrangler-owned Worker type dependency", () => {
  it("resolves Wrangler's exact dependency independently of the root Worker types", () => {
    expect(fixture()).toEqual({ valid: true, declared: version, installed: version });
  });

  it.each([
    { installed: "5.20261223.1" },
    { installed: null },
    { packageName: "unexpected" },
    { declared: "^5.20261217.1" },
    { declared: "5.20261217.1-beta.1" },
    { declared: null },
    { peerDependencies: { [name]: "^5.20261217.1" } },
    { peerDependencies: { [name]: "" } }
  ])("fails closed for missing, mismatched or non-exact claims: %o", (options) => {
    expect(fixture(options).valid).toBe(false);
  });
});
