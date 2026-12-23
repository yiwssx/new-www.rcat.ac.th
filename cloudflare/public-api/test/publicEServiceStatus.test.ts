// @vitest-environment node
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ESERVICE_PROBE_CRON, ESERVICE_STATUS_PATH } from "../../../shared/eserviceReachability";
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
  vi.unstubAllGlobals();
  for (const db of databases.splice(0)) db.close();
});

describe("E-Service anonymous reachability snapshot", () => {
  it("uses HEAD to a fixed origin with no credentials, body or redirect following", async () => {
    const fetchMock = vi.fn(
      async () => new Response(null, { status: 302, headers: { Location: "https://127.0.0.1/" } })
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await probeEServiceOrigin(onlineOrigin)).toBe("online");
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(onlineOrigin + "/", {
      method: "HEAD",
      redirect: "manual",
      cache: "no-store",
      signal: expect.any(AbortSignal)
    });
    expect(await probeEServiceOrigin("https://rms.rcat.ac.th.evil.example")).toBe("unknown");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([200, 401, 403, 404, 405, 503])("treats HTTP %i as reached, not a deep health assertion", async (status) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status }))
    );
    expect(await probeEServiceOrigin(onlineOrigin)).toBe("online");
  });

  it.each([502, 504, 521, 522, 523, 524, 530])("treats gateway failure HTTP %i as offline", async (status) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status }))
    );
    expect(await probeEServiceOrigin(onlineOrigin)).toBe("offline");
  });

  it("treats an actual failed connection as offline", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("network failure");
      })
    );
    expect(await probeEServiceOrigin(onlineOrigin)).toBe("offline");
  });

  it("runs only enabled reviewed destinations once, keeps one durable row, and GET never probes", async () => {
    const { db, env } = createEnv();
    const fetchMock = vi.fn(
      async (url: string) => new Response(null, { status: url.startsWith(onlineOrigin) ? 403 : 502 })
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
      statuses: { [onlineOrigin]: "online", [offlineOrigin]: "offline" }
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
