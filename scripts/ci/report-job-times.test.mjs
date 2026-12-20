import { describe, expect, it } from "vitest";
import {
  assessFullMainBudgets,
  formatFullMainBudgets,
  formatJobTimingSummary,
  summarizeJobTimings
} from "./report-job-times.mjs";

describe("CI job timing evidence", () => {
  it("calculates concurrent wall time separately from total job time", () => {
    const result = summarizeJobTimings([
      {
        name: "Change Impact",
        conclusion: "success",
        started_at: "2026-10-28T00:00:00Z",
        completed_at: "2026-10-28T00:00:10Z"
      },
      {
        name: "Functional E2E",
        conclusion: "success",
        started_at: "2026-10-28T00:00:05Z",
        completed_at: "2026-10-28T00:00:20Z"
      },
      { name: "Worker", conclusion: "skipped", started_at: null, completed_at: null },
      {
        name: "quality",
        conclusion: "in_progress",
        started_at: "2026-10-28T00:00:22Z",
        completed_at: null
      }
    ]);

    expect(result.measuredJobs).toBe(2);
    expect(result.jobSeconds).toBe(25);
    expect(result.wallSeconds).toBe(20);
    expect(result.entries).toHaveLength(3);
    expect(result.entries[2].seconds).toBeNull();
    const report = formatJobTimingSummary(result, "123");
    expect(report).toMatch(/Measured upstream jobs: 2/);
    expect(report).toMatch(/Sum of job elapsed times \(not billed runner minutes\): 25 s/);
    expect(report).toMatch(/\| Worker \| skipped \| n\/a \|/);
    expect(report).not.toMatch(/\| quality \|/);
  });

  it("rejects missing job metadata instead of inventing numbers", () => {
    expect(() => summarizeJobTimings([])).toThrow(/no workflow jobs/);
    const result = summarizeJobTimings([{ name: "Build", started_at: "bad", completed_at: "bad" }]);
    expect(result.wallSeconds).toBeNull();
    expect(result.jobSeconds).toBe(0);
  });

  it("reports measured E2E setup and execution steps independently of job elapsed time", () => {
    const result = summarizeJobTimings([
      {
        name: "Functional E2E",
        conclusion: "success",
        started_at: "2026-10-28T00:00:00Z",
        completed_at: "2026-10-28T00:00:20Z",
        steps: [
          {
            name: "Run ./.github/actions/setup-project",
            conclusion: "success",
            started_at: "2026-10-28T00:00:01Z",
            completed_at: "2026-10-28T00:00:04Z"
          },
          {
            name: "Run pnpm exec playwright install --with-deps chromium",
            conclusion: "success",
            started_at: "2026-10-28T00:00:04Z",
            completed_at: "2026-10-28T00:00:09Z"
          },
          {
            name: "Run changed Playwright specs when safe, or full Functional E2E",
            conclusion: "success",
            started_at: "2026-10-28T00:00:09Z",
            completed_at: "2026-10-28T00:00:20Z"
          },
          {
            name: "Complete job",
            conclusion: "success",
            started_at: "2026-10-28T00:00:20Z",
            completed_at: "2026-10-28T00:00:20Z"
          }
        ]
      }
    ]);
    expect(result.jobSeconds).toBe(20);
    expect(result.stepEntries.map((entry) => entry.seconds)).toEqual([3, 5, 11]);
    expect(formatJobTimingSummary(result, "42")).toContain(
      "| Functional E2E | Run pnpm exec playwright install --with-deps chromium | success | 5 s |"
    );
    expect(result.stepEntries).toHaveLength(3);
  });

  it("does not invent step durations for skipped or uncompleted steps", () => {
    const result = summarizeJobTimings([
      {
        name: "Governance",
        conclusion: "success",
        steps: [
          {
            name: "Run pnpm perf:check",
            conclusion: "skipped",
            started_at: "2026-10-28T00:00:00Z",
            completed_at: "2026-10-28T00:00:01Z"
          }
        ]
      }
    ]);
    expect(result.stepEntries).toHaveLength(1);
    expect(result.stepEntries[0].seconds).toBeNull();
    expect(formatJobTimingSummary(result, "42")).toContain("| Governance | Run pnpm perf:check | skipped | n/a |");
  });

  it("escapes untrusted markdown from job names", () => {
    const result = summarizeJobTimings([{ name: "Bad|name\n<script><SCRIPT>", conclusion: "failure" }]);
    const summary = formatJobTimingSummary(result, "123");
    expect(summary).not.toContain("<script>");
    expect(summary).not.toContain("<SCRIPT>");
    expect(summary).not.toContain("Bad|name");
  });
});

it("excludes timestamped skipped jobs and measures shadow overhead and critical test steps", () => {
  const time = { started_at: "2026-10-28T00:00:00Z", completed_at: "2026-10-28T00:00:02Z" };
  const result = summarizeJobTimings([
    { name: "Worker", conclusion: "skipped", ...time },
    {
      name: "Unit Tests",
      conclusion: "success",
      ...time,
      steps: [
        { name: "Observe test dependency graph (shadow only, execution unchanged)", conclusion: "success", ...time },
        { name: "Enforce critical coverage thresholds", conclusion: "success", ...time }
      ]
    },
    {
      name: "Integration Tests",
      conclusion: "success",
      ...time,
      steps: [{ name: "Run pnpm test:integration", conclusion: "success", ...time }]
    }
  ]);
  expect(result.measuredJobs).toBe(2);
  expect(result.jobSeconds).toBe(4);
  expect(result.entries[0].seconds).toBeNull();
  expect(result.stepEntries.map((entry) => entry.seconds)).toEqual([2, 2, 2]);
});

const fullMain = {
  event: "push",
  ref: "refs/heads/main",
  attempt: "1",
  plan: {
    version: 1,
    mode: "full",
    requiredLanes: [
      "dependencies",
      "static-quality",
      "unit",
      "integration",
      "build",
      "governance",
      "worker",
      "functional"
    ],
    skippedLanes: []
  }
};

function budgetFixture(unit = 110, integration = 12, e2e = 270) {
  const timedJob = (name, step, elapsed) => ({
    name,
    conclusion: "success",
    steps: [
      {
        name: step,
        conclusion: "success",
        started_at: "2026-12-20T03:00:00Z",
        completed_at: new Date(Date.parse("2026-12-20T03:00:00Z") + elapsed * 1000).toISOString()
      }
    ]
  });
  return [
    timedJob("Unit Tests", "Run changed unit test files when safe, or the full unit suite", unit),
    timedJob("Integration Tests", "Run pnpm test:integration", integration),
    timedJob("Functional E2E", "Run changed Playwright specs when safe, or full Functional E2E", e2e)
  ];
}

describe("full main performance regression signal", () => {
  it("recognizes baseline-like durations and treats exact budgets as within budget", () => {
    expect(assessFullMainBudgets(summarizeJobTimings(budgetFixture()), fullMain).status).toBe("within-budget");
    expect(assessFullMainBudgets(summarizeJobTimings(budgetFixture(180, 30, 390)), fullMain).status).toBe(
      "within-budget"
    );
  });

  it("flags independent overruns without changing quality verdict", () => {
    const report = assessFullMainBudgets(summarizeJobTimings(budgetFixture(181, 31, 391)), fullMain);
    expect(report.status).toBe("review");
    expect(report.checks.map((check) => check.status)).toEqual(["review", "review", "review"]);
    expect(formatFullMainBudgets(report)).toContain("| Unit Tests | 181 s | 180 s | review |");
  });

  it.each([
    { event: "pull_request" },
    { ref: "refs/heads/develop" },
    { attempt: "2" },
    { attempt: undefined },
    { plan: null },
    { plan: { ...fullMain.plan, mode: "affected" } },
    { plan: { ...fullMain.plan, skippedLanes: ["functional"] } },
    { plan: { ...fullMain.plan, requiredLanes: ["unit"] } }
  ])("does not compare non-equivalent runs: %j", (override) => {
    expect(
      assessFullMainBudgets(summarizeJobTimings(budgetFixture(200, 40, 500)), {
        ...fullMain,
        ...override
      })
    ).toEqual({ status: "not-comparable", checks: [] });
  });

  it("reports missing, failed, skipped, or duplicate measurements as unknown", () => {
    const jobs = budgetFixture();
    jobs[0].steps[0].conclusion = "skipped";
    jobs[1].conclusion = "failure";
    jobs[2].steps.push({ ...jobs[2].steps[0] });
    const report = assessFullMainBudgets(summarizeJobTimings(jobs), fullMain);
    expect(report.status).toBe("incomplete");
    expect(report.checks.map((check) => check.seconds)).toEqual([null, null, null]);
    expect(formatFullMainBudgets(report)).toContain("| Integration Tests | n/a | 30 s | unknown |");
    const missing = assessFullMainBudgets(summarizeJobTimings(budgetFixture().slice(0, 2)), fullMain);
    expect(missing.status).toBe("incomplete");
  });
});
