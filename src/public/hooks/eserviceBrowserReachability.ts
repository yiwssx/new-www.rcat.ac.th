import {
  ESERVICE_PROBE_ORIGINS,
  ESERVICE_STATUS_MAX_AGE_MS,
  reviewedServiceOrigin,
  type EServiceStatusSnapshot
} from "../../../shared/eserviceReachability";

const MAX_PARALLEL = 4;
const TIMEOUT_MS = 60_000;

// Fixed reviewed entry pages, not CMS-controlled paths or query strings.
// New reviewed origins default to their root; only an approved entry path can
// override it. No file IDs, credentials or private application routes.
const ENTRY_PATHS: Readonly<Record<string, string>> = {
  "https://std2018.vec.go.th": "/web/",
  "https://student.vec.go.th": "/web/Login.htm?mode=indexStudent",
  "https://ret-vec.eoffice.go.th": "/api/auth/login",
  "https://idplan.ovec.go.th": "/idplan/login/",
  "https://training.r-hrd.net": "/Default",
  "https://iot.rcat.ac.th:9443": "/admin"
};

export function browserFallbackOrigins(
  hrefs: readonly string[],
  snapshot: EServiceStatusSnapshot | undefined,
  now: number
): string[] {
  if (!snapshot || !Number.isFinite(now)) return [];
  const age = now - snapshot.checkedAt;
  if (age < -60_000 || age > ESERVICE_STATUS_MAX_AGE_MS) return [];
  const enabled = new Set(hrefs.map(reviewedServiceOrigin));
  // Require an explicit, current Worker unknown. A missing/stale snapshot or
  // missing entry must not turn an API failure into a burst of browser probes.
  return ESERVICE_PROBE_ORIGINS.filter((origin) => enabled.has(origin) && snapshot.statuses[origin] === "unknown");
}

async function probe(origin: string, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted || !ESERVICE_PROBE_ORIGINS.some((allowed) => allowed === origin)) return false;
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, TIMEOUT_MS);
  try {
    // ASVS 1.3.6 / 3.4.5: fixed HTTPS inventory, no authentication or Referer,
    // no response body. Fetch requires follow with cross-origin no-cors;
    // the enforcing CSP still restricts the redirect destinations.
    const response = await fetch(origin + (ENTRY_PATHS[origin] ?? "/"), {
      method: "HEAD",
      mode: "no-cors",
      credentials: "omit",
      redirect: "follow",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: controller.signal
    });
    return !controller.signal.aborted && (response.type === "opaque" || response.status >= 100);
  } catch {
    // A blocked, failed or timed-out browser request is not an outage.
    return false;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

export async function probeBrowserFallbacks(origins: readonly string[], signal: AbortSignal): Promise<string[]> {
  const targets = ESERVICE_PROBE_ORIGINS.filter((origin) => origins.includes(origin));
  const reached: string[] = [];
  for (let offset = 0; offset < targets.length && !signal.aborted; offset += MAX_PARALLEL) {
    await Promise.all(
      targets.slice(offset, offset + MAX_PARALLEL).map(async (origin) => {
        if (await probe(origin, signal)) reached.push(origin);
      })
    );
  }
  return signal.aborted ? [] : reached;
}

export function mergeBrowserFallback(
  snapshot: EServiceStatusSnapshot | undefined,
  reached: readonly string[] | undefined
): EServiceStatusSnapshot | undefined {
  if (!snapshot || !reached?.length) return snapshot;
  const statuses = { ...snapshot.statuses };
  for (const origin of ESERVICE_PROBE_ORIGINS) {
    if (statuses[origin] === "unknown" && reached.includes(origin)) statuses[origin] = "online";
  }
  // Preserve the original snapshot age. Positive evidence is local to this
  // visitor and this Worker round, never written to D1 or sent to analytics.
  return { checkedAt: snapshot.checkedAt, statuses };
}
