import { useQuery } from "@tanstack/react-query";
import { getPublicJson } from "../../features/public-read/request";
import {
  ESERVICE_STATUS_PATH,
  ESERVICE_STATUS_REFRESH_MS,
  parseEServiceStatusSnapshot
} from "../../../shared/eserviceReachability";

// The duplicate responsive section instances share one query and one cached
// snapshot. Fetch only after a section approaches the viewport; never probe
// from the browser, server rendering or per-visitor API requests.
export function useEServiceStatus(enabled: boolean) {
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

  return query.isError ? undefined : (query.data ?? undefined);
}
