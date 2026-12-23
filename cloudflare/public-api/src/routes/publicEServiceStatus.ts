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

const TIMEOUT_MS = 5_000;
const MAX_PARALLEL_PROBES = 4;
const emptySnapshot = { checkedAt: 0, statuses: {} };

// Only a HEAD request to the fixed origin is made; HTTP 401/403/404 and redirects
// still witness a responding endpoint. Network/gateway errors are offline.
// ASVS 1.3.6: no CMS/request-controlled URL, credentials or redirect following.
export async function probeEServiceOrigin(origin: string): Promise<ServiceReachability> {
  if (!ESERVICE_PROBE_ORIGINS.some((allowed) => allowed === origin)) return "unknown";
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(origin + "/", {
      method: "HEAD",
      redirect: "manual",
      signal: controller.signal,
      cache: "no-store"
    });
    await response.body?.cancel();
    return [502, 504, 520, 521, 522, 523, 524, 525, 526, 530].includes(response.status) ? "offline" : "online";
  } catch {
    return "offline";
  } finally {
    clearTimeout(deadline);
  }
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
