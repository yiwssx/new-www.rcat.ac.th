// @vitest-environment node

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const workflowDir = join(process.cwd(), ".github", "workflows");
const workflowFiles = readdirSync(workflowDir)
  .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
  .sort();
const readWorkflow = (name: string) => readFileSync(join(workflowDir, name), "utf8");

const expectedWorkflows = [
  "apps-script-production-release.yml",
  "apps-script-production-rollback.yml",
  "ci.yml",
  "cloudflare-web-failover-check.yml",
  "cloudflare-web-parity-candidate.yml",
  "cloudflare-web-standby.yml",
  "dependency-status-sync.yml",
  "facebook-import-secrets.yml",
  "image-production-worker.yml",
  "maintenance-recovery.yml",
  "production-data-operations.yml",
  "production-verification.yml",
  "security-audit-preflight.yml",
  "ubuntu26-compatibility-canary.yml",
  "worker-production-rollback.yml",
  "worker-production.yml"
].sort();

describe("workflow inventory governance", () => {
  it("keeps the active workflow surface intentionally bounded", () => {
    expect(workflowFiles).toEqual(expectedWorkflows);
    expect(workflowFiles).toHaveLength(16);
  });

  it("permits only trusted successful main CI Candidate refresh and protected exact-SHA manual operations", () => {
    // One existing release workflow; only Candidate refresh is automatic.
    const candidate = readWorkflow("cloudflare-web-parity-candidate.yml");
    const triggerBlock = candidate.match(/^on:\n([\s\S]*?)\npermissions:/m)?.[1] ?? "";
    expect(triggerBlock.match(/^ {2}[a-z_]+:\s*$/gm)).toEqual(["  workflow_run:", "  workflow_dispatch:"]);
    expect(candidate).toContain("permissions:\n  contents: read");
    expect(candidate).toContain("github.ref == 'refs/heads/main'");
    expect(triggerBlock).toContain('workflows: ["CI"]');
    expect(triggerBlock).toContain("types: [completed]");
    expect(triggerBlock).toContain("branches: [main]");
    expect(candidate).toContain("github.event.workflow_run.event == 'push'");
    expect(candidate).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(candidate).toContain("github.event.workflow_run.head_branch == 'main'");
    expect(candidate).toContain("github.event.workflow_run.head_repository.full_name == github.repository");
    expect(candidate).toContain("github.event.workflow_run.head_sha == github.sha");
    expect(candidate).toContain("environment: cloudflare-web-standby");
    expect(candidate).toContain("group: rcat-cloudflare-web-standby");
    expect(candidate).toContain('test "$CONFIRMATION" = "DEPLOY_PRIVATE_PARITY_ONLY"');
    expect(candidate).toContain('test "$EXPECTED_SHA" = "$GITHUB_SHA"');
    expect(candidate).toContain("persist-credentials: false");
    expect(candidate).not.toMatch(
      /continue-on-error:|wrangler\s+(?:d1|delete)|clasp\s+(?:push|deploy)|vercel\s+--prod/
    );
    const [build = "", provision = ""] = candidate.split(
      "      - name: Provision two new private Workers only and read back provider settings"
    );
    expect(build).not.toContain("secrets.");
    expect(build).toContain("ssr-workerd.node-check.mjs");
    expect(provision).toContain("private-release.mjs prepare");
    expect(provision).toContain("private-release.mjs verify");
    const deployTargets = [...candidate.matchAll(/pnpm exec wrangler deploy --config (\S+)/g)].map((match) => match[1]);
    expect(deployTargets).toEqual([
      "cloudflare/web-parity/wrangler.candidate.json",
      "cloudflare/web-parity/wrangler.controlled-gateway.json",
      "cloudflare/web-parity/wrangler.candidate.json",
      "cloudflare/web-parity/wrangler.controlled-gateway.json"
    ]);
    expect(build.match(/--dry-run/g)).toHaveLength(2);
    expect(provision.match(/--secrets-file/g)).toHaveLength(2);
    const [release = "", fieldAndLive = ""] = provision.split(
      "      - name: Verify private field harness without provider secrets"
    );
    const [field = "", live = ""] = fieldAndLive.split(
      "      - name: Verify live gateway release guards without provider secrets"
    );
    expect(release).toContain("if: inputs.confirmation == 'DEPLOY_PRIVATE_PARITY_ONLY'");
    expect(field).toContain("if: inputs.confirmation == 'VERIFY_PRIVATE_PARITY_READ_ONLY'");
    expect(field).toContain("private-field.node-check.mjs");
    expect(field).toContain("private-field.mjs");
    expect(field).not.toMatch(
      /wrangler\s+(?:deploy|delete|d1)|CMS_AUTH_PROXY_SECRET|GOOGLE_APPS_SCRIPT_URL|APPS_SCRIPT_BRIDGE_TOKEN|COMPLAINT_API_URI/
    );
    expect(field).toContain("PRIVATE_FIELD_GATE=PASS");
    const [liveGuard = "", releaseAndRefresh = ""] = live.split(
      "      - name: Apply explicitly approved live gateway version and verify rollback"
    );
    const [liveRelease = "", refresh = ""] = releaseAndRefresh.split(
      "      - name: Refresh only the existing approved private Candidate and verify rollback"
    );
    expect(refresh).toContain(
      "if: github.event_name == 'workflow_run' || inputs.confirmation == 'REFRESH_PRIVATE_PARITY_CANDIDATE'"
    );
    expect(refresh).toContain("EXPECTED_CANDIDATE_VERSION:");
    expect(refresh).toContain("EXPECTED_GATEWAY_VERSION:");
    expect(refresh).toContain("candidate-refresh.mjs");
    expect(refresh).toContain("CANDIDATE_REFRESH=PASS;");
    expect(refresh).not.toMatch(
      /wrangler\s+(?:deploy|triggers|d1|delete)|CMS_AUTH_PROXY_SECRET|GOOGLE_APPS_SCRIPT_URL|APPS_SCRIPT_BRIDGE_TOKEN|COMPLAINT_API_URI/
    );
    expect(build).toContain("inputs.confirmation == 'REFRESH_PRIVATE_PARITY_CANDIDATE'");
    expect(build).toContain("candidate-refresh.node-check.mjs");
    expect(liveGuard).toContain("live-gateway-release.node-check.mjs");
    expect(liveGuard).toContain(
      "wrangler versions upload --config cloudflare/web-parity/wrangler.live-gateway.json --dry-run"
    );
    expect(liveGuard).not.toContain("secrets.");
    expect(liveRelease).toContain("ACTIVATE_CONTROLLED_GATEWAY_PRIMARY");
    expect(liveRelease).toContain("LIVE_CONTROLLED_GATEWAY_ABA");
    expect(liveRelease).toContain("ACTIVATE_AUTOMATIC_PUBLIC_FAILOVER");
    expect(liveGuard).toContain("inputs.confirmation == 'REFRESH_CONTROLLED_GATEWAY_AUTO'");
    expect(liveRelease).toContain("inputs.confirmation == 'REFRESH_CONTROLLED_GATEWAY_AUTO'");
    expect(liveRelease).toContain("inputs.confirmation == 'REFRESH_CONTROLLED_GATEWAY_AUTO_OUTAGE'");
    expect(candidate).toContain("REFRESH_CONTROLLED_GATEWAY_PRIMARY|REFRESH_CONTROLLED_GATEWAY_AUTO|");
    expect(liveRelease).toContain("EXPECTED_GATEWAY_VERSION:");
    expect(liveRelease).toContain("EXPECTED_CANDIDATE_VERSION:");
    expect(liveRelease).toContain("run: node cloudflare/web-parity/live-gateway-release.mjs");
    expect(liveRelease).not.toMatch(
      /wrangler\s+(?:deploy|triggers|d1|delete)|CMS_AUTH_PROXY_SECRET|GOOGLE_APPS_SCRIPT_URL|APPS_SCRIPT_BRIDGE_TOKEN|COMPLAINT_API_URI/
    );
  });

  it("allows only the explicitly reviewed disabled provisioning and single reviewed post protected test", () => {
    const workflow = readWorkflow("facebook-import-secrets.yml");
    const trigger = workflow.match(/^on:\n([\s\S]*?)\npermissions:/m)?.[1] ?? "";
    expect(trigger.match(/^ {2}[a-z_]+:\s*$/gm)).toEqual(["  workflow_dispatch:"]);
    expect(workflow).toContain("name: Prepare / Facebook Import Secrets");
    expect(workflow).toContain("permissions:\n  contents: read");
    expect(workflow).toContain("group: worker-production-write");
    expect(workflow).toContain("cancel-in-progress: false");
    expect(trigger).toContain("default: preflight");
    expect(trigger).toContain("- provision-disabled");
    expect(trigger).toContain("- verify-disabled");
    expect(trigger).toContain("- publish-one");
    expect(trigger).toContain("- publish-reel");
    expect(trigger).toContain("- verify-existing-reel");
    expect(trigger).toContain("reel_source_digest:");
    expect(trigger).toContain("reel_editorial_review:");
    expect(trigger).toContain("- graph-probe");
    expect(trigger).toContain("- discovery");
    expect(trigger).toContain("- reels-probe");
    expect(trigger).toContain("- shared-probe");
    expect(trigger).toContain("- rotate-graph");
    expect(trigger).toContain("- diagnose");
    expect(trigger).toContain("- verify-existing");
    expect(trigger).toContain("post_id:");
    expect(trigger).toContain("category:");
    expect(workflow.match(/github\.ref == 'refs\/heads\/main'/g)).toHaveLength(11);
    expect(workflow.match(/persist-credentials: false/g)).toHaveLength(11);
    expect(workflow.match(/test "\$GITHUB_SHA" = "\$EXPECTED_SHA"/g)).toHaveLength(11);
    expect(workflow.match(/git ls-remote --exit-code origin refs\/heads\/main/g)).toHaveLength(11);
    const [mediaPreflight = "", remaining = ""] = workflow.split("\n  graph:\n");
    const [graph = "", mediaAndTests = ""] = remaining.split("\n  media:\n");
    const [media = "", testJobs = ""] = mediaAndTests.split("\n  verify-disabled:\n");
    const [disabled = "", publishAndProbe = ""] = testJobs.split("\n  publish-one:\n");
    const [publish = "", probeAndRotate = ""] = publishAndProbe.split("\n  graph-probe:\n");
    const [probe = "", rotateAndDiagnose = ""] = probeAndRotate.split("\n  rotate-graph:\n");
    const [rotate = "", diagnoseAndExisting = ""] = rotateAndDiagnose.split("\n  diagnose:\n");
    const [diagnose = "", tail = ""] = diagnoseAndExisting.split("\n  verify-existing:\n");
    const [existing = "", discoveryAndShared = ""] = tail.split("\n  discovery:\n");
    const [discovery = "", shared = ""] = discoveryAndShared.split("\n  shared-probe:\n");
    expect(shared).toContain("github.ref == 'refs/heads/main' && inputs.operation == 'shared-probe'");
    expect(shared).toContain("name: production\n      deployment: false");
    expect(shared.match(/secrets\.[A-Z0-9_]+/g)).toEqual(["secrets.FACEBOOK_IMPORT_GRAPH_TOKEN"]);
    expect(shared).toContain("run: node scripts/facebook/shared-read-probe.mjs");
    expect(shared).not.toMatch(
      /publish-one|publish-reel|verify-publish-post|rotate-graph|provision-automation|inputs\.(post_id|category|reel_source_digest|reel_editorial_review)/
    );
    expect(discovery).toContain(
      "github.ref == 'refs/heads/main' && (inputs.operation == 'discovery' || inputs.operation == 'reels-probe')"
    );
    expect(discovery).toContain("name: production\n      deployment: false");
    expect(discovery).toContain("git ls-remote --exit-code origin refs/heads/main");
    const [snapshot, graphReads] = discovery.split("run: node scripts/facebook/discovery-snapshot.mjs");
    expect(snapshot.match(/secrets\.[A-Z0-9_]+/g)).toEqual([
      "secrets.CLOUDFLARE_ACCOUNT_ID",
      "secrets.RCAT_PRODUCTION_D1_DATABASE_ID",
      "secrets.CLOUDFLARE_D1_READ_TOKEN"
    ]);
    expect(graphReads.match(/secrets\.[A-Z0-9_]+/g)).toEqual(["secrets.FACEBOOK_IMPORT_GRAPH_TOKEN"]);
    expect(graphReads).toContain("run: node scripts/facebook/page-discovery.mjs");
    expect(discovery).not.toMatch(
      /publish-one|publish-reel|verify-publish-post|rotate-graph|provision-automation|inputs\.(post_id|category|reel_source_digest|reel_editorial_review)/
    );
    expect(mediaPreflight).toContain("environment: cloudflare-web-standby");
    expect(mediaPreflight).toContain("inputs.operation == 'preflight' || inputs.operation == 'provision-disabled'");
    expect(mediaPreflight).toContain("provision-automation-secrets.mjs media-preflight");
    expect(mediaPreflight).not.toContain("secrets.FACEBOOK_IMPORT_GRAPH_TOKEN");
    expect(graph).toContain("needs: media-preflight");
    expect(graph).toContain("environment: production");
    expect(graph).toContain("secrets.FACEBOOK_IMPORT_GRAPH_TOKEN");
    expect(graph).toContain("secrets.FACEBOOK_IMPORT_AUTOMATION_TOKEN");
    expect(graph).not.toContain("secrets.META_PAGE_ACCESS_TOKEN");
    expect(graph).not.toContain("secrets.APPS_SCRIPT_BRIDGE_TOKEN");
    expect(graph).toContain("provision-automation-secrets.mjs graph");
    expect(media).toContain("needs: graph");
    expect(media).toContain("inputs.operation == 'provision-disabled'");
    expect(media).toContain("environment: cloudflare-web-standby");
    expect(media).toContain("secrets.GOOGLE_APPS_SCRIPT_URL");
    expect(media).toContain("secrets.APPS_SCRIPT_BRIDGE_TOKEN");
    expect(media).toContain("provision-automation-secrets.mjs media");
    expect(media).not.toContain("secrets.FACEBOOK_IMPORT_GRAPH_TOKEN");
    expect(disabled).toContain("inputs.operation == 'verify-disabled'");
    expect(disabled).toContain("environment: production");
    expect(disabled).toContain("secrets.FACEBOOK_IMPORT_ACCESS_CLIENT_ID");
    expect(disabled).toContain("secrets.FACEBOOK_IMPORT_ACCESS_CLIENT_SECRET");
    expect(disabled).not.toContain("secrets.FACEBOOK_IMPORT_AUTOMATION_TOKEN");
    expect(disabled).not.toContain("secrets.FACEBOOK_IMPORT_GRAPH_TOKEN");
    expect(publish).toContain("inputs.operation == 'publish-one' || inputs.operation == 'publish-reel'");
    expect(publish).toContain("FACEBOOK_IMPORT_REEL_SOURCE_DIGEST: ${{ inputs.reel_source_digest }}");
    expect(publish).toContain("FACEBOOK_IMPORT_REEL_EDITORIAL_REVIEW: ${{ inputs.reel_editorial_review }}");
    expect(publish).toContain("environment: production");
    expect(publish).toContain("FACEBOOK_IMPORT_POST_ID: ${{ inputs.post_id }}");
    expect(publish).toContain("FACEBOOK_IMPORT_CATEGORY: ${{ inputs.category }}");
    expect(publish).toContain("FACEBOOK_IMPORT_SCOPE: ${{ vars.FACEBOOK_IMPORT_SCOPE }}");
    expect(publish).toContain("FACEBOOK_IMPORT_WORKER_ORIGIN: ${{ vars.FACEBOOK_IMPORT_WORKER_ORIGIN }}");
    expect(publish).toContain("secrets.FACEBOOK_IMPORT_ACCESS_CLIENT_ID");
    expect(publish).toContain("secrets.FACEBOOK_IMPORT_ACCESS_CLIENT_SECRET");
    expect(publish).toContain("secrets.FACEBOOK_IMPORT_AUTOMATION_TOKEN");
    expect(publish).toContain("secrets.FACEBOOK_IMPORT_GRAPH_TOKEN");
    expect(disabled).toContain("verify-publish-post.mjs");
    expect(publish).toContain("verify-publish-post.mjs");
    expect(disabled + publish).not.toMatch(
      /secrets\.(?:CLOUDFLARE_|RCAT_PRODUCTION_D1|GOOGLE_APPS_SCRIPT_URL|APPS_SCRIPT_BRIDGE_TOKEN)/
    );
    expect(probe).toContain("inputs.operation == 'graph-probe'");
    expect(probe).toContain("environment: production");
    expect(probe.match(/secrets\.[A-Z_]+/g)).toEqual(["secrets.FACEBOOK_IMPORT_GRAPH_TOKEN"]);
    expect(probe).toContain("graph-read-probe.mjs");
    expect(probe).toContain("inputs.operation == 'reel-thumbnail-probe'");
    expect(probe).toContain("reel-thumbnail-probe) node scripts/facebook/reel-thumbnail-probe.mjs ;;");
    expect(probe).toContain("*) exit 1 ;;");
    expect(rotate).toContain("inputs.operation == 'rotate-graph'");
    expect(rotate).toContain("environment: production");
    expect(rotate.match(/secrets\.[A-Z0-9_]+/g)).toEqual([
      "secrets.CLOUDFLARE_ACCOUNT_ID",
      "secrets.CLOUDFLARE_API_TOKEN",
      "secrets.RCAT_PRODUCTION_D1_DATABASE_ID",
      "secrets.FACEBOOK_IMPORT_GRAPH_TOKEN"
    ]);
    expect(rotate).toContain("rotate-graph-token.mjs");
    expect(rotate).toContain("EXPECTED_WORKER_VERSION:");
    expect(rotate).toContain("EXPECTED_SCRIPT_ETAG:");
    expect(diagnose).toContain("inputs.operation == 'diagnose'");
    expect(diagnose).toContain("environment: production");
    expect(diagnose.match(/secrets\.[A-Z0-9_]+/g)).toEqual([
      "secrets.FACEBOOK_IMPORT_ACCESS_CLIENT_ID",
      "secrets.FACEBOOK_IMPORT_ACCESS_CLIENT_SECRET",
      "secrets.FACEBOOK_IMPORT_AUTOMATION_TOKEN"
    ]);
    expect(diagnose).toContain("verify-publish-post.mjs");
    expect(diagnose).not.toContain("inputs.post_id");
    expect(diagnose).not.toContain("inputs.category");
    expect(existing).toContain("inputs.operation == 'verify-existing' || inputs.operation == 'verify-existing-reel'");
    expect(existing).toContain("FACEBOOK_IMPORT_REEL_SOURCE_DIGEST: ${{ inputs.reel_source_digest }}");
    expect(existing).not.toContain("inputs.reel_editorial_review");
    expect(existing).toContain("environment: production");
    expect(existing.match(/secrets\.[A-Z0-9_]+/g)).toEqual(["secrets.FACEBOOK_IMPORT_GRAPH_TOKEN"]);
    expect(existing).toContain("verify-publish-post.mjs");
    expect(existing).toContain("inputs.post_id");
    expect(existing).toContain("inputs.category");
    expect(workflow).not.toContain("FACEBOOK_IMPORT_ENABLED");
    expect(workflow).not.toMatch(
      /continue-on-error:|actions\/upload-artifact|outputs:|wrangler\s+(?:deploy|d1|delete)|clasp\s+(?:push|deploy)|vercel\s+--prod/
    );
  });

  it("does not restore retired branch-mutating, phase-specific, or duplicate workflows", () => {
    for (const retired of [
      "format-guard.yml",
      "pr-prettier-autofix.yml",
      "p6b-csp-production-smoke.yml",
      "worker-production-preflight.yml",
      "apps-script-production-preflight.yml",
      "dependency-monitoring.yml",
      "p6b-production-security.yml",
      "p6c-production-reliability.yml",
      "phase-a-production-browser-smoke.yml",
      "phase-c3-authenticated-cms-field.yml",
      "production-observability.yml",
      "production-data-integrity.yml",
      "cms-link-integrity-audit.yml",
      "facebook-metadata-reclassification.yml",
      "d1-recovery-drill.yml",
      "deployment-history-maintenance.yml"
    ]) {
      expect(workflowFiles).not.toContain(retired);
    }
  });

  it("keeps all routine and protected jobs on the moving ubuntu-latest label", () => {
    for (const name of workflowFiles.filter((file) => file !== "ubuntu26-compatibility-canary.yml")) {
      const labels = [...readWorkflow(name).matchAll(/^\s*runs-on:\s*([^\s#]+)/gm)].map((match) => match[1]);
      expect(labels.length, name).toBeGreaterThan(0);
      expect(labels, name).toEqual(Array.from({ length: labels.length }, () => "ubuntu-latest"));
    }
  });

  it("keeps the Ubuntu 26 canary unprivileged and isolated from production", () => {
    // ASVS 15.2.5: keep compatibility execution isolated from production authority.
    const canary = readWorkflow("ubuntu26-compatibility-canary.yml");
    expect(canary).toContain("permissions:\n  contents: read");
    expect(canary).toContain("workflow_dispatch:");
    expect(canary).toContain('      - ".github/workflows/ubuntu26-compatibility-canary.yml"');
    expect(canary.match(/runs-on: ubuntu-26\.04/g)).toHaveLength(3);
    expect(canary.match(/persist-credentials: false/g)).toHaveLength(3);
    expect(canary).not.toMatch(/\b(?:schedule|push|pull_request_target|workflow_run|environment|secrets)\s*:/);
    expect(canary).not.toContain("secrets.");
    expect(canary).not.toContain("continue-on-error:");
    expect(canary).not.toContain("workflow_dispatch --");
    expect(canary).not.toMatch(/wrangler\s+(?:deploy|d1)|clasp\s+(?:push|deploy)|vercel\s+--prod/);
    expect(canary).toContain("pnpm worker:deploy:dry");
    expect(canary).toContain("bash scripts/security-audit/run-preflight.sh standard");
  });

  it("uses clear responsibility-oriented workflow names", () => {
    expect(readWorkflow("ci.yml")).toContain("name: CI");
    expect(readWorkflow("dependency-status-sync.yml")).toContain("name: Dependency Monitor");
    expect(readWorkflow("image-production-worker.yml")).toContain("name: Deploy / Image Production Worker");
    expect(readWorkflow("production-verification.yml")).toContain("name: Production Verification");
    expect(readWorkflow("production-data-operations.yml")).toContain("name: Production Data Operations");
    expect(readWorkflow("maintenance-recovery.yml")).toContain("name: Maintenance & Recovery");
    const auditPreflight = readWorkflow("security-audit-preflight.yml");
    expect(auditPreflight).toContain("name: Security Audit Preflight");
    expect(auditPreflight).toContain("workflow_dispatch:");
    expect(auditPreflight).toContain("permissions:\n  contents: read");
    expect(auditPreflight).not.toContain("pull_request:");
    expect(auditPreflight).not.toContain("  push:");
    expect(readWorkflow("worker-production.yml")).toContain("name: Deploy / Worker");
    expect(readWorkflow("apps-script-production-release.yml")).toContain("name: Deploy / Apps Script");
  });
});
