import { useQuery } from "@tanstack/react-query";

import {
  DYNAMO_HISTORY_URL,
  DYNAMO_WITNESS_HISTORY_URL,
  NOAA_KP_URL,
  NOAA_XRAY_URL,
  parseHistory,
  parseKp,
  parseWitnessHistory,
  parseXray,
  type Evaluation,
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
 * Witness receipts from the same Dynamo origin as `/history`.
 * A 404, a 5xx, a bad body, or a network failure is an empty list. The throw is
 * only an abort of this query, so a missing witness feed cannot fail `/history`.
 */
export async function fetchWitnessHistory(signal: AbortSignal): Promise<Evaluation[]> {
  try {
    const res = await fetch(DYNAMO_WITNESS_HISTORY_URL, {
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    });
    if (!res.ok) return [];
    return parseWitnessHistory(await res.json());
  } catch (error) {
    if (signal.aborted) throw error;
    return [];
  }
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

/** Signed witness receipts. Same cadence as `/history`, and silent when the route is absent. */
export function useWitnessHistory(enabled: boolean) {
  return useQuery({
    queryKey: ["capsule", "witness-history"],
    queryFn: ({ signal }) => fetchWitnessHistory(signal),
    enabled,
    refetchInterval: HISTORY_INTERVAL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: false,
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
