import { describe, expect, it, vi } from "vitest";
import {
  aggregateD1AnalyticsGroups,
  assertD1OperationBudget,
  buildD1UsageReport,
  classifyUsageRatio,
  fetchD1Analytics,
  formatD1UsageMarkdown
} from "../../scripts/check-production-d1-usage.mjs";

const sampleGroups = [
  {
    dimensions: { date: "2026-08-29", databaseId: "db-a" },
    sum: { rowsRead: 1_500_000, rowsWritten: 30_000, readQueries: 120, writeQueries: 80 }
  },
  {
    dimensions: { date: "2026-08-29", databaseId: "db-b" },
    sum: { rowsRead: 2_000_000, rowsWritten: 45_000, readQueries: 90, writeQueries: 70 }
  },
  {
    dimensions: { date: "2026-08-28", databaseId: "db-a" },
    sum: { rowsRead: 900_000, rowsWritten: 10_000, readQueries: 75, writeQueries: 25 }
  }
];

describe("production D1 usage guard", () => {
  it("classifies the configured utilization bands", () => {
    expect(classifyUsageRatio(0.49)).toBe("healthy");
    expect(classifyUsageRatio(0.5)).toBe("info");
    expect(classifyUsageRatio(0.7)).toBe("warning");
    expect(classifyUsageRatio(0.85)).toBe("critical");
  });

  it("aggregates account usage by UTC date and database", () => {
    const aggregated = aggregateD1AnalyticsGroups(sampleGroups);

    expect(aggregated.daily).toEqual([
      {
        date: "2026-08-28",
        rowsRead: 900_000,
        rowsWritten: 10_000,
        readQueries: 75,
        writeQueries: 25
      },
      {
        date: "2026-08-29",
        rowsRead: 3_500_000,
        rowsWritten: 75_000,
        readQueries: 210,
        writeQueries: 150
      }
    ]);
    expect(aggregated.databases).toEqual([
      {
        databaseId: "db-b",
        rowsRead: 2_000_000,
        rowsWritten: 45_000,
        readQueries: 90,
        writeQueries: 70
      },
      {
        databaseId: "db-a",
        rowsRead: 2_400_000,
        rowsWritten: 40_000,
        readQueries: 195,
        writeQueries: 105
      }
    ]);
  });

  it("reports the highest current-day severity across reads and writes", () => {
    const report = buildD1UsageReport({
      groups: sampleGroups,
      now: new Date("2026-08-29T10:00:00.000Z")
    });

    expect(report.current.rowsReadRatio).toBe(0.7);
    expect(report.current.rowsWrittenRatio).toBe(0.75);
    expect(report.severity).toBe("warning");
    expect(formatD1UsageMarkdown(report)).toContain("Rows written utilization: **75.0%**");
  });

  it("reserves the warning-band headroom for planned operations and rejects unbounded estimates", () => {
    const report = buildD1UsageReport({
      groups: sampleGroups,
      now: new Date("2026-08-28T10:00:00.000Z")
    });
    expect(assertD1OperationBudget(report, 100_000, 1000)).toMatchObject({ readRatio: 0.2, writeRatio: 0.11 });
    expect(() => assertD1OperationBudget(report, 2_600_000, 0)).toThrow("budget refused");
    expect(() => assertD1OperationBudget(report, 0, 65_000)).toThrow("budget refused");
    expect(() => assertD1OperationBudget(report, undefined, 0)).toThrow("Both D1 operation estimates");
    expect(() => assertD1OperationBudget(report, 0, -1)).toThrow("Both D1 operation estimates");
    expect(() => assertD1OperationBudget(report, " ", 0)).toThrow("Both D1 operation estimates");
    const unavailable = buildD1UsageReport({ groups: [], now: new Date("2026-08-28T10:00:00.000Z") });
    expect(() => assertD1OperationBudget(unavailable, 100, 100)).toThrow("analytics are not available");
  });

  it("fails closed when thresholds are invalid", () => {
    expect(() =>
      buildD1UsageReport({
        groups: [],
        thresholds: { info: 0.7, warning: 0.6, critical: 0.85 }
      })
    ).toThrow("usage thresholds must be ordered");
  });

  it("queries Cloudflare GraphQL with the analytics bearer token", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      expect(init.headers.Authorization).toBe("Bearer analytics-token");
      const body = JSON.parse(init.body);
      expect(body.variables).toEqual({
        accountTag: "account-id",
        start: "2026-08-16",
        endExclusive: "2026-08-30"
      });
      return new globalThis.Response(
        JSON.stringify({
          data: {
            viewer: {
              accounts: [{ d1AnalyticsAdaptiveGroups: sampleGroups }]
            }
          }
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    await expect(
      fetchD1Analytics({
        accountId: "account-id",
        token: "analytics-token",
        start: "2026-08-16",
        endExclusive: "2026-08-30",
        fetchImpl
      })
    ).resolves.toEqual(sampleGroups);
  });
});
