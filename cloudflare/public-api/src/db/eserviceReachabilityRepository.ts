import {
  ESERVICE_PROBE_ORIGINS,
  parseEServiceStatusSnapshot,
  reviewedServiceOrigin,
  type EServiceStatusSnapshot
} from "../../../../shared/eserviceReachability";
import type { Env } from "../env";

export async function listEnabledEServiceOrigins(env: Env) {
  const rows = await env.DB?.prepare(
    "SELECT href FROM external_services WHERE enabled = 1 ORDER BY sort_order LIMIT 200"
  ).all<{ href: string }>();
  const enabled = new Set((rows?.results ?? []).map((row) => reviewedServiceOrigin(row.href)));
  return ESERVICE_PROBE_ORIGINS.filter((origin) => enabled.has(origin));
}

export async function storeEServiceReachability(env: Env, snapshot: EServiceStatusSnapshot) {
  // ASVS 1.2.4: use parameterized SQL. One row per round; a delayed
  // overlapping Cron may never overwrite a newer snapshot.
  await env.DB?.prepare(
    `INSERT INTO eservice_reachability_snapshot (id, checked_at, statuses_json)
     VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET checked_at = excluded.checked_at, statuses_json = excluded.statuses_json
     WHERE excluded.checked_at > eservice_reachability_snapshot.checked_at`
  )
    .bind(snapshot.checkedAt, JSON.stringify(snapshot.statuses))
    .run();
}

export async function readEServiceReachability(env: Env) {
  const row = await env.DB?.prepare(
    "SELECT checked_at, statuses_json FROM eservice_reachability_snapshot WHERE id = 1"
  ).first<{ checked_at: number; statuses_json: string }>();
  return row
    ? parseEServiceStatusSnapshot({ checkedAt: row.checked_at, statuses: JSON.parse(row.statuses_json) })
    : undefined;
}
