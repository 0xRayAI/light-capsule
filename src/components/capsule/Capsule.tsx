import { Activity, Info, ListChecks, Pause, Play } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useDynamoHistory, useNoaa, useWitnessHistory } from "@/hooks/use-capsule-feeds";
import { useCountUpTotals } from "@/hooks/use-count-up-totals";
import { useNow } from "@/hooks/use-now";
import { CapsuleEngine } from "@/lib/capsule/engine";
import { revisedNote, sealSnapshot, type Seal } from "@/lib/capsule/seal";
import {
  LIGHT_SECONDS,
  VORTEX_THRESHOLD,
  activityFromFlux,
  departureOf,
  streamStatus,
  flareClass,
  formatDuration,
  liveHoldAfterPoll,
  mergeFeeds,
  mergeLiveQueue,
  panelReadout,
  playbackTick,
  replayPlayed,
  replaySinceLast,
  seriesMark,
  solarOnStream,
  stablePanelTotals,
  streamPanelTotals,
  summarize,
  takeNew,
  utcDate,
  utcStamp,
  utcTime,
  witnessStreamLabel,
  type Evaluation,
  type Summary,
  type Verdict,
} from "@/lib/capsule/feed";
import { cn } from "@/lib/utils";

import { AboutSheet } from "./AboutSheet";
import { EvaluationDetail } from "./EvaluationDetail";
import { ProofBadges } from "./ProofBadges";
import { EvaluationsPanel, type Filter } from "./EvaluationsPanel";
import { SunPanel, type SunReadings } from "./SunPanel";
import { Timeline } from "./Timeline";
import { VERDICT_META } from "./verdict";

type Mode = "live" | "replay" | "demo";

interface Active {
  key: string;
  mode: Mode;
  index: number;
  total: number;
}

const EMPTY_WITNESS_ROWS: Evaluation[] = [];

const DEMO_PROPOSALS = [
  "Hold the flare window open",
  "Raise the quorum for treasury moves",
  "Pause the bridge until Kp settles",
  "Ship the audit before the vote",
  "Extend the grant round by one cycle",
  "Rotate the signing keys at dawn",
];

function simulate(n: number): Evaluation {
  const r = Math.random();
  const verdict: Verdict = r < 0.5 ? "PASS" : r < 0.8 ? "NEEDS_REVISION" : "REJECT";
  const va = 0.45 + Math.random() * 0.54;
  const now = Date.now();
  const hash = Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join(
    "",
  );
  return {
    key: `demo-${now}-${n}`,
    id: hash.slice(0, 8),
    proposal: DEMO_PROPOSALS[n % DEMO_PROPOSALS.length] ?? "Simulated proposal",
    time: now,
    evaluatedAtMs: now,
    kind: "governance",
    verdict,
    isProof: verdict === "PASS",
    vortexAlignment: va,
    isVortex: verdict === "PASS" && va >= VORTEX_THRESHOLD,
    confidence: 0.5 + Math.random() * 0.45,
    composite: 0.4 + Math.random() * 0.5,
    resonance: 0.4 + Math.random() * 0.5,
    message: "A simulated evaluation, to show how a real one looks.",
    reason: null,
    tdf: String(Math.floor(5e12 + Math.random() * 9e11)),
    hash,
    pin: null,
    observedAt: now - 180_000,
    emittedAt: now - 180_000 - LIGHT_SECONDS * 1000,
    lightSeconds: LIGHT_SECONDS,
    solar: { xrayLong: 4e-7, xrayShort: 1e-9, kp: 2, spectralIndex: 0.3, activity: "unsettled" },
    simulated: true,
  };
}

interface Props {
  demo: boolean;
  filter: Filter;
  onFilter: (f: Filter) => void;
  onExitDemo: () => void;
}

export function Capsule({ demo, filter, onFilter, onExitDemo }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<CapsuleEngine | null>(null);
  const now = useNow(1000);

  const history = useDynamoHistory(!demo);
  const witnesses = useWitnessHistory(!demo);
  const noaa = useNoaa();

  const [paused, setPaused] = useState(true);
  const [demoEvals, setDemoEvals] = useState<Evaluation[]>([]);
  const [active, setActive] = useState<Active | null>(null);
  const [selected, setSelected] = useState<Evaluation | null>(null);
  const [sessionNew, setSessionNew] = useState(0);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [sheet, setSheet] = useState<"sun" | "evals" | null>(null);
  const [streamed, setStreamed] = useState(0);
  const [showingLive, setShowingLive] = useState(false);
  const [pendingLive, setPendingLive] = useState<Evaluation[]>([]);
  const seen = useRef(new Set<string>());
  /** First settled `/history` is the governance baseline, not a live arrival. */
  const historyBaselined = useRef(false);
  /** First real HTTP 200 from `/witness_history`, including an empty list, is not live. */
  const witnessBaselined = useRef(false);
  const liveQueue = useRef<Evaluation[]>([]);
  const holdLive = useRef(false);
  const nudge = useRef<(() => void) | null>(null);
  const replayIndex = useRef(0);
  const liveSession = useRef(false);
  const shownTotals = useRef<Summary | null>(null);
  // Structural sharing keeps `data` stable when a refetch changes nothing. Reading
  // `dataUpdatedAt` subscribes this render to that completed fetch.
  const historyUpdatedAt = history.dataUpdatedAt;
  const witnessUpdatedAt = witnesses.dataUpdatedAt;

  const witnessRows = witnesses.data?.rows ?? EMPTY_WITNESS_ROWS;
  const witnessOk = witnesses.data?.ok === true;
  const evaluations = useMemo(
    () => (demo ? demoEvals : mergeFeeds(history.data ?? [], witnessRows)),
    [demo, demoEvals, history.data, witnessRows],
  );
  const replayRun = useMemo(() => replaySinceLast(evaluations), [evaluations]);
  const replayReady = replayRun.length > 0;
  // Seed each feed's first settled payload before totals or `takeNew` read `seen`.
  // Otherwise `/history` resolving first makes a later first `/witness_history`
  // look like new live bursts, and the reverse would do the same to governance.
  // A 404, 5xx, or network fallback is not a witness baseline: only a real HTTP
  // 200 may seed `seen`. The completed fallback still lets governance play live.
  const historySettled = Boolean(history.data) && (history.isFetched || historyUpdatedAt > 0);
  const witnessFetched = witnesses.isFetched || witnessUpdatedAt > 0;
  if (!demo && historySettled && history.data && !historyBaselined.current) {
    for (const row of history.data) seen.current.add(row.key);
    historyBaselined.current = true;
  }
  if (!demo && witnessOk && !witnessBaselined.current) {
    for (const row of witnessRows) seen.current.add(row.key);
    witnessBaselined.current = true;
  }
  const demoSummary = useMemo(() => summarize(demoEvals), [demoEvals]);
  const summary = useMemo(() => {
    if (demo) return demoSummary;
    // The first payload is the baseline. Rows that arrive later stay out until they play.
    const unseen: Evaluation[] = [];
    if (seen.current.size > 0) {
      for (const evaluation of evaluations) {
        if (!evaluation.simulated && !seen.current.has(evaluation.key)) unseen.push(evaluation);
      }
    }
    const pendingIds = new Set(pendingLive.map((evaluation) => evaluation.key));
    const waiting = [
      ...pendingLive,
      ...unseen.filter((evaluation) => !pendingIds.has(evaluation.key)),
    ];
    // Arm on this render, including the one where the new rows are first in `evaluations`.
    if (waiting.length > 0 || showingLive || holdLive.current) liveSession.current = true;
    let loadedCount = 0;
    const loadedIds = new Set<string>();
    for (const evaluation of evaluations) {
      if (evaluation.simulated || loadedIds.has(evaluation.key)) continue;
      loadedIds.add(evaluation.key);
      loadedCount += 1;
    }
    const replayTotals = streamPanelTotals(evaluations, replayRun, streamed, waiting, false);
    if (!liveSession.current) return replayTotals;
    const next = streamPanelTotals(evaluations, replayRun, streamed, waiting, true);
    return stablePanelTotals(shownTotals.current, next, loadedCount);
  }, [demo, demoSummary, evaluations, pendingLive, replayRun, showingLive, streamed]);
  shownTotals.current = summary;
  const displayedTotals = useCountUpTotals(summary, paused);
  const readout = panelReadout(displayedTotals);
  const latest = evaluations[0];
  const lastProof = useMemo(() => evaluations.find((e) => e.isProof), [evaluations]);
  const activeEval = active ? evaluations.find((e) => e.key === active.key) : undefined;

  const liveSolar = useMemo(
    () => ({
      xrayLong: noaa.data?.long ?? latest?.solar.xrayLong ?? null,
      xrayShort: noaa.data?.short ?? latest?.solar.xrayShort ?? null,
      kp: noaa.data?.kp ?? latest?.solar.kp ?? null,
      observedAt: noaa.data?.observedAt ?? null,
    }),
    [noaa.data, latest],
  );
  // Only a replayed capsule carries the Sun back to its own snapshot. Live and waiting ticks show NOAA now.
  const replayOnSun = !paused && active?.mode === "replay" ? (activeEval ?? null) : null;
  const onSun = replayOnSun;
  const streamSolar = useMemo(() => solarOnStream(onSun, liveSolar), [onSun, liveSolar]);
  const readings: SunReadings = useMemo(() => {
    const series = noaa.data?.series ?? [];
    const kp = streamSolar.kp;
    return {
      xrayLong: streamSolar.xrayLong,
      xrayShort: streamSolar.xrayShort,
      kp,
      kpSource:
        kp === null
          ? null
          : streamSolar.kpFromEvent
            ? "event"
            : noaa.data?.kp != null
              ? "NOAA"
              : "Dynamo",
      spectralIndex: streamSolar.spectralIndex ?? latest?.solar.spectralIndex ?? null,
      spectralFromEvent: streamSolar.spectralFromEvent,
      xrayLongFromEvent: streamSolar.xrayLongFromEvent,
      xrayShortFromEvent: streamSolar.xrayShortFromEvent,
      activity: streamSolar.activity,
      observedAt: streamSolar.observedAt,
      series,
      markAt: streamSolar.xrayLongFromEvent ? seriesMark(series, streamSolar.observedAt) : null,
      noaa: noaa.isError ? "error" : noaa.data ? "ok" : "loading",
      fromEvent: streamSolar.xrayLongFromEvent || streamSolar.spectralFromEvent,
    };
  }, [noaa.data, noaa.isError, latest, streamSolar]);

  // --- engine lifecycle ---
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new CapsuleEngine(canvas);
    engine.setReducedMotion(true);
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // Gentle motion starts on its own unless the device asks for reduced motion.
  useEffect(() => {
    setPaused(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.setReducedMotion(paused || motion.matches);
      if (paused || document.hidden) engine.stop();
      else engine.start();
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    motion.addEventListener("change", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      motion.removeEventListener("change", sync);
    };
  }, [paused]);

  useEffect(() => {
    // During a replay the Sun wears that capsule's own snapshot; otherwise it shows the live GOES reading.
    const beams = replayOnSun ? streamSolar : null;
    const long = beams?.xrayLong ?? liveSolar.xrayLong;
    if (long === null) return;
    engineRef.current?.setSolar({
      xrayLong: long,
      xrayShort: beams ? beams.xrayShort : liveSolar.xrayShort,
      kp: (beams ? beams.kp : liveSolar.kp) ?? 2,
      spectralIndex: (beams ? beams.spectralIndex : null) ?? latest?.solar.spectralIndex ?? null,
      activity: beams?.activity ?? activityFromFlux(long),
    });
  }, [liveSolar, latest, replayOnSun, streamSolar]);

  const sealsRef = useRef<Record<string, { seal: Seal; note: string }>>({});
  const [seals, setSeals] = useState(sealsRef.current);
  useEffect(() => {
    let stop = false;
    const live = liveSolar.xrayLong;
    void (async () => {
      const next: Record<string, { seal: Seal; note: string }> = {};
      for (const evaluation of evaluations) {
        const seal = await sealSnapshot(evaluation.hash, evaluation.pin);
        next[evaluation.key] = {
          seal,
          note: seal === "match" ? revisedNote(evaluation.solar.xrayLong, live) : "",
        };
      }
      if (stop) return;
      sealsRef.current = next;
      setSeals(next);
    })();
    return () => {
      stop = true;
    };
  }, [evaluations, liveSolar.xrayLong]);

  // --- bursts: live, replay, demo ---
  const fire = useCallback((e: Evaluation, mode: Mode, index = 0, total = 0) => {
    const witness =
      e.kind === "witness"
        ? {
            band: e.witness?.advisoryBand ?? null,
            signed: e.witness?.signed ?? false,
            keyId: e.witness?.keyId ?? null,
          }
        : null;
    engineRef.current?.burst({
      id: e.id,
      verdict: e.verdict,
      time: e.time,
      tdf: e.tdf,
      vortexAlignment: witness ? null : e.vortexAlignment,
      mode,
      seal: sealsRef.current[e.key]?.seal ?? "open",
      ...(witness ? { witness } : {}),
    });
    setActive({ key: e.key, mode, index, total });
  }, []);

  useEffect(() => {
    if (demo || !history.data || !historyBaselined.current || !witnessFetched) return;
    // A successful witness payload is baselined during render. Until that 200
    // arrives, historical receipts are absent, so governance rows can still play.
    if (witnessOk && !witnessBaselined.current) return;
    const fresh = takeNew(evaluations, seen.current);
    if (fresh.length) {
      liveQueue.current = mergeLiveQueue(liveQueue.current, fresh);
      setPendingLive([...liveQueue.current]);
      // Hold the total of rows already played until each new one appears on the stream.
      setShowingLive(true);
    }
    holdLive.current = liveHoldAfterPoll(fresh.length, liveQueue.current.length);
    if (fresh.length) nudge.current?.();
  }, [
    demo,
    evaluations,
    history.data,
    history.isFetched,
    historyUpdatedAt,
    witnesses.data,
    witnesses.isFetched,
    witnessFetched,
    witnessOk,
    witnessUpdatedAt,
  ]);

  const demoCount = useRef(0);
  useEffect(() => {
    if (!demo || paused) return;
    const tick = () => {
      if (document.hidden) return;
      const e = simulate(demoCount.current++);
      setDemoEvals((prev) => [e, ...prev].slice(0, 100));
      setSessionNew((n) => n + 1);
      fire(e, "demo");
    };
    const first = window.setTimeout(tick, 800);
    const id = window.setInterval(tick, 4000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [demo, paused, fire]);

  const replayRef = useRef(replayRun);
  replayRef.current = replayRun;

  // Replay the latest stretch until a newer row arrives.
  // Fresh rows interrupt one at a time without restarting the pass: a poll that
  // changes the latest ten must not clear the card or the queue.
  // Pausing leaves `streamed` where the pass stopped. A chosen burst does not move it.
  useEffect(() => {
    if (demo || paused) return;
    if (!replayRef.current.length && !liveQueue.current.length) return;
    let timer = 0;
    const step = () => {
      if (document.hidden) return;
      const cue = playbackTick({
        queue: liveQueue.current,
        holdLive: holdLive.current,
        replay: replayRef.current,
        index: replayIndex.current,
      });
      liveQueue.current = cue.queue;
      replayIndex.current = cue.index;
      if (cue.kind === "live") {
        setPendingLive([...cue.queue]);
        setShowingLive(true);
        setSessionNew((n) => n + 1);
        fire(cue.evaluation, "live");
        return;
      }
      if (cue.kind !== "replay") return;
      setPendingLive([]);
      setShowingLive(false);
      setStreamed(cue.position);
      fire(cue.evaluation, "replay", cue.position, cue.total);
    };
    const arm = (delay: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        step();
        arm(3000);
      }, delay);
    };
    // A poll pulls the next live pulse forward without tearing down the pass.
    nudge.current = () => arm(100);
    arm(liveQueue.current.length ? 100 : 1500);
    return () => {
      nudge.current = null;
      window.clearTimeout(timer);
    };
  }, [paused, demo, fire, replayReady]);

  // Pass label for the status line: the prefix of this replay pass, oldest first.
  const replayTally = useMemo(
    () => (streamed > 0 ? replayPlayed(replayRun, streamed) : null),
    [streamed, replayRun],
  );

  // A chosen burst changes the Sun card only. The pass position, and so the totals, stay put.
  const replayOne = (e: Evaluation) => {
    setSelected(null);
    setSheet(null);
    fire(e, "replay", 0, 0);
  };

  const dynamoState = demo
    ? "ready"
    : history.isError && !history.data
      ? "error"
      : history.data
        ? "ready"
        : "loading";
  const dynamoStale = !demo && history.isError && !!history.data;

  let status = "Listening for Dynamo…";
  if (dynamoState === "error") status = "Dynamo unreachable — showing the NOAA-only Sun";
  else if (paused) status = "Still view · live stream paused on screen";
  else if (activeEval && active) {
    const v =
      activeEval.kind === "witness"
        ? witnessStreamLabel(activeEval)
        : VERDICT_META[activeEval.verdict].short + (activeEval.isVortex ? " + vortex" : "");
    status = streamStatus(
      active.mode,
      active.index,
      active.total,
      utcStamp(activeEval.time, false),
      v,
    );
  } else if (dynamoState === "ready") status = "Live · waiting for the next evaluation";

  const isLive = !paused && dynamoState === "ready" && !dynamoStale;
  // The departure clock follows the replayed capsule's own emission time, and is live otherwise.
  const departedAt = replayOnSun ? departureOf(replayOnSun) : now - LIGHT_SECONDS * 1000;
  const leftSun = utcTime(departedAt);
  const leftSunDate = utcDate(departedAt, true);

  const statusLine = (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p className="flex min-w-0 items-center gap-2 text-[13px]" role="status" aria-live="polite">
        <span
          className={cn(
            "size-2 shrink-0 rounded-full",
            isLive ? "animate-live bg-primary" : "bg-muted-foreground",
          )}
          aria-hidden="true"
        />
        <span
          key={active?.key ?? status}
          className={cn("truncate", active && !paused && "replay-now")}
          data-testid="capsule-status"
        >
          {status}
        </span>
      </p>
      <p className="hidden truncate pl-4 font-mono text-[11px] text-muted-foreground sm:block">
        {dynamoStale ? (
          "Dynamo feed interrupted"
        ) : replayTally && !paused ? (
          <span data-testid="replay-tally">
            This capsule · {replayTally.pass} {replayTally.pass === 1 ? "proof" : "proofs"} ·{" "}
            {replayTally.vortex} {replayTally.vortex === 1 ? "vortex" : "vortexes"}
          </span>
        ) : lastProof ? (
          `Last proof ${formatDuration(now - lastProof.time)} ago`
        ) : (
          ""
        )}
      </p>
    </div>
  );

  const evalsPanel = (
    <EvaluationsPanel
      evaluations={evaluations}
      totals={displayedTotals}
      filter={filter}
      onFilter={onFilter}
      onSelect={setSelected}
      activeKey={active?.key ?? null}
      sessionNew={sessionNew}
      now={now}
      state={dynamoState}
      onAir={paused ? null : (activeEval ?? null)}
    />
  );

  return (
    <main className="observatory relative h-dvh overflow-hidden bg-background text-foreground">
      <canvas
        ref={canvasRef}
        className="fixed inset-0 block h-full w-full"
        role="img"
        aria-label="Sun beams stream toward you in colours representing available X-ray readings and Dynamo's spectral index. Separate evaluation bursts carry their verdict colour. Vortexes fly out as spinning funnels: passed ones bright blue, ones that need revision muted lavender, rejected ones dim and red-edged. No decorative pinwheels or screen-wide flashes."
      />

      <div className="observatory-grid" aria-hidden="true" />
      <div className="orbital-guide" aria-hidden="true">
        <div className="orbit orbit-outer" />
        <div className="orbit orbit-middle" />
        <div className="orbit orbit-inner" />
        <span className="orbit-coordinate orbit-coordinate-top">SOL / 01</span>
        <span className="orbit-coordinate orbit-coordinate-bottom">149.6 × 10⁶ KM</span>
        <span className="orbit-cross orbit-cross-left">+</span>
        <span className="orbit-cross orbit-cross-right">+</span>
      </div>

      <div className="observatory-intro pointer-events-none absolute z-10">
        <p className="eyebrow text-primary">An oracle beyond ourselves</p>
        <h2>
          A source of truth.
          <br />
          <span>150 million km away.</span>
        </h2>
        {/* Proof badges live inside the intro so they sit under the heading at every viewport. */}
        <ProofBadges className="proof-badges mt-3 justify-center" />
      </div>

      <p className="calm-note pointer-events-none z-10">
        {paused
          ? "STILL VIEW · NO FLASHES · LIVE DATA"
          : "LIVE STREAM · REPLAYS UNTIL NEW DATA ARRIVES"}
      </p>

      {/* Top bar */}
      <header className="observatory-header pointer-events-none absolute inset-x-0 top-0 z-10 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4 md:grid-cols-[1fr_auto_1fr]">
        <div className="text-legible min-w-0">
          <h1 className="brand-title truncate">
            Light Capsule<span className="text-primary">.</span>
          </h1>
          <p className="eyebrow mt-1.5 truncate">0xRay / Solar observatory</p>
        </div>

        <div className="text-legible hidden text-center md:block">
          <p className="eyebrow">Light departed the Sun</p>
          <p className="mt-1 font-mono text-[18px] tabular-nums text-primary">
            {leftSun}
            <span className="ml-2 text-[11px] text-muted-foreground">{leftSunDate}</span>
          </p>
        </div>

        <div className="pointer-events-auto flex items-center justify-end gap-2">
          {demo ? (
            <Button variant="outline" size="sm" className="panel rounded-full" onClick={onExitDemo}>
              Demo · exit
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            className="panel rounded-full"
            aria-label={paused ? "Play gentle motion" : "Pause gentle motion"}
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? (
              <Play className="size-4" aria-hidden="true" />
            ) : (
              <Pause className="size-4" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{paused ? "Gentle motion" : "Still view"}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="panel rounded-full"
            aria-label="What you're seeing"
            onClick={() => setAboutOpen(true)}
          >
            <Info className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">What you're seeing</span>
          </Button>
        </div>
      </header>

      {/* Desktop: instrument panels either side of the Sun */}
      <aside className="instrument-panel solar-panel panel thin-scroll absolute z-10 overflow-y-auto p-5">
        <p className="instrument-index">
          <span>01 / SOLAR TELEMETRY</span>
          <span>↗</span>
        </p>
        <SunPanel readings={readings} now={now} />
        <div className="solar-footnote">
          <span className="eyebrow">Independent signal</span>
          <p>
            Measured sunlight.
            <br />
            Not another model’s opinion.
          </p>
          <span className="eyebrow">NOAA GOES / Dynamo</span>
        </div>
      </aside>

      <aside className="instrument-panel evaluation-panel panel absolute z-10 flex-col p-5">
        <p className="instrument-index">
          <span>02 / GOVERNANCE SIGNAL</span>
          <span>↗</span>
        </p>
        {evalsPanel}
      </aside>

      <div className="signal-timeline panel absolute z-10 flex-col gap-3 p-4">
        <p className="eyebrow">03 / Live stream</p>
        {statusLine}
        <Timeline
          evaluations={evaluations}
          activeKey={active?.key ?? null}
          now={now}
          onSelect={setSelected}
        />
      </div>

      {/* Phone and tablet: a dock that opens each panel */}
      <div className="mobile-dock panel absolute inset-x-3 bottom-3 z-10 flex flex-col gap-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p className="text-[13px] text-muted-foreground md:hidden">
          This light left the Sun at{" "}
          <span className="font-mono tabular-nums text-primary">{leftSun}</span> · {leftSunDate}
        </p>
        {statusLine}
        <div className="hidden sm:block">
          <Timeline
            evaluations={evaluations}
            activeKey={active?.key ?? null}
            now={now}
            onSelect={setSelected}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setSheet("sun")}
            className="flex items-center gap-3 rounded-lg border bg-secondary/60 px-3 py-2.5 text-left transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Activity className="size-4 shrink-0 text-xray-long" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block font-display text-2xl leading-none">
                {flareClass(readings.xrayLong)}
              </span>
              <span className="mt-1 block truncate text-[12px] text-muted-foreground">
                {readings.fromEvent ? "This capsule" : "The Sun now"}
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSheet("evals")}
            className="flex items-center gap-3 rounded-lg border bg-secondary/60 px-3 py-2.5 text-left transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ListChecks className="size-4 shrink-0 text-pass" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block font-display text-2xl leading-none tabular-nums">
                {dynamoState !== "ready" ? "–" : readout.proofs}
                <span className="text-base text-muted-foreground">
                  {dynamoState !== "ready" ? "" : ` / ${readout.evaluated}`}
                </span>
              </span>
              <span className="mt-1 block truncate text-[12px] text-muted-foreground">
                {"Proofs · evaluations"}
              </span>
            </span>
          </button>
        </div>
      </div>

      <Sheet open={sheet !== null} onOpenChange={(open) => (open ? undefined : setSheet(null))}>
        <SheetContent
          side="bottom"
          className="panel flex h-[86dvh] flex-col rounded-b-none p-5 xl:hidden"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>
              {sheet === "sun"
                ? readings.fromEvent
                  ? "This capsule"
                  : "The Sun now"
                : "Evaluations"}
            </SheetTitle>
            <SheetDescription>
              {sheet === "sun" ? "Live solar readings from NOAA." : "Dynamo's recent evaluations."}
            </SheetDescription>
          </SheetHeader>
          {sheet === "sun" ? (
            <div className="thin-scroll overflow-y-auto pt-4">
              <SunPanel readings={readings} now={now} />
            </div>
          ) : sheet === "evals" ? (
            <div className="flex min-h-0 flex-1 flex-col pt-4">{evalsPanel}</div>
          ) : null}
        </SheetContent>
      </Sheet>

      <AboutSheet open={aboutOpen} onOpenChange={setAboutOpen} />
      <EvaluationDetail
        evaluation={selected}
        seal={selected ? seals[selected.key] : undefined}
        onClose={() => setSelected(null)}
        onReplay={replayOne}
      />
    </main>
  );
}
