// Pure parsing + rules for the Dynamo and NOAA feeds. No browser APIs here so it stays testable.

export const DYNAMO_ORIGIN = "https://mcp-production-80e2.up.railway.app";
export const DYNAMO_HISTORY_URL = `${DYNAMO_ORIGIN}/history`;
export const DYNAMO_WITNESS_HISTORY_URL = `${DYNAMO_ORIGIN}/witness_history`;
export const NOAA_XRAY_URL = "https://services.swpc.noaa.gov/json/goes/primary/xrays-6-hour.json";
export const NOAA_KP_URL = "https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json";

/** Alignment at or above this, together with a PASS verdict, is a vortex. */
export const VORTEX_THRESHOLD = 0.75;
/** Seconds sunlight takes to reach Earth (1 AU / c). */
export const LIGHT_SECONDS = 499;

export type Verdict = "PASS" | "NEEDS_REVISION" | "REJECT" | "UNKNOWN";

/** Governance is a verdict. A witness is a signed solar observation, not a gate. */
export type FeedKind = "governance" | "witness";

/** Smooth physical solar band on a witness receipt. Not a PASS / REJECT verdict. */
export type AdvisoryBand = "QUIET" | "MODERATE" | "ACTIVE" | "STORM";

export interface WitnessReceipt {
  witnessId: string | null;
  actionHash: string | null;
  advisoryBand: AdvisoryBand | null;
  keyId: string | null;
  /** Ed25519 signature bytes or encoding, when the receipt carried one. */
  signature: string | null;
  signed: boolean;
  protonFlux: number | null;
  imfBz: number | null;
  bzSource: string | null;
}

export interface SolarValues {
  xrayLong: number | null;
  xrayShort: number | null;
  kp: number | null;
  spectralIndex: number | null;
  activity: string | null;
}

import { parseMoral, type MoralOverlay } from "./types.ts";

export interface Evaluation {
  key: string;
  id: string;
  proposal: string;
  time: number;
  verdict: Verdict;
  /** A proof is an evaluation whose verdict is PASS. */
  isProof: boolean;
  vortexAlignment: number;
  /** A vortex is a PASS evaluation whose vortexAlignment is at or above `VORTEX_THRESHOLD`. */
  isVortex: boolean;
  confidence: number | null;
  composite: number | null;
  resonance: number | null;
  message: string | null;
  reason: string | null;
  tdf: string | null;
  hash: string | null;
  /** The NOAA reading that was hashed. Absent when the row has no snapshot. */
  pin: { observationTimes: unknown; values: unknown } | null;
  observedAt: number | null;
  emittedAt: number | null;
  lightSeconds: number;
  solar: SolarValues;
  simulated: boolean;
  /** Trinitarium moral overlay and engine metadata. Absent on simulated rows and witnesses. */
  moral?: MoralOverlay;
  kind: FeedKind;
  /**
   * Absolute instant used for order, `takeNew`, and the panels.
   * Governance copies `response.evaluatedAtMs`. A witness copies `witnessedAt`,
   * then `observedAt`, then `timestamp` (zone-less clocks are UTC).
   */
  evaluatedAtMs: number;
  /** Present only when `kind` is `"witness"`. */
  witness?: WitnessReceipt;
}

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v !== null && typeof v === "object" ? (v as Rec) : {});
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const ZONE_SUFFIX = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/**
 * Parse a feed timestamp into an absolute instant.
 * A clock with no zone is UTC. `Date.parse` would otherwise treat it as local,
 * and the on-screen clock would show the UTC digits instead of the viewer's time.
 */
export function parseInstant(v: unknown): number | null {
  const raw = str(v)?.trim();
  if (!raw) return null;
  let iso = raw;
  if (!ZONE_SUFFIX.test(iso) && /\d{1,2}:\d{2}/.test(iso)) {
    iso = iso.includes("T") ? iso : iso.replace(" ", "T");
    iso += "Z";
  }
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

export function toVerdict(v: unknown): Verdict {
  const s = String(v ?? "").toUpperCase();
  return s === "PASS" || s === "NEEDS_REVISION" || s === "REJECT" ? s : "UNKNOWN";
}

function hashKey(key: string): string {
  let h = 5381;
  for (const ch of key) h = ((h << 5) + h + ch.charCodeAt(0)) >>> 0;
  return h.toString(16).padStart(8, "0");
}

export function normalizeEntry(raw: unknown): Evaluation {
  const e = rec(raw);
  const r = rec(e["response"]);
  const sp = rec(r["solarProvenance"]);
  const v = rec(sp["values"]);
  const sc = rec(r["solarContext"]);
  const proposal = String(e["proposal"] ?? "");
  const verdict = toVerdict(r["fullBox7DVerdict"] ?? r["hybridVerdict"] ?? r["recommendation"]);
  const stamp = num(r["evaluatedAtMs"]) ?? str(e["timestamp"]) ?? "";
  const key = `${stamp}|${proposal.slice(0, 48)}`;
  const hash = str(sp["snapshotHash"]);
  const tdfRaw = sc["solarReferenceTdf"];
  const tdf = tdfRaw == null ? null : String(tdfRaw);
  const id = hash ? hash.slice(0, 8) : tdf ? `t${tdf.slice(-7)}` : hashKey(key);
  const va = num(r["vortexAlignment"]) ?? 0;
  const time = num(r["evaluatedAtMs"]) ?? parseInstant(e["timestamp"]) ?? Date.now();
  return {
    key,
    id,
    proposal,
    time,
    evaluatedAtMs: time,
    kind: "governance",
    verdict,
    isProof: verdict === "PASS",
    vortexAlignment: va,
    isVortex: verdict === "PASS" && va >= VORTEX_THRESHOLD,
    confidence: num(r["confidence"]),
    composite: num(r["fullBox7DComposite"]) ?? num(r["hybrid4DComposite"]),
    resonance: num(r["resonanceScore"]),
    message: str(r["vortexMessage"]),
    reason: str(r["hammerReason"]),
    tdf,
    hash,
    pin:
      sp["observationTimes"] != null && sp["values"] != null
        ? { observationTimes: sp["observationTimes"], values: sp["values"] }
        : null,
    observedAt: parseInstant(sp["observationTime"]),
    emittedAt: parseInstant(sp["emissionTime"]),
    lightSeconds: num(sp["lightTimeSeconds"]) ?? LIGHT_SECONDS,
    solar: {
      xrayLong: num(v["xrayLong"]) ?? num(sc["xrayLong"]),
      xrayShort: num(v["xrayShort"]),
      kp: num(v["kp"]) ?? num(sc["kpIndex"]),
      spectralIndex: num(v["spectralIndex"]),
      activity: str(v["activityLevel"]) ?? str(sc["solarActivityLevel"]),
    },
    simulated: false,
    moral: parseMoral(r),
  };
}

/** Returns evaluations newest first, with duplicate keys removed. */
export function parseHistory(json: unknown): Evaluation[] {
  const list = Array.isArray(json) ? json : rec(json)["entries"];
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: Evaluation[] = [];
  for (const raw of list) {
    const ev = normalizeEntry(raw);
    if (seen.has(ev.key)) continue;
    seen.add(ev.key);
    out.push(ev);
  }
  return out.sort((a, b) => b.time - a.time);
}

const ADVISORY_BANDS: readonly AdvisoryBand[] = ["QUIET", "MODERATE", "ACTIVE", "STORM"];

export function toAdvisoryBand(v: unknown): AdvisoryBand | null {
  const s = String(v ?? "")
    .trim()
    .toUpperCase();
  return ADVISORY_BANDS.includes(s as AdvisoryBand) ? (s as AdvisoryBand) : null;
}

export function isWitness(e: Evaluation): boolean {
  return e.kind === "witness";
}

function textOf(v: unknown): string | null {
  const direct = str(v)?.trim() ?? null;
  if (direct) return direct;
  const o = rec(v);
  return str(o["summary"]) ?? str(o["text"]) ?? str(o["title"]) ?? str(o["proposal"]);
}

function windowInstant(v: unknown): number | null {
  const direct = parseInstant(v);
  if (direct !== null) return direct;
  const o = rec(v);
  return (
    parseInstant(o["observedAt"]) ??
    parseInstant(o["end"]) ??
    parseInstant(o["witnessedAt"]) ??
    parseInstant(o["start"]) ??
    num(o["observedAtMs"])
  );
}

/**
 * Instant of a witness receipt.
 * `witnessedAt`, then top-level `observedAt`, then `timestamp`. A clock with no
 * zone is UTC, same as governance. Later fields fill in only when those are absent.
 */
export function witnessEvaluatedAtMs(raw: unknown): number | null {
  const e = rec(raw);
  const receipt = witnessReceipt(e);
  const sp = witnessProvenance(e);
  return (
    parseInstant(e["witnessedAt"]) ??
    parseInstant(e["observedAt"]) ??
    parseInstant(e["timestamp"]) ??
    num(e["evaluatedAtMs"]) ??
    num(receipt["evaluatedAtMs"]) ??
    parseInstant(receipt["evaluatedAt"]) ??
    parseInstant(sp["observedAt"]) ??
    windowInstant(e["telemetryWindow"]) ??
    windowInstant(receipt["telemetryWindow"])
  );
}

/** Phase 1 history rows carry the signed receipt; older fixtures put fields on the row. */
function witnessReceipt(e: Rec): Rec {
  return rec(e["receipt"]);
}

/**
 * NOAA telemetry. Phase 1 nests it at `receipt.solarProvenance`
 * (`observedAt`, `bzSource`, `values.{kpIndex,xrayFlux,xrayShort,protonFlux,imfBz}`).
 * A flat top-level `solarProvenance` remains valid.
 */
function witnessProvenance(e: Rec): Rec {
  const nested = rec(witnessReceipt(e)["solarProvenance"]);
  if (Object.keys(nested).length > 0) return nested;
  return rec(e["solarProvenance"]);
}

function witnessStableId(e: Rec): string | null {
  const receipt = witnessReceipt(e);
  return (
    str(e["witnessId"]) ??
    str(receipt["witnessId"]) ??
    str(e["actionHash"]) ??
    str(receipt["actionHash"]) ??
    str(e["signature"]) ??
    str(receipt["signature"])
  );
}

function witnessBand(e: Rec, sp: Rec): AdvisoryBand | null {
  const receipt = witnessReceipt(e);
  return toAdvisoryBand(
    e["solarStabilityBand"] ??
      receipt["solarStabilityBand"] ??
      e["advisoryBand"] ??
      receipt["advisoryBand"] ??
      sp["solarStabilityBand"] ??
      sp["advisoryBand"],
  );
}

function solarNum(...candidates: unknown[]): number | null {
  for (const candidate of candidates) {
    const value = num(candidate);
    if (value !== null) return value;
  }
  return null;
}

/** One signed witness observation. Rows with no stable id are dropped, not invented. */
export function normalizeWitness(raw: unknown): Evaluation | null {
  const e = rec(raw);
  const stableId = witnessStableId(e);
  if (!stableId) return null;
  const receipt = witnessReceipt(e);
  const sp = witnessProvenance(e);
  const values = rec(sp["values"]);
  const time = witnessEvaluatedAtMs(e) ?? 0;
  const signature = str(e["signature"]) ?? str(receipt["signature"]);
  const witnessId = str(e["witnessId"]) ?? str(receipt["witnessId"]);
  const actionHash = str(e["actionHash"]) ?? str(receipt["actionHash"]);
  const observedAt =
    parseInstant(sp["observedAt"]) ??
    parseInstant(e["observedAt"]) ??
    windowInstant(e["telemetryWindow"]) ??
    windowInstant(receipt["telemetryWindow"]);
  return {
    key: `witness:${stableId}`,
    id: (witnessId ?? actionHash ?? stableId).slice(0, 12),
    proposal:
      textOf(e["action"]) ?? textOf(e["proposal"]) ?? textOf(receipt["canonicalAction"]) ?? "",
    time,
    evaluatedAtMs: time,
    kind: "witness",
    verdict: "UNKNOWN",
    isProof: false,
    vortexAlignment: 0,
    isVortex: false,
    confidence: null,
    composite: null,
    resonance: null,
    message: null,
    reason: null,
    tdf: null,
    hash: null,
    pin: null,
    observedAt,
    emittedAt: parseInstant(sp["emissionTime"]),
    lightSeconds: num(sp["lightTimeSeconds"]) ?? LIGHT_SECONDS,
    solar: {
      xrayLong: solarNum(
        values["xrayFlux"],
        sp["xrayFlux"],
        e["xrayFlux"],
        values["xrayLong"],
        sp["xrayLong"],
      ),
      xrayShort: solarNum(values["xrayShort"], sp["xrayShort"], e["xrayShort"]),
      kp: solarNum(values["kpIndex"], sp["kpIndex"], e["kpIndex"], values["kp"], sp["kp"], e["kp"]),
      spectralIndex: solarNum(values["spectralIndex"], sp["spectralIndex"]),
      activity: str(sp["activityLevel"]) ?? str(values["activityLevel"]),
    },
    simulated: false,
    witness: {
      witnessId,
      actionHash,
      advisoryBand: witnessBand(e, sp),
      keyId: str(e["keyId"]) ?? str(receipt["keyId"]),
      signature,
      signed: signature !== null,
      protonFlux: solarNum(values["protonFlux"], sp["protonFlux"], e["protonFlux"]),
      imfBz: solarNum(values["imfBz"], sp["imfBz"], e["imfBz"]),
      bzSource: str(sp["bzSource"]) ?? str(e["bzSource"]) ?? str(values["bzSource"]),
    },
  };
}

function witnessHistoryList(json: unknown): unknown[] {
  if (Array.isArray(json)) return json;
  const o = rec(json);
  if (Array.isArray(o["history"])) return o["history"];
  if (Array.isArray(o["entries"])) return o["entries"];
  if (Array.isArray(o["receipts"])) return o["receipts"];
  return [];
}

/** Witness receipts, newest first. Unknown shapes and duplicate ids become nothing. */
export function parseWitnessHistory(json: unknown): Evaluation[] {
  const seen = new Set<string>();
  const out: Evaluation[] = [];
  for (const raw of witnessHistoryList(json)) {
    const ev = normalizeWitness(raw);
    if (!ev || seen.has(ev.key)) continue;
    seen.add(ev.key);
    out.push(ev);
  }
  return out.sort((a, b) => b.time - a.time);
}

/**
 * Governance and witness rows in one newest-first stream.
 * An empty witness list returns the governance array itself, so a quiet poll that
 * keeps `history.data` keeps that reference. Witness keys are `witness:<id>` and
 * cannot collide with a governance key.
 */
export function mergeFeeds(
  governance: readonly Evaluation[],
  witnesses: readonly Evaluation[],
): Evaluation[] {
  if (witnesses.length === 0) return governance as Evaluation[];
  const seen = new Set<string>();
  const out: Evaluation[] = [];
  for (const e of governance) {
    if (e.kind === "witness" || seen.has(e.key)) continue;
    seen.add(e.key);
    out.push(e);
  }
  for (const e of witnesses) {
    if (e.kind !== "witness" || seen.has(e.key)) continue;
    seen.add(e.key);
    out.push(e);
  }
  return out.sort((a, b) => b.time - a.time);
}

/** Short status for a witness on the live stream. Bands are not verdicts. */
export function witnessStreamLabel(e: Evaluation): string {
  const band = e.witness?.advisoryBand ?? "WITNESS";
  return e.witness?.signed ? `Witness ${band} · signed` : `Witness ${band}`;
}

/** "Signed witness" plus the signing key when the receipt has an Ed25519 signature. */
export function witnessSignatureLabel(witness: WitnessReceipt | undefined): string {
  if (!witness?.signed) return "Witness";
  return witness.keyId ? `Signed witness · ${witness.keyId}` : "Signed witness";
}

/** NOAA observation clock for a witness card. */
export function witnessObservedLabel(observedAt: number | null): string {
  return observedAt === null ? "NOAA observed time unavailable" : `NOAA ${utcStamp(observedAt)}`;
}

/** Without upstream run IDs, a gap over ten minutes separates evaluation runs. */
export const RUN_GAP_MS = 10 * 60_000;

/** Latest contiguous run, newest first. Never includes earlier runs. */
/** How many evaluations to keep replaying after the latest one, until a newer row arrives. */
export const REPLAY_SINCE_LAST = 10;

/**
 * The stretch to replay while waiting: the latest evaluation and the ones just
 * before it, oldest first. A newer row replaces the stretch.
 */
export function replaySinceLast(evals: readonly Evaluation[]): Evaluation[] {
  return evals.slice(0, REPLAY_SINCE_LAST).slice().reverse();
}

export function mostRecentRun(evals: readonly Evaluation[]): Evaluation[] {
  const sorted = [...evals].sort((a, b) => b.time - a.time);
  let end = 1;
  for (; end < sorted.length; end++) {
    const newer = sorted[end - 1];
    const older = sorted[end];
    if (!newer || !older || newer.time - older.time > RUN_GAP_MS) break;
  }
  return sorted.slice(0, end);
}

/** Evaluations not seen before, oldest first. Adds them to `seen`. */
export function takeNew(evals: readonly Evaluation[], seen: Set<string>): Evaluation[] {
  const fresh = evals.filter((e) => !seen.has(e.key));
  for (const e of fresh) seen.add(e.key);
  return fresh.sort((a, b) => a.time - b.time);
}

/**
 * Append arrivals to pulses still waiting to play.
 * A later poll must not replace that queue: unplayed rows stay, in the order they were queued.
 */
export function mergeLiveQueue(
  queued: readonly Evaluation[],
  fresh: readonly Evaluation[],
): Evaluation[] {
  const seen = new Set(queued.map((e) => e.key));
  const out = [...queued];
  for (const e of fresh) {
    if (seen.has(e.key)) continue;
    seen.add(e.key);
    out.push(e);
  }
  return out;
}

/**
 * Keep the live card up while pulses are still arriving or still waiting to play.
 * An empty poll releases the hold only after the queue has drained, so a refetch
 * cannot drop the player back into the last-ten replay between batches.
 */
export function liveHoldAfterPoll(freshCount: number, queuedCount: number): boolean {
  return freshCount > 0 || queuedCount > 0;
}

export interface PlaybackStep {
  queue: readonly Evaluation[];
  /** When true, an empty queue waits instead of starting the last-ten replay. */
  holdLive: boolean;
  replay: readonly Evaluation[];
  /** Next replay offset, oldest first. */
  index: number;
}

export type PlaybackCue =
  | { kind: "live"; evaluation: Evaluation; queue: Evaluation[]; index: number }
  | { kind: "hold"; queue: Evaluation[]; index: number }
  | { kind: "idle"; queue: Evaluation[]; index: number }
  | {
      kind: "replay";
      evaluation: Evaluation;
      queue: Evaluation[];
      index: number;
      position: number;
      total: number;
    };

/**
 * One beat of the player. Live pulses go first and do not move the replay offset.
 * Holding leaves the offset and the queue alone. Replay advances one step.
 */
export function playbackTick(step: PlaybackStep): PlaybackCue {
  const queue = [...step.queue];
  const next = queue.shift();
  if (next) return { kind: "live", evaluation: next, queue, index: step.index };
  if (step.holdLive) return { kind: "hold", queue, index: step.index };
  if (!step.replay.length) return { kind: "idle", queue, index: step.index };
  const offset = step.index % step.replay.length;
  const evaluation = step.replay[offset];
  if (!evaluation) return { kind: "idle", queue, index: step.index };
  return {
    kind: "replay",
    evaluation,
    queue,
    index: offset + 1,
    position: offset + 1,
    total: step.replay.length,
  };
}

export interface Summary {
  total: number;
  pass: number;
  revise: number;
  reject: number;
  vortex: number;
  /** Signed witness observations. They are not pass, revise, reject, or vortex. */
  witness: number;
  from: number | null;
  to: number | null;
}

export function summarize(evals: readonly Evaluation[]): Summary {
  const s: Summary = {
    total: 0,
    pass: 0,
    revise: 0,
    reject: 0,
    vortex: 0,
    witness: 0,
    from: null,
    to: null,
  };
  for (const e of evals) {
    s.total++;
    if (e.kind === "witness") {
      s.witness++;
    } else {
      if (e.verdict === "PASS") s.pass++;
      else if (e.verdict === "REJECT") s.reject++;
      else s.revise++;
      if (e.isVortex) s.vortex++;
    }
    s.from = s.from === null ? e.time : Math.min(s.from, e.time);
    s.to = s.to === null ? e.time : Math.max(s.to, e.time);
  }
  return s;
}

/** Add only unseen real evaluations to the loaded baseline, even if the feed drops old rows. */
export function addNewTotals(base: Summary, fresh: readonly Evaluation[]): Summary {
  const added = summarize(fresh.filter((e) => !e.simulated));
  return {
    total: base.total + added.total,
    pass: base.pass + added.pass,
    revise: base.revise + added.revise,
    reject: base.reject + added.reject,
    vortex: base.vortex + added.vortex,
    witness: base.witness + added.witness,
    from:
      base.from === null
        ? added.from
        : added.from === null
          ? base.from
          : Math.min(base.from, added.from),
    to: base.to === null ? added.to : added.to === null ? base.to : Math.max(base.to, added.to),
  };
}

/**
 * Real counters across feed snapshots.
 * `previous === null` is the loaded baseline: those rows are marked seen and are not "new".
 * Later snapshots add only unseen real rows. Replaying rows already in `seen`, or a poll that
 * drops old rows, does not change the baseline.
 */
export function accumulateTotals(
  previous: Summary | null,
  data: readonly Evaluation[],
  seen: Set<string>,
): { totals: Summary; fresh: Evaluation[] } {
  if (previous === null) {
    for (const e of data) seen.add(e.key);
    return { totals: summarize(data), fresh: [] };
  }
  const fresh = takeNew(data, seen);
  if (!fresh.length) return { totals: previous, fresh };
  return { totals: addNewTotals(previous, fresh), fresh };
}

/**
 * Totals for one position of the live stream.
 *
 * `replay` is oldest first, the slice `03 / LIVE STREAM` is playing.
 * `shown` is how many of that slice this pass has played. `0` is the
 * history before the slice. Each later step adds that event.
 * The next pass passes `shown` from the start again, so the panels move
 * on every tick and still cannot pass the unique rows in `history`.
 *
 * `pendingLive` rows are already in `history` but have not played. They stay
 * out until the live tick removes them. `showingLive` then shows every unique
 * real row that is no longer waiting, which is how a new evaluation raises
 * the total on the same tick as its card.
 */
export function streamPanelTotals(
  history: readonly Evaluation[],
  replay: readonly Evaluation[],
  shown: number,
  pendingLive: readonly Evaluation[] = [],
  showingLive = false,
): Summary {
  const pending = new Set<string>();
  for (const e of pendingLive) {
    if (!e.simulated) pending.add(e.key);
  }
  const seen = new Set<string>();
  const real: Evaluation[] = [];
  for (const e of history) {
    if (e.simulated || pending.has(e.key) || seen.has(e.key)) continue;
    seen.add(e.key);
    real.push(e);
  }
  if (showingLive) return summarize(real);

  const replayKeys = new Set(replay.map((e) => e.key));
  const prior = real.filter((e) => !replayKeys.has(e.key));
  const count = Math.max(0, Math.min(shown, replay.length));
  const have = new Set(prior.map((e) => e.key));
  const prefix: Evaluation[] = [];
  for (const e of replay.slice(0, count)) {
    if (e.simulated || pending.has(e.key) || have.has(e.key)) continue;
    have.add(e.key);
    prefix.push(e);
  }
  return summarize([...prior, ...prefix]);
}

/**
 * Totals already on screen, against the next candidate.
 *
 * `loaded` is how many real rows the feed currently holds, including a pulse
 * that has not played yet. Accept `next` when the feed itself shrank, or when
 * `next` does not fall below the total on screen. A replay restart (100 → 91)
 * and a row still waiting (100 → 99) stay on `previous`. A 100-row window that
 * slides can change verdicts and vortexes while its total holds, and that
 * candidate is shown once the new row has played.
 */
export function stablePanelTotals(
  previous: Summary | null,
  next: Summary,
  loaded: number,
): Summary {
  if (!previous) return next;
  if (loaded < previous.total || next.total >= previous.total) return next;
  return previous;
}

export interface LiveSolar {
  xrayLong: number | null;
  xrayShort: number | null;
  kp: number | null;
  observedAt: number | null;
}

export interface StreamSolar {
  xrayLong: number | null;
  xrayShort: number | null;
  kp: number | null;
  spectralIndex: number | null;
  activity: string | null;
  observedAt: number | null;
  /** The evaluation on the Sun stored these bands. Missing bands stay on the live reading. */
  xrayLongFromEvent: boolean;
  xrayShortFromEvent: boolean;
  kpFromEvent: boolean;
  spectralFromEvent: boolean;
}

/**
 * Solar numbers for the panel. An evaluation on the Sun contributes only the
 * bands its own snapshot stored. NOAA's live 6-hour series is not a per-event
 * history, so this does not invent a point on that chart.
 */
export function solarOnStream(event: Evaluation | null, live: LiveSolar): StreamSolar {
  if (!event) {
    return {
      xrayLong: live.xrayLong,
      xrayShort: live.xrayShort,
      kp: live.kp,
      spectralIndex: null,
      activity: null,
      observedAt: live.observedAt,
      xrayLongFromEvent: false,
      xrayShortFromEvent: false,
      kpFromEvent: false,
      spectralFromEvent: false,
    };
  }
  const xrayLongFromEvent = event.solar.xrayLong !== null;
  const xrayShortFromEvent = event.solar.xrayShort !== null;
  const kpFromEvent = event.solar.kp !== null;
  return {
    xrayLong: xrayLongFromEvent ? event.solar.xrayLong : live.xrayLong,
    xrayShort: xrayShortFromEvent ? event.solar.xrayShort : live.xrayShort,
    kp: kpFromEvent ? event.solar.kp : live.kp,
    spectralIndex: event.solar.spectralIndex,
    activity: event.solar.activity,
    observedAt: event.observedAt ?? event.time,
    xrayLongFromEvent,
    xrayShortFromEvent,
    kpFromEvent,
    spectralFromEvent: event.solar.spectralIndex !== null,
  };
}

/** A mark on the live GOES series only when that series actually covers `at`. */
export function seriesMark(series: readonly FluxPoint[], at: number | null): number | null {
  const first = series[0];
  const last = series.at(-1);
  if (at === null || !first || !last || series.length < 2) return null;
  if (at < first.t || at > last.t) return null;
  return at;
}

/** Presentation-only count-up; never overshoots or changes the real target. */
export function countUpTotals(start: Summary, target: Summary, fraction: number): Summary {
  const t = Math.max(0, Math.min(1, fraction));
  const count = (a: number, b: number) => Math.round(a + (b - a) * t);
  return {
    ...target,
    total: count(start.total, target.total),
    pass: count(start.pass, target.pass),
    revise: count(start.revise, target.revise),
    reject: count(start.reject, target.reject),
    vortex: count(start.vortex, target.vortex),
    witness: count(start.witness, target.witness),
  };
}

/**
 * Running tally for a replay that has shown `shown` evaluations, oldest first.
 * `evals` is newest first, as `parseHistory` returns it.
 */
export function replayProgress(evals: readonly Evaluation[], shown: number): Summary {
  const count = Math.max(0, Math.min(shown, evals.length));
  return summarize(evals.slice(evals.length - count));
}

/**
 * Totals of the prefix a replay has shown.
 * `replay` is oldest first, the same order the player emits proposals.
 * `shown` 0 is the beginning of the pass.
 */
export function replayPlayed(replay: readonly Evaluation[], shown: number): Summary {
  const count = Math.max(0, Math.min(shown, replay.length));
  return summarize(replay.slice(0, count));
}

/** Figures for every numbers panel. One object, so the surfaces cannot drift. */
export interface PanelReadout {
  proofs: number;
  vortexes: number;
  evaluated: number;
  chips: {
    all: number;
    pass: number;
    revise: number;
    reject: number;
    vortex: number;
  };
  /** Verdict segments plus witness observations. These add up to `evaluated`. Vortexes overlap the verdicts. */
  bar: {
    pass: number;
    revise: number;
    reject: number;
    witness: number;
  };
}

export function panelReadout(totals: Summary): PanelReadout {
  return {
    proofs: totals.pass,
    vortexes: totals.vortex,
    evaluated: totals.total,
    chips: {
      all: totals.total,
      pass: totals.pass,
      revise: totals.revise,
      reject: totals.reject,
      vortex: totals.vortex,
    },
    bar: {
      pass: totals.pass,
      revise: totals.revise,
      reject: totals.reject,
      witness: totals.witness,
    },
  };
}

/** Age of the newest real evaluation, for "Last capsule <age> ago". Null when none is loaded. */
export function lastCapsuleAge(evals: readonly Evaluation[], now: number): number | null {
  let latest: number | null = null;
  for (const e of evals) {
    if (e.simulated) continue;
    if (latest === null || e.time > latest) latest = e.time;
  }
  return latest === null ? null : Math.max(0, now - latest);
}

/** Span of the loaded real history, oldest evaluation to now, for "<span> window". */
export function historyWindow(evals: readonly Evaluation[], now: number): number | null {
  let oldest: number | null = null;
  for (const e of evals) {
    if (e.simulated) continue;
    if (oldest === null || e.time < oldest) oldest = e.time;
  }
  return oldest === null ? null : Math.max(0, now - oldest);
}

export type StreamMode = "live" | "replay" | "demo";

/**
 * Status line for 03 / LIVE STREAM.
 * A replayed evaluation is a past capsule: "Last capsule 4/10 · <local time> · <verdict>".
 * A fresh arrival plays as "Live capsule · <verdict>".
 */
export function streamStatus(
  mode: StreamMode,
  index: number,
  total: number,
  stamp: string,
  verdict: string,
): string {
  if (mode === "live") return "Live capsule · " + verdict;
  if (mode === "demo") return "Simulated evaluation · " + verdict;
  return total
    ? "Last capsule " + index + "/" + total + " · " + stamp + " · " + verdict
    : "Last capsule · " + stamp + " · " + verdict;
}

/** The moment light left the Sun for an evaluation: its emission time, else observation minus travel. */
export function departureOf(e: Evaluation): number {
  if (e.emittedAt !== null) return e.emittedAt;
  return (e.observedAt ?? e.time) - e.lightSeconds * 1000;
}

/**
 * Latest planetary Kp. NOAA has served this file both as rows
 * (`[["time_tag","Kp",...],["2026-...","2.33",...]]`) and as objects (`[{time_tag, Kp}]`).
 */
export function parseKp(json: unknown): number | null {
  if (!Array.isArray(json)) return null;
  for (let i = json.length - 1; i >= 0; i--) {
    const row: unknown = json[i];
    let raw: unknown;
    if (Array.isArray(row)) raw = row[1];
    else {
      const o = rec(row);
      raw = o["Kp"] ?? o["kp"] ?? o["kp_index"] ?? o["estimated_kp"];
    }
    const n = typeof raw === "number" ? raw : typeof raw === "string" ? parseFloat(raw) : NaN;
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export interface FluxPoint {
  t: number;
  flux: number;
}

export interface XrayReading {
  long: number | null;
  short: number | null;
  observedAt: number | null;
  series: FluxPoint[];
}

export function parseXray(json: unknown, maxPoints = 180): XrayReading {
  const out: XrayReading = { long: null, short: null, observedAt: null, series: [] };
  if (!Array.isArray(json)) return out;
  const longs: FluxPoint[] = [];
  for (const raw of json) {
    const q = rec(raw);
    const flux = num(q["flux"]);
    const tag = str(q["time_tag"]);
    if (flux === null || !(flux > 0) || !tag) continue;
    const t = parseInstant(tag);
    if (t === null) continue;
    if (q["energy"] === "0.1-0.8nm") {
      longs.push({ t, flux });
      out.long = flux;
      out.observedAt = t;
    } else if (q["energy"] === "0.05-0.4nm") {
      out.short = flux;
    }
  }
  const step = Math.max(1, Math.ceil(longs.length / maxPoints));
  out.series = longs.filter((_, i) => i % step === 0 || i === longs.length - 1);
  return out;
}

/** GOES flare class of a 0.1–0.8 nm flux in W/m², e.g. 4.1e-7 → "B4.1". */
export function flareClass(flux: number | null): string {
  if (flux === null || !(flux > 0)) return "—";
  const classes: ReadonlyArray<readonly [string, number]> = [
    ["X", 1e-4],
    ["M", 1e-5],
    ["C", 1e-6],
    ["B", 1e-7],
    ["A", 1e-8],
  ];
  for (const [letter, base] of classes) {
    if (flux >= base) return `${letter}${(flux / base).toFixed(1)}`;
  }
  return `A${(flux / 1e-8).toFixed(1)}`;
}

export function activityFromFlux(flux: number): string {
  if (flux >= 1e-4) return "extreme";
  if (flux >= 1e-5) return "high";
  if (flux >= 1e-6) return "active";
  if (flux >= 1e-7) return "unsettled";
  return "quiet";
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

const pad2 = (n: string): string => n.padStart(2, "0");

interface ClockParts {
  hour: string;
  minute: string;
  second: string;
  day: string;
  month: string;
  year: string;
}

/** Wall-clock parts. Omit `timeZone` to use the runtime zone — the browser's local zone. */
function clockParts(ms: number, timeZone?: string): ClockParts {
  const options: Intl.DateTimeFormatOptions = {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    day: "numeric",
    month: "short",
    year: "numeric",
    hourCycle: "h23",
  };
  if (timeZone !== undefined) options.timeZone = timeZone;
  const part: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-US", options).formatToParts(new Date(ms))) {
    if (p.type !== "literal") part[p.type] = p.value;
  }
  const hour = part["hour"] === "24" ? "00" : (part["hour"] ?? "");
  return {
    hour: pad2(hour),
    minute: pad2(part["minute"] ?? ""),
    second: pad2(part["second"] ?? ""),
    day: part["day"] ?? "",
    month: part["month"] ?? "",
    year: part["year"] ?? "",
  };
}

/** Clock time in the viewer's zone, "14:43" or "14:43:40". */
export const utcTime = (ms: number, seconds = true, timeZone?: string): string => {
  const p = clockParts(ms, timeZone);
  const hm = `${p.hour}:${p.minute}`;
  return seconds ? `${hm}:${p.second}` : hm;
};

/** Calendar date in the viewer's zone, "15 Dec" or "15 Dec 2026". */
export const utcDate = (ms: number, year = false, timeZone?: string): string => {
  const p = clockParts(ms, timeZone);
  const base = `${p.day} ${p.month}`;
  return year ? `${base} ${p.year}` : base;
};

/** Date and time together in the viewer's zone. */
export const utcStamp = (ms: number, seconds = true, timeZone?: string): string =>
  `${utcDate(ms, false, timeZone)} ${utcTime(ms, seconds, timeZone)}`;
