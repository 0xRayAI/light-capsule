// The same canonical JSON the Dynamo MCP hashes: sorted keys, JSON numbers.

export const BASE_V2_REGISTRY = "0x1758b2DBf3D050B76FF2B115082bfAdBCA6662d4";
export const NEAR_REGISTRY = "registry.0xrayai.near";

export type Seal = "open" | "match" | "diff";

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sealSnapshot(hash: string | null, pin: { observationTimes: unknown; values: unknown } | null): Promise<Seal> {
  if (!hash || !pin) return "open";
  const got = await sha256Hex(canonicalJson({ observationTimes: pin.observationTimes, values: pin.values }));
  return got === hash.toLowerCase() ? "match" : "diff";
}

/** A later NOAA reading of the same window is a note, not a failed seal. */
export function revisedNote(stored: number | null, live: number | null): string {
  if (stored === null || live === null) return "";
  if (Math.abs(stored - live) > Math.max(1e-9, Math.abs(live) * 0.05)) return "NOAA revised this window";
  return "";
}
