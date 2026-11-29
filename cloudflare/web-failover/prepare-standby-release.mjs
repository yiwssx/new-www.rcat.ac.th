// Write a public release witness into the actual Vite dist uploaded by Wrangler.
// Never reuse the Vercel JSON path or claim production/SSR parity.
import { execFileSync } from "node:child_process";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createStandbyReleaseManifest, standbyEntryPath, STANDBY_RELEASE_PATH } from "./standby-release.mjs";

const root = new URL("../../", import.meta.url);
const dist = new URL("dist/", root);
const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: fileURLToPath(root), encoding: "utf8" }).trim();
const html = await readFile(new URL("index.html", dist), "utf8");
const entry = standbyEntryPath(html);
const manifest = createStandbyReleaseManifest(process.env, sha, entry);
await access(new URL(entry.slice(1), dist));
await mkdir(new URL("_rcat/", dist), { recursive: true });
await writeFile(new URL(STANDBY_RELEASE_PATH.slice(1), dist), JSON.stringify(manifest) + "\n", "utf8");
console.log("Prepared standby release witness for " + sha);
