import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";

const workflow = readFileSync(new URL("../../.github/workflows/production-verification.yml", import.meta.url), "utf8");
const gates = workflow
  .split("      - name: Wait for matching Vercel production deployment\n")
  .slice(1)
  .map((step) =>
    step
      .split("        run: |\n")[1]
      .match(/^(?: {10}[^\n]*\n|\n)+/)[0]
      .replace(/^ {10}/gm, "")
  );

assert.equal(gates.length, 2, "Exercise both actual workflow shell gates");

// These are offline fixtures: no GitHub or public-origin HTTP requests and no
// secret token. Execute the actual shell gates, with only dependency commands
// stubbed so each edge case can be reproduced quickly and deterministically.
function runGate(gate, overrides = {}) {
  const directory = mkdtempSync(join(tmpdir(), "rcat-release-gate-"));
  const log = join(directory, "calls");
  const output = join(directory, "output");
  const env = {
    ...process.env,
    PATH: directory + delimiter + process.env.PATH,
    MOCK_LOG: log,
    MOCK_STATUS: "pending",
    MOCK_DEPLOYMENT: "11",
    MOCK_MANIFEST_READY_AT: "0",
    MOCK_MANIFEST_FAILURE_AT: "0",
    EXPECTED_IGNORED: "false",
    GH_TOKEN: "offline-fixture",
    GITHUB_REPOSITORY: "fixture/repo",
    TARGET_SHA: "a".repeat(40),
    GITHUB_OUTPUT: output,
    ...overrides
  };
  try {
    writeFileSync(log, "");
    writeFileSync(output, "");
    writeFileSync(join(directory, "curl"), '#!/bin/bash\nprintf "status\\n" >> "$MOCK_LOG"\nprintf "{}"\n', {
      mode: 0o755
    });
    writeFileSync(
      join(directory, "node"),
      `#!/bin/bash
case "$1" in
  -e) cat >/dev/null; printf '{"state":"fixture"}' ;;
  -p)
    cat >/dev/null
    case "$2" in
      *.state) printf '%s' "$MOCK_STATUS" ;;
      *.description) printf '%s' "fixture deployment" ;;
      *.targetUrl) printf '%s' "https://fixture.invalid" ;;
      *) exit 99 ;;
    esac
    ;;
  scripts/check-vercel-github-deployment.mjs)
    printf 'deployment\\n' >> "$MOCK_LOG"
    exit "$MOCK_DEPLOYMENT"
    ;;
  scripts/check-production-release-manifest.mjs)
    attempt="$(grep -c '^status$' "$MOCK_LOG")"
    printf 'manifest:%s\\n' "$attempt" >> "$MOCK_LOG"
    if [[ "$attempt" == "$MOCK_MANIFEST_FAILURE_AT" ]]; then exit 1; fi
    if [[ "$attempt" == "$MOCK_MANIFEST_READY_AT" ]]; then exit 0; fi
    exit 11
    ;;
  *) exit 99 ;;
esac
`,
      { mode: 0o755 }
    );
    writeFileSync(join(directory, "sleep"), '#!/bin/bash\nprintf "sleep:%s\\n" "$1" >> "$MOCK_LOG"\n', {
      mode: 0o755
    });
    const result = spawnSync("bash", ["-c", gate], { env, encoding: "utf8", timeout: 30_000 });
    assert.ifError(result.error);
    const calls = readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
    return {
      status: result.status,
      stderr: result.stderr,
      output: readFileSync(output, "utf8"),
      statusChecks: calls.filter((call) => call === "status").length,
      deploymentChecks: calls.filter((call) => call === "deployment").length,
      manifests: calls.filter((call) => call.startsWith("manifest:")).map((call) => Number(call.split(":")[1])),
      sleeps: calls.filter((call) => call.startsWith("sleep:"))
    };
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

for (const [index, gate] of gates.entries()) {
  const name = index === 0 ? "field QA" : "CSP browser";
  test(`${name}: stale release polls GitHub 30 times but probes live origin only 11 times, then fails closed`, () => {
    const result = runGate(gate);
    assert.equal(result.statusChecks, 30);
    assert.equal(result.deploymentChecks, 30);
    assert.deepEqual(result.manifests, [1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 30]);
    assert.deepEqual(result.sleeps, Array(30).fill("sleep:10"));
    assert.equal(result.status, 1);
    assert.equal(result.output, "");
    assert.match(result.stderr, /Timed out waiting/);
  });

  test(`${name}: exact-SHA attestation may pass on the final attempt, never on an intermediate unchecked response`, () => {
    const result = runGate(gate, { MOCK_MANIFEST_READY_AT: "30" });
    assert.equal(result.status, 0);
    assert.equal(result.statusChecks, 30);
    assert.equal(result.manifests.at(-1), 30);
    assert.equal(result.output, "skip_smoke=false\n");
  });

  test(`${name}: attestation integrity and explicit deployment failures still fail closed`, () => {
    const invalid = runGate(gate, { MOCK_MANIFEST_FAILURE_AT: "4" });
    assert.equal(invalid.status, 1);
    assert.equal(invalid.output, "");
    assert.deepEqual(invalid.manifests, [1, 4]);
    assert.match(invalid.stderr, /attestation failed closed/);
    const failed = runGate(gate, { MOCK_STATUS: "failure" });
    assert.equal(failed.status, 1);
    assert.equal(failed.output, "");
    assert.deepEqual(failed.manifests, []);
  });

  test(`${name}: status or Deployment success bypasses origin probes; ignored builds do not probe at all`, () => {
    for (const overrides of [{ MOCK_STATUS: "success" }, { MOCK_DEPLOYMENT: "0" }]) {
      const result = runGate(gate, overrides);
      assert.equal(result.status, 0);
      assert.equal(result.statusChecks, 1);
      assert.equal(result.output, "skip_smoke=false\n");
      assert.deepEqual(result.manifests, []);
    }
    const ignored = runGate(gate, { EXPECTED_IGNORED: "true" });
    assert.equal(ignored.status, 0);
    assert.equal(ignored.output, "skip_smoke=true\n");
    assert.equal(ignored.statusChecks, 0);
    assert.equal(ignored.deploymentChecks, 0);
    assert.deepEqual(ignored.manifests, []);
  });
}
