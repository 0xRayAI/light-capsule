import {
  utcStamp,
  utcTime,
  witnessSignatureLabel,
  type Evaluation,
  type Verdict,
} from "@/lib/capsule/feed";
import { cn } from "@/lib/utils";

import { VERDICT_META } from "./verdict";

const LANE: Record<Verdict, number> = { PASS: 0, NEEDS_REVISION: 1, UNKNOWN: 1, REJECT: 2 };
const LANES = ["Pass", "Revise", "Reject"] as const;

interface Props {
  evaluations: Evaluation[];
  activeKey: string | null;
  now: number;
  onSelect: (e: Evaluation) => void;
}

/** Every evaluation in the window, placed by time. A visual shortcut; the list is the accessible route. */
export function Timeline({ evaluations, activeKey, now, onSelect }: Props) {
  const oldest = evaluations.at(-1);
  if (!oldest) return null;
  const from = oldest.time;
  const span = Math.max(60_000, now - from);
  const hours: number[] = [];
  for (let h = Math.ceil(from / 3_600_000) * 3_600_000; h < now; h += 3_600_000) hours.push(h);
  const step = Math.max(1, Math.ceil(hours.length / 8));

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3" aria-hidden="true">
      <div className="grid grid-rows-3 font-mono text-[10px] uppercase leading-4 tracking-widest text-muted-foreground">
        {LANES.map((l) => (
          <span key={l}>{l}</span>
        ))}
      </div>
      <div className="relative h-12">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="absolute inset-x-0 h-px bg-border"
            style={{ top: `${i * 16 + 8}px` }}
          />
        ))}
        {evaluations.map((e) => {
          const active = e.key === activeKey;
          const witness = e.kind === "witness";
          return (
            <button
              key={e.key}
              type="button"
              tabIndex={-1}
              title={
                witness
                  ? `${utcStamp(e.time)} · ${e.witness?.advisoryBand ?? "WITNESS"} · ${witnessSignatureLabel(e.witness)}`
                  : `${utcStamp(e.time)} · ${VERDICT_META[e.verdict].label}${e.isVortex ? " · vortex" : ""}`
              }
              onClick={() => onSelect(e)}
              style={{
                left: `${((e.time - from) / span) * 100}%`,
                top: witness ? "calc(100% - 2px)" : `${LANE[e.verdict] * 16 + 8}px`,
              }}
              className="absolute -ml-2 -mt-2 flex size-4 items-center justify-center"
            >
              {active ? <span key={e.key} className="replay-ring" /> : null}
              <span
                className={cn(
                  "block transition-transform",
                  witness ? "rounded-[1px] bg-witness" : "rounded-full",
                  !witness && VERDICT_META[e.verdict].dot,
                  !witness &&
                    e.isVortex &&
                    "ring-1 ring-vortex ring-offset-1 ring-offset-background",
                  active
                    ? "size-3 scale-125 shadow-(--glow-sun)"
                    : "size-1.5 opacity-80 hover:scale-150 hover:opacity-100",
                )}
              />
            </button>
          );
        })}
      </div>
      <span />
      <div className="relative mt-1 h-4 font-mono text-[10px] text-muted-foreground">
        {hours
          .filter((_, i) => i % step === 0)
          .map((h) => (
            <span
              key={h}
              className="absolute -translate-x-1/2"
              style={{ left: `${((h - from) / span) * 100}%` }}
            >
              {utcTime(h, false)}
            </span>
          ))}
        <span className="absolute right-0 bg-background/60 pl-1 text-foreground">now</span>
      </div>
    </div>
  );
}
