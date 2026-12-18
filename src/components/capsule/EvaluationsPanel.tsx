import { Sparkles } from "lucide-react";

import {
  formatDuration,
  historyWindow,
  lastCapsuleAge,
  panelReadout,
  utcStamp,
  witnessObservedLabel,
  type Evaluation,
  type Summary,
} from "@/lib/capsule/feed";
import { cn } from "@/lib/utils";

import { MoralSummary } from "./MoralOverlay";
import { VerdictBadge } from "./verdict";
import { WitnessMark } from "./WitnessMark";

export const FILTERS = ["all", "pass", "revise", "reject", "vortex"] as const;
export type Filter = (typeof FILTERS)[number];

export function matchesFilter(e: Evaluation, f: Filter): boolean {
  if (e.kind === "witness") return f === "all";
  switch (f) {
    case "pass":
      return e.verdict === "PASS";
    case "reject":
      return e.verdict === "REJECT";
    case "revise":
      return e.verdict === "NEEDS_REVISION" || e.verdict === "UNKNOWN";
    case "vortex":
      return e.isVortex;
    default:
      return true;
  }
}

const FILTER_LABEL: Record<Filter, string> = {
  all: "All",
  pass: "Proofs",
  revise: "Revise",
  reject: "Reject",
  vortex: "Vortex",
};

interface Props {
  evaluations: Evaluation[];
  /** The shared stream total. Stats, the bar, and the filter chips all read it. */
  totals: Summary;
  filter: Filter;
  onFilter: (f: Filter) => void;
  onSelect: (e: Evaluation) => void;
  activeKey: string | null;
  sessionNew: number;
  now: number;
  state: "loading" | "ready" | "error";
  /** The evaluation currently shown on the Sun. */
  onAir: Evaluation | null;
}

export function EvaluationsPanel({
  evaluations,
  totals,
  filter,
  onFilter,
  onSelect,
  activeKey,
  sessionNew,
  now,
  state,
  onAir,
}: Props) {
  const shown = evaluations.filter((e) => matchesFilter(e, filter));
  const readout = panelReadout(totals);
  const pct = (n: number) => (readout.evaluated ? `${(n / readout.evaluated) * 100}%` : "0%");
  // Headline: how long ago the newest capsule arrived. Ticks with `now` every second.
  const lastAge = state === "ready" ? lastCapsuleAge(evaluations, now) : null;
  const lastText = lastAge === null ? "" : `Last capsule ${formatDuration(lastAge)} ago`;
  // Secondary: the span of loaded history, shown in the muted caption under the verdict bar.
  const span = state === "ready" ? historyWindow(evaluations, now) : null;
  const windowText = span === null ? "" : `${formatDuration(span)} window`;

  return (
    <section aria-labelledby="evals-title" className="flex min-h-0 flex-1 flex-col gap-4">
      <header className="flex items-baseline justify-between gap-3">
        <h2 id="evals-title" className="eyebrow">
          Evaluations
        </h2>
        <p className="font-mono text-[11px] text-muted-foreground" data-testid="last-capsule">
          {lastText}
        </p>
      </header>

      <div className="grid grid-cols-3 gap-3">
        <Stat value={readout.proofs} label="Proofs" tone="text-pass" pending={state !== "ready"} />
        <Stat
          value={readout.vortexes}
          label="Vortexes"
          tone="text-vortex"
          pending={state !== "ready"}
        />
        <Stat
          value={readout.evaluated}
          label="Evaluated"
          tone="text-foreground"
          pending={state !== "ready"}
        />
      </div>

      <div>
        <div
          className="flex h-1.5 overflow-hidden rounded-full bg-input"
          role="img"
          aria-label={
            readout.bar.witness
              ? `${readout.bar.pass} pass, ${readout.bar.revise} need revision, ${readout.bar.reject} rejected, ${readout.bar.witness} witnessed`
              : `${readout.bar.pass} pass, ${readout.bar.revise} need revision, ${readout.bar.reject} rejected`
          }
        >
          <span className="bg-pass" style={{ width: pct(readout.bar.pass) }} />
          <span className="bg-revise" style={{ width: pct(readout.bar.revise) }} />
          <span className="bg-reject" style={{ width: pct(readout.bar.reject) }} />
          <span className="bg-witness" style={{ width: pct(readout.bar.witness) }} />
        </div>
        <p className="mt-2 text-[12px] text-muted-foreground">
          {windowText ? <span data-testid="history-window">{windowText}. </span> : null}
          {sessionNew > 0 ? (
            <span className="text-foreground">{sessionNew} new since you arrived. </span>
          ) : null}
          The numbers follow the evaluations still loaded. A live evaluation raises that total when
          it plays, and replaying the latest capsules does not pull the totals backwards.
        </p>
        {onAir ? (
          <div
            className="mt-3 rounded-md border border-primary/40 bg-accent/50 px-3 py-2.5"
            data-testid="on-air"
          >
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-widest text-primary">
                On the Sun now
              </span>
              <time className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground">
                {utcStamp(onAir.time)}
              </time>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              {onAir.kind === "witness" ? (
                <WitnessMark evaluation={onAir} />
              ) : (
                <VerdictBadge verdict={onAir.verdict} />
              )}
              {onAir.kind !== "witness" && onAir.isVortex ? (
                <span className="font-mono text-[11px] text-vortex">
                  vortex {onAir.vortexAlignment.toFixed(2)}
                </span>
              ) : null}
            </div>
            {onAir.kind === "witness" ? (
              <p
                className="mt-1.5 font-mono text-[11px] text-muted-foreground"
                data-testid="witness-noaa"
              >
                {witnessObservedLabel(onAir.observedAt)}
              </p>
            ) : null}
            <p className="mt-1.5 line-clamp-1 text-[13px] text-foreground/90">
              {onAir.kind === "witness"
                ? onAir.proposal || "Solar witness"
                : onAir.proposal || "Untitled proposal"}
            </p>
            {onAir.kind === "witness" ? null : <MoralSummary evaluation={onAir} />}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter evaluations">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => onFilter(f)}
            className={cn(
              "rounded-full border px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              filter === f
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted-foreground hover:bg-accent hover:text-accent-foreground",
            )}
          >
            {FILTER_LABEL[f]}{" "}
            {state === "ready" ? (
              <span className="tabular-nums opacity-70" data-testid={`filter-${f}`}>
                {readout.chips[f]}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <div className="thin-scroll -mx-2 min-h-0 flex-1 overflow-y-auto px-2">
        {state === "loading" ? (
          <p className="py-8 text-center text-[13px] text-muted-foreground">
            Listening for Dynamo…
          </p>
        ) : state === "error" && evaluations.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-muted-foreground">
            Dynamo can't be reached right now. The Sun above is still live from NOAA; evaluations
            will appear when the feed returns.
          </p>
        ) : shown.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-muted-foreground">
            Nothing matches this filter yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {shown.map((e) => (
              <li key={e.key}>
                <button
                  type="button"
                  onClick={() => onSelect(e)}
                  aria-current={activeKey === e.key ? "true" : undefined}
                  className={cn(
                    "group w-full rounded-lg border border-transparent px-2.5 py-2 text-left transition-colors hover:bg-accent/70 focus-visible:outline-2 focus-visible:outline-ring",
                    activeKey === e.key && "border-primary/40 bg-accent/60",
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <time
                      dateTime={new Date(e.time).toISOString()}
                      className="font-mono text-[12px] tabular-nums text-muted-foreground"
                    >
                      {utcStamp(e.time)}
                    </time>
                    {e.kind === "witness" ? (
                      <WitnessMark evaluation={e} />
                    ) : (
                      <VerdictBadge verdict={e.verdict} />
                    )}
                    {e.kind !== "witness" && e.isVortex ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-vortex">
                        <Sparkles className="size-3" aria-hidden="true" />
                        <span className="sr-only">Vortex, alignment </span>
                        {e.vortexAlignment.toFixed(2)}
                      </span>
                    ) : null}
                    {activeKey === e.key ? (
                      <span className="ml-auto font-mono text-[10px] uppercase tracking-widest text-primary">
                        on the Sun
                      </span>
                    ) : null}
                  </div>
                  {e.kind === "witness" ? (
                    <p
                      className="mt-1 font-mono text-[11px] text-muted-foreground"
                      data-testid="witness-noaa"
                    >
                      {witnessObservedLabel(e.observedAt)}
                    </p>
                  ) : null}
                  <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-foreground/90">
                    {e.kind === "witness"
                      ? e.proposal || "Solar witness"
                      : e.proposal || "Untitled proposal"}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function Stat({
  value,
  label,
  tone,
  pending,
}: {
  value: number;
  label: string;
  tone: string;
  pending: boolean;
}) {
  return (
    <div>
      <p
        data-testid={`stat-${label.toLowerCase()}`}
        className={cn("font-display text-5xl leading-none tabular-nums", tone)}
      >
        {pending ? "–" : value}
      </p>
      <p className="mt-1.5 text-[12px] text-muted-foreground">{label}</p>
    </div>
  );
}
