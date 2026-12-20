import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { formatWorkflowHistorySummary, readWorkflowHistory } from "./history-trends.mjs";

const OBSERVED_STEPS = new Map([
  [
    "Unit Tests",
    new Set([
      "Observe test dependency graph (shadow only, execution unchanged)",
      "Run changed unit test files when safe, or the full unit suite",
      "Enforce critical coverage thresholds"
    ])
  ],
  [
    "Integration Tests",
    new Set(["Observe test dependency graph (shadow only, execution unchanged)", "Run pnpm test:integration"])
  ],
  [
    "Functional E2E",
    new Set([
      "Observe test dependency graph (shadow only, execution unchanged)",
      "Run ./.github/actions/setup-project",
      "Validate production Playwright suite discovery",
      "Run pnpm exec playwright install --with-deps chromium",
      "Run changed Playwright specs when safe, or full Functional E2E"
    ])
  ],
  ["Governance", new Set(["Run pnpm perf:check"])]
]);

// Initial warning budgets, intentionally generous: Main run 50576165180
// executed 389 Unit files (106.01 s), all 3 Integration files (10.52 s),
// and 193 Functional E2E cases (4.4 min). Step elapsed includes wrapper
// overhead; these are review thresholds, not statistical SLAs.
const FULL_MAIN_BUDGETS = [
  { job: "Unit Tests", step: "Run changed unit test files when safe, or the full unit suite", limit: 180 },
  { job: "Integration Tests", step: "Run pnpm test:integration", limit: 30 },
  { job: "Functional E2E", step: "Run changed Playwright specs when safe, or full Functional E2E", limit: 390 }
];
const FULL_LANES = [
  "dependencies",
  "static-quality",
  "unit",
  "integration",
  "build",
  "governance",
  "worker",
  "functional"
];

export function assessFullMainBudgets(result, { plan, event, ref, attempt }) {
  // Do not mix selected, reused, PR diagnostics, retries or unknown scope.
  // Main selectors deliberately execute the full commands when required.
  if (
    event !== "push" ||
    ref !== "refs/heads/main" ||
    attempt !== "1" ||
    plan?.version !== 1 ||
    plan.mode !== "full" ||
    !Array.isArray(plan.requiredLanes) ||
    plan.requiredLanes.length !== FULL_LANES.length ||
    !FULL_LANES.every((lane) => plan.requiredLanes.includes(lane)) ||
    !Array.isArray(plan.skippedLanes) ||
    plan.skippedLanes.length !== 0
  ) {
    return { status: "not-comparable", checks: [] };
  }
  const checks = FULL_MAIN_BUDGETS.map(({ job, step, limit }) => {
    const jobs = result.entries.filter((entry) => entry.name === job);
    const steps = result.stepEntries.filter((entry) => entry.job === job && entry.step === step);
    const seconds =
      jobs.length === 1 &&
      jobs[0].conclusion === "success" &&
      steps.length === 1 &&
      steps[0].conclusion === "success" &&
      Number.isFinite(steps[0].seconds) &&
      steps[0].seconds > 0
        ? steps[0].seconds
        : null;
    return { job, limit, seconds, status: seconds === null ? "unknown" : seconds > limit ? "review" : "within-budget" };
  });
  return {
    status: checks.some((check) => check.status === "review")
      ? "review"
      : checks.some((check) => check.status === "unknown")
        ? "incomplete"
        : "within-budget",
    checks
  };
}

export function formatFullMainBudgets(result) {
  const lines = [
    "### Full main test duration regression signal",
    "",
    "First-attempt full main pushes only; selected, reused and PR runs are not compared.",
    "Baseline: [main run 50576165180](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/50576165180). Initial absolute warning budgets include step overhead.",
    "Review signal only; never changes required lanes or overrides quality.",
    "",
    "Status: " + result.status
  ];
  if (result.checks.length) {
    lines.push("", "| Test job | Step elapsed | Review above | Signal |", "| --- | ---: | ---: | --- |");
    for (const check of result.checks) {
      lines.push(
        `| ${check.job} | ${check.seconds === null ? "n/a" : check.seconds + " s"} | ${check.limit} s | ${check.status} |`
      );
    }
  }
  return lines.join("\n") + "\n";
}

function safeLabel(value) {
  return String(value ?? "unnamed")
    .replace(/[\r\n|<>`]/g, " ")
    .slice(0, 120);
}

export function summarizeJobTimings(jobs) {
  if (!Array.isArray(jobs) || jobs.length === 0) {
    throw new Error("GitHub returned no workflow jobs");
  }

  const entries = jobs
    .filter((job) => job.name !== "quality")
    .map((job) => {
      const start = Date.parse(job.started_at ?? "");
      const end = Date.parse(job.completed_at ?? "");
      const timed = job.conclusion !== "skipped" && Number.isFinite(start) && Number.isFinite(end) && end >= start;
      return {
        name: safeLabel(job.name).slice(0, 80),
        conclusion: String(job.conclusion ?? job.status ?? "unknown"),
        seconds: timed ? Math.ceil((end - start) / 1000) : null,
        start: timed ? start : null,
        end: timed ? end : null
      };
    });

  const stepEntries = jobs.flatMap((job) => {
    const observed = OBSERVED_STEPS.get(job.name);
    if (!observed || !Array.isArray(job.steps)) return [];
    return job.steps
      .filter((step) => observed.has(step.name))
      .map((step) => {
        const start = Date.parse(step.started_at ?? "");
        const end = Date.parse(step.completed_at ?? "");
        const timed = step.conclusion !== "skipped" && Number.isFinite(start) && Number.isFinite(end) && end >= start;
        return {
          job: safeLabel(job.name),
          step: safeLabel(step.name),
          conclusion: safeLabel(step.conclusion ?? step.status ?? "unknown"),
          seconds: timed ? Math.ceil((end - start) / 1000) : null
        };
      });
  });

  const measured = entries.filter((entry) => entry.seconds !== null);
  const earliest = measured.length > 0 ? Math.min(...measured.map((entry) => entry.start)) : null;
  const latest = measured.length > 0 ? Math.max(...measured.map((entry) => entry.end)) : null;

  return {
    entries,
    stepEntries,
    jobSeconds: measured.reduce((sum, entry) => sum + entry.seconds, 0),
    wallSeconds: earliest === null ? null : Math.ceil((latest - earliest) / 1000),
    measuredJobs: measured.length
  };
}

export function formatJobTimingSummary(result, runId) {
  const lines = [
    "### RCAT CI job timing evidence",
    "",
    `- Run: ${String(runId)}`,
    `- Measured upstream jobs: ${result.measuredJobs}`,
    `- Elapsed wall clock (first upstream start to last finish): ${result.wallSeconds ?? "unknown"} s`,
    `- Sum of job elapsed times (not billed runner minutes): ${result.jobSeconds} s`,
    "",
    "| Job | Result | Elapsed |",
    "| --- | --- | ---: |"
  ];

  for (const entry of result.entries) {
    const time = entry.seconds === null ? "n/a" : `${entry.seconds} s`;
    lines.push(`| ${entry.name} | ${entry.conclusion} | ${time} |`);
  }

  if (result.stepEntries?.length > 0) {
    lines.push(
      "",
      "#### Observed setup and test steps (GitHub Actions step elapsed time)",
      "",
      "| Job | Step | Result | Elapsed |",
      "| --- | --- | --- | ---: |"
    );
    for (const step of result.stepEntries) {
      const time = step.seconds === null ? "n/a" : `${step.seconds} s`;
      lines.push(`| ${step.job} | ${step.step} | ${step.conclusion} | ${time} |`);
    }
    lines.push("", "Step elapsed durations do not represent billed runner minutes or guaranteed cache savings.");
  }

  lines.push("", "Skipped and uncompleted jobs are not assigned invented runtimes.");
  return lines.join("\n") + "\n";
}

async function main() {
  const repository = process.env.GITHUB_REPOSITORY ?? "";
  const runId = process.env.GITHUB_RUN_ID ?? "";
  const token = process.env.GITHUB_TOKEN ?? "";
  const summaryFile = process.env.GITHUB_STEP_SUMMARY ?? "";

  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) || !/^\d+$/.test(runId)) {
    throw new Error("Untrusted or unavailable GitHub run coordinates");
  }
  if (!token || !summaryFile) {
    throw new Error("GitHub token or summary file unavailable");
  }

  const url = `https://api.github.com/repos/${repository}/actions/runs/${runId}/jobs?per_page=100`;
  const response = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28"
    },
    signal: AbortSignal.timeout(10000)
  });

  if (!response.ok) {
    throw new Error(`GitHub Actions jobs read failed (HTTP ${response.status})`);
  }

  const payload = await response.json();
  if (payload.total_count > 100) {
    throw new Error("Job list is paginated; refuse to publish incomplete metrics");
  }

  const result = summarizeJobTimings(payload.jobs);
  appendFileSync(summaryFile, formatJobTimingSummary(result, runId));
  console.log(
    "RCAT CI job timings recorded:",
    JSON.stringify({
      measuredJobs: result.measuredJobs,
      jobSeconds: result.jobSeconds,
      wallSeconds: result.wallSeconds
    })
  );

  let plan;
  try {
    plan = JSON.parse(process.env.CI_PLAN ?? "null");
  } catch {
    plan = null;
  }
  const budgets = assessFullMainBudgets(result, {
    plan,
    event: process.env.GITHUB_EVENT_NAME,
    ref: process.env.GITHUB_REF,
    attempt: process.env.GITHUB_RUN_ATTEMPT
  });
  appendFileSync(summaryFile, formatFullMainBudgets(budgets));
  console.log("RCAT CI full main regression signal:", JSON.stringify(budgets));
  for (const check of budgets.checks) {
    if (check.status === "review") {
      console.log(`::warning::RCAT CI ${check.job} test step took ${check.seconds}s (review budget ${check.limit}s)`);
    }
  }

  // Historical comparisons are optional telemetry; a GitHub API error must not
  // turn a passing/failing required quality gate into an unrelated verdict.
  try {
    const trends = await readWorkflowHistory(repository, token, runId);
    appendFileSync(summaryFile, formatWorkflowHistorySummary(trends));
    console.log("RCAT CI lifecycle cohorts recorded:", JSON.stringify(trends));
  } catch (error) {
    console.warn("Non-blocking CI history telemetry:", error instanceof Error ? error.message : String(error));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("Non-blocking CI timing telemetry:", error instanceof Error ? error.message : String(error));
    // Optional telemetry cannot override the required quality gate.
  });
}
