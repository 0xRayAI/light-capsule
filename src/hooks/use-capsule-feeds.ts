import { useQuery } from "@tanstack/react-query";

import {
  DYNAMO_HISTORY_URL,
  NOAA_KP_URL,
  NOAA_XRAY_URL,
  parseHistory,
  parseKp,
  parseXray,
} from "@/lib/capsule/feed";

export const HISTORY_INTERVAL_MS = 15_000;
export const NOAA_INTERVAL_MS = 60_000;

async function getJson(url: string, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  });
  if (!res.ok) throw new Error(`Feed answered ${res.status}`);
  return res.json();
}

/**
 * Dynamo's public evaluation history. Polls only while the tab is visible.
 * Structural sharing keeps the same `data` array when a refetch changes nothing.
 * A completed poll is `dataUpdatedAt`, which moves even when that array does not.
 */
export function useDynamoHistory(enabled: boolean) {
  return useQuery({
    queryKey: ["capsule", "dynamo-history"],
    queryFn: async ({ signal }) => parseHistory(await getJson(DYNAMO_HISTORY_URL, signal)),
    enabled,
    refetchInterval: HISTORY_INTERVAL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: 1,
    staleTime: HISTORY_INTERVAL_MS,
  });
}

/** NOAA GOES X-ray flux and planetary Kp. */
export function useNoaa() {
  return useQuery({
    queryKey: ["capsule", "noaa"],
    queryFn: async ({ signal }) => {
      const [xray, kp] = await Promise.all([
        getJson(NOAA_XRAY_URL, signal),
        getJson(NOAA_KP_URL, signal).catch(() => null),
      ]);
      return { ...parseXray(xray), kp: parseKp(kp) };
    },
    refetchInterval: NOAA_INTERVAL_MS,
    refetchIntervalInBackground: false,
    retry: 1,
    staleTime: NOAA_INTERVAL_MS,
  });
}
