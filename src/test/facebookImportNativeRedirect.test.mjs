// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);

describe("Facebook Import pinned Workers native redirect compatibility", () => {
  it("reproduces the old unsupported mode and confirms manual mode at the reviewed date", async () => {
    const config = readFileSync("cloudflare/public-api/wrangler.toml", "utf8");
    const date = config.match(/^compatibility_date = "([^"]+)"$/m)?.[1];
    expect(date).toBe("2026-05-27");
    // Resolve the exact transitive runtime used by the reviewed, locked Wrangler dependency.
    const { Miniflare, convertV4MiniflareOptions } = createRequire(require.resolve("wrangler/package.json"))(
      "miniflare"
    );
    const mf = new Miniflare(
      await convertV4MiniflareOptions({
        modules: true,
        compatibilityDate: date,
        script: `export default { async fetch() {
        const result = {};
        for (const mode of ["error", "manual"]) {
          try {
            result[mode] = new Request("https://fixture.example", { redirect: mode }).redirect;
          } catch (error) {
            result[mode] = error.name;
          }
        }
        return Response.json(result);
      } }`
      })
    );
    try {
      const response = await mf.dispatchFetch("http://localhost/");
      expect(await response.json()).toEqual({ error: "TypeError", manual: "manual" });
    } finally {
      await mf.dispose();
    }
  }, 45000);
});
