// Only these reviewed public HTTPS origins/ports may be probed. Never fetch a
// CMS-provided URL. The Worker never follows a redirect; the browser fallback
// uses reviewed entry pages and its enforcing CSP. The probe is reachability
// (HTTP response), not application health or successful authentication.
export const ESERVICE_PROBE_ORIGINS = [
  "https://std2018.vec.go.th",
  "https://admission.vec.go.th",
  "https://student.vec.go.th",
  "https://rms.rcat.ac.th",
  "https://ret-vec.eoffice.go.th",
  "https://hrvec.ovec.go.th",
  "https://www.studentloan.or.th",
  "https://v-cop.go.th",
  "https://idplan.ovec.go.th",
  "https://training.r-hrd.net",
  "https://dve.vec.go.th",
  "https://drive.google.com",
  "https://iot.rcat.ac.th:9443",
  "https://iot.rcat.ac.th:1880",
  "https://iot.rcat.ac.th:3000",
  "https://pdf.rcat.ac.th",
  "https://anyflip.rcat.ac.th",
  "https://radio.rcat.ac.th",
  "https://pos.rcat.ac.th"
] as const;

export const ESERVICE_STATUS_PATH = "/api/public/eservice-status";
export const ESERVICE_PROBE_CRON = "*/5 * * * *";
export const ESERVICE_STATUS_MAX_AGE_MS = 12 * 60 * 1000;
export const ESERVICE_STATUS_REFRESH_MS = 5 * 60 * 1000;

export type ServiceReachability = "online" | "offline" | "unknown";
export interface EServiceStatusSnapshot {
  checkedAt: number;
  statuses: Record<string, ServiceReachability>;
}

const reviewedOrigins = new Set<string>(ESERVICE_PROBE_ORIGINS);

export function reviewedServiceOrigin(href: string): string | undefined {
  try {
    const url = new URL(href);
    return !url.username && !url.password && reviewedOrigins.has(url.origin) ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

export function parseEServiceStatusSnapshot(value: unknown): EServiceStatusSnapshot | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const { checkedAt, statuses } = value as Partial<EServiceStatusSnapshot>;
  if (typeof checkedAt !== "number" || !Number.isSafeInteger(checkedAt) || checkedAt <= 0) return undefined;
  if (!statuses || typeof statuses !== "object" || Array.isArray(statuses)) return undefined;

  // Copy finite values only from the reviewed inventory, not arbitrary keys.
  const sanitized: Record<string, ServiceReachability> = {};
  for (const origin of ESERVICE_PROBE_ORIGINS) {
    const status = statuses[origin];
    if (status === "online" || status === "offline" || status === "unknown") sanitized[origin] = status;
  }
  return { checkedAt, statuses: sanitized };
}

export function serviceReachability(
  href: string,
  snapshot: EServiceStatusSnapshot | undefined,
  now: number
): ServiceReachability {
  const origin = reviewedServiceOrigin(href);
  if (!origin || !snapshot || !Number.isFinite(now)) return "unknown";
  const age = now - snapshot.checkedAt;
  if (age < -60_000 || age > ESERVICE_STATUS_MAX_AGE_MS) return "unknown";
  return snapshot.statuses[origin] ?? "unknown";
}
