import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";

const typesPackage = "@cloudflare/workers-types";
const exactStableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;

// Wrangler 4.172.0 changed its optional types peer into an exact dependency for
// its own CLI declarations, independent of each Worker's chosen types.
// https://github.com/cloudflare/workers-sdk/pull/17257
// Check the dependency as resolved from Wrangler itself, not the app's root.
export function validateWranglerOwnedTypes(wrangler, wranglerManifestPath) {
  const declared = wrangler?.dependencies?.[typesPackage];
  if (
    Object.hasOwn(wrangler?.peerDependencies ?? {}, typesPackage) ||
    typeof declared !== "string" ||
    !exactStableVersion.test(declared)
  ) {
    return { valid: false, declared, installed: null };
  }
  try {
    const require = createRequire(realpathSync(wranglerManifestPath));
    const manifest = JSON.parse(readFileSync(require.resolve(`${typesPackage}/package.json`), "utf8"));
    return {
      valid: manifest.name === typesPackage && manifest.version === declared,
      declared,
      installed: manifest.version ?? null
    };
  } catch {
    return { valid: false, declared, installed: null };
  }
}
