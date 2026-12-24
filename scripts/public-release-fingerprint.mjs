// A content identity for the frontend runtime, independent of docs/control-only commits.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { isVercelRuntimeImpactingPath } from "./vercel-ignore-build.mjs";

export function runtimeFingerprint(tree) {
  const rows = tree.split("\0").filter(Boolean);
  const runtime = rows.filter((row) => {
    const match = /^[0-7]{6} blob [0-9a-f]{40}\t(.+)$/s.exec(row);
    if (!match) throw new Error("Unexpected tracked source tree entry");
    return isVercelRuntimeImpactingPath(match[1]);
  });
  if (!runtime.length) throw new Error("Empty tracked runtime source");
  return createHash("sha256").update(runtime.join("\0")).digest("hex");
}

export function readRuntimeFingerprint(expectedSha) {
  const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (!/^[0-9a-f]{40}$/.test(expectedSha || "") || head !== expectedSha)
    throw new Error("Runtime source checkout does not match the release");
  return runtimeFingerprint(execFileSync("git", ["ls-tree", "-rz", "HEAD"], { encoding: "utf8" }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] !== "--candidate") throw new Error("Expected Candidate build operation");
  const sha = process.env.GITHUB_SHA;
  writeFileSync(
    "dist/assets/rcat-parity-release.json",
    JSON.stringify({
      schemaVersion: 1,
      provider: "cloudflare",
      environment: "candidate",
      repository: "yiwssx/new-www.rcat.ac.th",
      ref: "main",
      sha,
      runtimeFingerprint: readRuntimeFingerprint(sha)
    }) + "\n",
    { flag: "wx" }
  );
}
