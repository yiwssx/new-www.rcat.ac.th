import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ExternalServiceLink } from "../../types";
import { browserFallbackOrigins, mergeBrowserFallback, probeBrowserFallbacks } from "./eserviceBrowserReachability";
import { getPublicJson } from "../../features/public-read/request";
import {
  ESERVICE_STATUS_PATH,
  ESERVICE_STATUS_MAX_AGE_MS,
  ESERVICE_STATUS_REFRESH_MS,
  parseEServiceStatusSnapshot
} from "../../../shared/eserviceReachability";

// The duplicate responsive section instances share one query and one cached
// snapshot. Fetch only after a section approaches the viewport. The secondary
// query probes explicit unknowns once per current Worker round in the client.
export function useEServiceStatus(enabled: boolean, items: readonly ExternalServiceLink[] = []) {
  const [mountedAt] = useState(Date.now);
  const query = useQuery({
    queryKey: ["public-eservice-reachability"],
    queryFn: async ({ signal }) =>
      parseEServiceStatusSnapshot(await getPublicJson(ESERVICE_STATUS_PATH, "eservice-status", { signal })) ?? null,
    enabled,
    staleTime: ESERVICE_STATUS_REFRESH_MS,
    refetchInterval: ESERVICE_STATUS_REFRESH_MS,
    refetchIntervalInBackground: false,
    retry: false
  });

  const snapshot = query.isError ? undefined : (query.data ?? undefined);
  const origins = browserFallbackOrigins(
    items.filter((item) => item.enabled).map((item) => item.href),
    snapshot,
    Math.max(mountedAt, query.dataUpdatedAt)
  );
  const browserQuery = useQuery({
    queryKey: ["public-eservice-browser-reachability", snapshot?.checkedAt ?? 0, origins],
    queryFn: ({ signal }) => probeBrowserFallbacks(origins, signal),
    enabled: typeof window !== "undefined" && enabled && origins.length > 0,
    staleTime: Infinity,
    gcTime: ESERVICE_STATUS_MAX_AGE_MS,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false
  });

  return mergeBrowserFallback(snapshot, browserQuery.data);
}
