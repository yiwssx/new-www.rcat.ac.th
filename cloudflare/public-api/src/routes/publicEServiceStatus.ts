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

const TIMEOUT_MS = 10_000;
const MAX_PARALLEL_PROBES = 4;
const emptySnapshot = { checkedAt: 0, statuses: {} };
const gatewayErrors = new Set([502, 504, 520, 521, 522, 523, 524, 525, 526, 530]);

type ProbeResult = number | "timeout" | "network_error";

async function requestStatus(origin: string, method: "HEAD" | "GET"): Promise<ProbeResult> {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(origin + "/", {
      method,
      redirect: "manual",
      signal: controller.signal,
      cache: "no-store"
    });
    // Headers establish reachability; never buffer or inspect the response body.
    // A failure during stream cleanup must not discard a valid HTTP response.
    const status = response.status;
    await response.body?.cancel().catch(() => undefined);
    return status;
  } catch {
    return controller.signal.aborted ? "timeout" : "network_error";
  } finally {
    clearTimeout(deadline);
    controller.abort();
  }
}

function isReached(result: ProbeResult): boolean {
  return typeof result === "number" && result >= 100 && !gatewayErrors.has(result);
}

function isExplicitOriginRefusal(result: ProbeResult): boolean {
  // 521/523 explicitly indicate an unavailable/unreachable origin, unlike a
  // generic gateway error, TLS failure or timeout at the monitoring vantage.
  return result === 521 || result === 523;
}

// ASVS 1.3.6: only fixed reviewed HTTPS origins and ports; no CMS/request-
// controlled paths, credentials or redirect following. HEAD first, at most
// one GET fallback when transport/gateway evidence is inconclusive. Four
// concurrent origins and 17 * 2 maximum HTTP subrequests per scheduled run.
export async function probeEServiceOrigin(origin: string): Promise<ServiceReachability> {
  if (!ESERVICE_PROBE_ORIGINS.some((allowed) => allowed === origin)) return "unknown";
  const head = await requestStatus(origin, "HEAD");
  if (isReached(head)) return "online";

  const get = await requestStatus(origin, "GET");
  if (isReached(get)) return "online";

  // A single monitoring location cannot prove an outage from an exception,
  // timeout or generic gateway response alone. Only consistent explicit
  // origin refusal/unreachability supports Offline; otherwise remain neutral.
  const status = isExplicitOriginRefusal(head) && isExplicitOriginRefusal(get) ? "offline" : "unknown";
  console.warn("E-Service reachability not confirmed", { origin, head, get, status });
  return status;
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
