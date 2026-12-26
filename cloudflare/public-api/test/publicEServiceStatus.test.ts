// @vitest-environment node
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ESERVICE_PROBE_CRON,
  ESERVICE_PROBE_ORIGINS,
  ESERVICE_STATUS_PATH
} from "../../../shared/eserviceReachability";
import worker from "../src/index";
import type { Env } from "../src/env";
import { probeEServiceOrigin, refreshEServiceStatus } from "../src/routes/publicEServiceStatus";

const checkedAt = 1_800_000_000_000;
const onlineOrigin = "https://rms.rcat.ac.th";
const offlineOrigin = "https://pdf.rcat.ac.th";
const databases: DatabaseSync[] = [];
const migration = readFileSync(new NodeURL("../migrations/0023_eservice_reachability.sql", import.meta.url), "utf8");

function createEnv(withMigration = true) {
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  db.exec("CREATE TABLE external_services (href TEXT, enabled INTEGER, sort_order INTEGER)");
  if (withMigration) db.exec(migration);
  const insert = db.prepare("INSERT INTO external_services VALUES (?, ?, ?)");
  insert.run(onlineOrigin + "/login?private=not-forwarded", 1, 0);
  insert.run(offlineOrigin, 1, 1);
  insert.run(onlineOrigin + "/another", 1, 2);
  insert.run("https://www.rcat.ac.th", 1, 3);
  insert.run("https://127.0.0.1/foo", 1, 4);
  insert.run("https://rms.rcat.ac.th.evil.example/", 1, 5);
  insert.run("https://idplan.ovec.go.th", 0, 6);
  const binding = {
    prepare(sql: string) {
      const stmt = db.prepare(sql);
      return {
        async all() {
          return { results: stmt.all() };
        },
        async first() {
          return stmt.get() ?? null;
        },
        bind(...params: SQLInputValue[]) {
          return {
            async run() {
              return stmt.run(...params);
            }
          };
        }
      };
    }
  } as unknown as D1Database;
  return { db, env: { DB: binding } satisfies Env };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const db of databases.splice(0)) db.close();
});

describe("E-Service anonymous reachability snapshot", () => {
  it("uses one anonymous GET to a fixed origin without following redirects or reading the body", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream({ cancel });
    const fetchMock = vi.fn(
      async () => new Response(body, { status: 302, headers: { Location: "https://127.0.0.1/" } })
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await probeEServiceOrigin(onlineOrigin)).toBe("online");
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(onlineOrigin + "/", {
      method: "GET",
      redirect: "manual",
      cache: "no-store",
      signal: expect.any(AbortSignal)
    });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(await probeEServiceOrigin("https://rms.rcat.ac.th.evil.example")).toBe("unknown");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([200, 204, 301, 302, 307, 308, 401, 403, 404, 405, 500, 503])(
    "treats HTTP %i as reached, not a deep health assertion",
    async (status) => {
      const fetchMock = vi.fn(async () => new Response(null, { status }));
      vi.stubGlobal("fetch", fetchMock);
      expect(await probeEServiceOrigin(onlineOrigin)).toBe("online");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  );

  it("accepts a responsive 200 after 17 seconds, without retrying", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      () => new Promise<Response>((resolve) => setTimeout(() => resolve(new Response(null, { status: 200 })), 17_000))
    );
    vi.stubGlobal("fetch", fetchMock);
    const pending = probeEServiceOrigin(onlineOrigin);
    await vi.advanceTimersByTimeAsync(17_000);
    expect(await pending).toBe("online");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("accepts response headers even if body cancellation rejects", async () => {
    const body = new ReadableStream({ cancel: () => Promise.reject(new Error("cleanup failed")) });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(body, { status: 200 }))
    );
    expect(await probeEServiceOrigin(onlineOrigin)).toBe("online");
  });

  it("bounds a single transport timeout and leaves the status unknown", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchMock = vi.fn(
      (_url: string, options: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          options.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    const pending = probeEServiceOrigin(onlineOrigin);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(await pending).toBe("unknown");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("E-Service reachability not confirmed", {
      origin: onlineOrigin,
      result: "timeout"
    });
  });

  it("does not call an ambiguous failed connection an outage", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("network failure"));
    vi.stubGlobal("fetch", fetchMock);
    expect(await probeEServiceOrigin(onlineOrigin)).toBe("unknown");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("E-Service reachability not confirmed", {
      origin: onlineOrigin,
      result: "network_error"
    });
  });

  it.each([502, 504, 520, 521, 522, 523, 524, 525, 526, 530])(
    "keeps proxy HTTP %i neutral rather than guessing origin availability",
    async (status) => {
      const fetchMock = vi.fn(async () => new Response(null, { status }));
      vi.stubGlobal("fetch", fetchMock);
      expect(await probeEServiceOrigin(onlineOrigin)).toBe("unknown");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  );

  it("bounds all 19 reviewed origins to one request each and four parallel probes", async () => {
    expect(ESERVICE_PROBE_ORIGINS).toHaveLength(19);
    expect(ESERVICE_PROBE_ORIGINS).toEqual(
      expect.arrayContaining(["https://radio.rcat.ac.th", "https://pos.rcat.ac.th"])
    );
    const { db, env } = createEnv();
    const insert = db.prepare("INSERT INTO external_services VALUES (?, ?, ?)");
    for (const origin of ESERVICE_PROBE_ORIGINS) insert.run(origin + "/", 1, 20);
    let active = 0;
    let peak = 0;
    const fetchMock = vi.fn(async (url: string) => {
      expect(url).toMatch(/^https:\/\//);
      active++;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active--;
      return new Response(null, { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await refreshEServiceStatus(env, checkedAt);
    expect(fetchMock).toHaveBeenCalledTimes(ESERVICE_PROBE_ORIGINS.length);
    expect(peak).toBeLessThanOrEqual(4);
    expect(new Set(fetchMock.mock.calls.map(([url]) => url))).toEqual(
      new Set(ESERVICE_PROBE_ORIGINS.map((origin) => origin + "/"))
    );
    const response = await worker.fetch(new Request("https://worker.example" + ESERVICE_STATUS_PATH), env);
    expect(await response.json()).toEqual({
      checkedAt,
      statuses: Object.fromEntries(ESERVICE_PROBE_ORIGINS.map((origin) => [origin, "online"]))
    });
  });

  it("runs only enabled reviewed destinations, keeps one durable row, and public GET never probes", async () => {
    const { db, env } = createEnv();
    const fetchMock = vi.fn(
      async (url: string) => new Response(null, { status: url === onlineOrigin + "/" ? 403 : 521 })
    );
    vi.stubGlobal("fetch", fetchMock);
    const scheduled: Promise<unknown>[] = [];
    await worker.scheduled({ cron: ESERVICE_PROBE_CRON, scheduledTime: checkedAt } as ScheduledController, env, {
      waitUntil(promise: Promise<unknown>) {
        scheduled.push(promise);
      }
    } as ExecutionContext);
    await Promise.all(scheduled);
    expect(fetchMock.mock.calls.map(([url]) => url).sort()).toEqual([offlineOrigin + "/", onlineOrigin + "/"].sort());
    const response = await worker.fetch(new Request("https://worker.example" + ESERVICE_STATUS_PATH), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      checkedAt,
      statuses: { [onlineOrigin]: "online", [offlineOrigin]: "unknown" }
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await refreshEServiceStatus(env, checkedAt - 1);
    expect(db.prepare("SELECT count(*) AS count FROM eservice_reachability_snapshot").get()?.count).toEqual(1);
    expect(db.prepare("SELECT checked_at FROM eservice_reachability_snapshot").get()?.checked_at).toEqual(checkedAt);
    const post = await worker.fetch(
      new Request("https://worker.example" + ESERVICE_STATUS_PATH, { method: "POST" }),
      env
    );
    expect(post.status).toBe(405);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("fails to unknown before the first snapshot or migration rather than reporting a false outage", async () => {
    vi.stubGlobal("fetch", vi.fn());
    for (const withMigration of [true, false]) {
      const { env } = createEnv(withMigration);
      const response = await worker.fetch(new Request("https://worker.example" + ESERVICE_STATUS_PATH), env);
      expect(await response.json()).toEqual({ checkedAt: 0, statuses: {} });
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});
