import {
  ESERVICE_PROBE_ORIGINS,
  type EServiceStatusSnapshot,
  type ServiceReachability
} from "../../../../shared/eserviceReachability";
import {
  listEnabledEServiceOrigins,
  readEServiceReachability,
  storeEServiceReachability
} from "../db/eserviceReachabilityRepository";
import type { Env } from "../env";
import { json } from "../responses";

const TIMEOUT_MS = 25_000;
const MAX_PARALLEL_PROBES = 4;
const emptySnapshot = { checkedAt: 0, statuses: {} };
const gatewayErrors = new Set([502, 504, 520, 521, 522, 523, 524, 525, 526, 530]);

// One anonymous HTTPS GET per fixed reviewed origin. Receiving a response
// establishes reachability, not application health; a proxy failure alone
// cannot establish origin reachability. Never follow redirects or consume bodies.
export async function probeEServiceOrigin(origin: string): Promise<ServiceReachability> {
  if (!ESERVICE_PROBE_ORIGINS.some((allowed) => allowed === origin)) return "unknown";
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(origin + "/", {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      cache: "no-store"
    });
    const status = response.status;
    // Headers are enough; do not let stream cleanup delay a positive result.
    void response.body?.cancel().catch(() => undefined);
    if (status >= 100 && !gatewayErrors.has(status)) return "online";
    console.warn("E-Service reachability not confirmed", { origin, result: status });
  } catch {
    console.warn("E-Service reachability not confirmed", {
      origin,
      result: controller.signal.aborted ? "timeout" : "network_error"
    });
  } finally {
    clearTimeout(deadline);
    controller.abort();
  }
  return "unknown";
}

export async function refreshEServiceStatus(env: Env, checkedAt: number) {
  if (!env.DB || !Number.isSafeInteger(checkedAt) || checkedAt <= 0) return;
  const origins = await listEnabledEServiceOrigins(env);
  const statuses: EServiceStatusSnapshot["statuses"] = {};
  for (let start = 0; start < origins.length; start += MAX_PARALLEL_PROBES) {
    await Promise.all(
      origins.slice(start, start + MAX_PARALLEL_PROBES).map(async (origin) => {
        statuses[origin] = await probeEServiceOrigin(origin);
      })
    );
  }
  await storeEServiceReachability(env, { checkedAt, statuses });
}

export async function publicEServiceStatus(env: Env) {
  try {
    const snapshot = await readEServiceReachability(env);
    return json(snapshot ?? emptySnapshot, { headers: { "Cache-Control": "public, max-age=60" } });
  } catch {
    // A missing migration/read failure never produces false Online or Offline.
    // Keep this optional feature independent of the homepage's data path.
    return json(emptySnapshot, { headers: { "Cache-Control": "no-store" } });
  }
}
