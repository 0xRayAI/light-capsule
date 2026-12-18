/** Trinitarium Moral Overlay (TMO) and engine metadata carried on a Dynamo evaluation. */

/** Every field is optional in the feed; a missing or malformed value parses to null (or an empty list). */
export interface MoralOverlay {
  /** response.trinitariumMoralScore, 0..1 */
  moralScore: number | null;
  /** response.trinitariumVirtueAlignment, 0..1 */
  virtueAlignment: number | null;
  /** response.trinitariumHarmPotential, 0..1. The Codex displays moral safety as 1 - harm. */
  harmPotential: number | null;
  /** response.trinitariumIntentAlignment, 0..1 */
  intentAlignment: number | null;
  /** response.trinitariumSacredTextAffinity */
  sacredTextAffinity: number | null;
  /** response.trinitariumGematriaFusion, 0..1 */
  gematriaFusion: number | null;
  detectedVirtues: string[];
  detectedConcerns: string[];
  /** response.moralNumerologicalTension, e.g. "Mild" */
  tension: string | null;
  /** response.fusionSealed: a 0..1 fused score in the live feed, not a boolean. */
  fusionSealed: number | null;
  scoreSpecVersion: string | null;
  fullBox7DVerdict: string | null;
  fullBox7DComposite: number | null;
  hybrid4DComposite: number | null;
  calibratedWave4DComposite: number | null;
  gematriaTDF: number | null;
  gematriaResonance: number | null;
  solarGematriaResonance: number | null;
  embedder: string | null;
}

export const EMPTY_MORAL: MoralOverlay = {
  moralScore: null,
  virtueAlignment: null,
  harmPotential: null,
  intentAlignment: null,
  sacredTextAffinity: null,
  gematriaFusion: null,
  detectedVirtues: [],
  detectedConcerns: [],
  tension: null,
  fusionSealed: null,
  scoreSpecVersion: null,
  fullBox7DVerdict: null,
  fullBox7DComposite: null,
  hybrid4DComposite: null,
  calibratedWave4DComposite: null,
  gematriaTDF: null,
  gematriaResonance: null,
  solarGematriaResonance: null,
  embedder: null,
};

type Rec = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim().length > 0 ? v : null;
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : [];

/** Read the moral overlay from a Dynamo `response` object. Never throws on missing fields. */
export function parseMoral(response: unknown): MoralOverlay {
  const r: Rec = response !== null && typeof response === "object" ? (response as Rec) : {};
  return {
    moralScore: num(r["trinitariumMoralScore"]),
    virtueAlignment: num(r["trinitariumVirtueAlignment"]),
    harmPotential: num(r["trinitariumHarmPotential"]),
    intentAlignment: num(r["trinitariumIntentAlignment"]),
    sacredTextAffinity: num(r["trinitariumSacredTextAffinity"]),
    gematriaFusion: num(r["trinitariumGematriaFusion"]),
    detectedVirtues: strings(r["trinitariumDetectedVirtues"]),
    detectedConcerns: strings(r["trinitariumDetectedConcerns"]),
    tension: str(r["moralNumerologicalTension"]),
    fusionSealed: num(r["fusionSealed"]),
    scoreSpecVersion: str(r["scoreSpecVersion"]),
    fullBox7DVerdict: str(r["fullBox7DVerdict"]),
    fullBox7DComposite: num(r["fullBox7DComposite"]),
    hybrid4DComposite: num(r["hybrid4DComposite"]),
    calibratedWave4DComposite: num(r["calibratedWave4DComposite"]),
    gematriaTDF: num(r["gematriaTDF"]),
    gematriaResonance: num(r["gematriaResonance"]),
    solarGematriaResonance: num(r["solarGematriaResonance"]),
    embedder: str(r["embedder"]),
  };
}

/** True when the row carried any moral overlay value. */
export function hasMoral(m: MoralOverlay | undefined): boolean {
  if (!m) return false;
  return (
    m.moralScore !== null ||
    m.virtueAlignment !== null ||
    m.harmPotential !== null ||
    m.intentAlignment !== null ||
    m.detectedVirtues.length > 0 ||
    m.detectedConcerns.length > 0
  );
}
