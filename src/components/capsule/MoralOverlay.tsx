import { hasMoral, type MoralOverlay } from "@/lib/capsule/types";
import type { Evaluation } from "@/lib/capsule/feed";
import { cn } from "@/lib/utils";

const fmt = (v: number | null | undefined, digits = 3) =>
  v === null || v === undefined ? "—" : v.toFixed(digits);

function Chips({ items, tone, empty }: { items: string[]; tone: string; empty: string }) {
  if (items.length === 0) return <span className="text-[11px] text-muted-foreground">{empty}</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {items.map((item) => (
        <span
          key={item}
          className={cn("rounded-full border px-1.5 py-0.5 font-mono text-[10px]", tone)}
        >
          {item}
        </span>
      ))}
    </span>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="truncate text-[10px] uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd className="font-mono text-[12px] tabular-nums">{value}</dd>
    </div>
  );
}

/** Compact Trinitarium moral overlay for the capsule on the Sun. */
export function MoralSummary({ evaluation }: { evaluation: Evaluation | null }) {
  const m = evaluation?.moral;
  if (!evaluation) return null;
  return (
    <div className="mt-3 border-t border-border/60 pt-2.5" data-testid="moral-summary">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono text-[10px] uppercase tracking-widest text-spectral">
          Trinitarium moral overlay
        </span>
        {m?.tension ? (
          <span className="font-mono text-[10px] text-muted-foreground">tension {m.tension}</span>
        ) : null}
      </div>
      {hasMoral(m) && m ? (
        <>
          <dl className="mt-2 grid grid-cols-4 gap-2">
            <Cell label="Moral" value={fmt(m.moralScore, 2)} />
            <Cell label="Virtue" value={fmt(m.virtueAlignment, 2)} />
            <Cell label="Harm" value={fmt(m.harmPotential, 2)} />
            <Cell label="Intent" value={fmt(m.intentAlignment, 2)} />
          </dl>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Chips
              items={m.detectedVirtues}
              tone="border-pass/35 text-pass"
              empty="no virtues flagged"
            />
            <Chips
              items={m.detectedConcerns}
              tone="border-revise/35 text-revise"
              empty="no concerns flagged"
            />
          </div>
        </>
      ) : (
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          {evaluation.simulated
            ? "Simulated capsule — no moral overlay."
            : "No moral overlay on this capsule."}
        </p>
      )}
    </div>
  );
}

function Meter({ label, value }: { label: string; value: number | null }) {
  const v = value === null ? 0 : Math.max(0, Math.min(1, value));
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] text-muted-foreground">{label}</span>
        <span className="font-mono text-[13px] tabular-nums">{fmt(value)}</span>
      </div>
      <div className="relative mt-1.5 h-1.5 rounded-full bg-input">
        <span
          className="absolute inset-y-0 left-0 rounded-full bg-spectral"
          style={{ width: `${v * 100}%` }}
        />
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-all font-mono text-[13px] tabular-nums">{value}</dd>
    </div>
  );
}

/** Full Trinitarium moral overlay and engine breakdown for the detail view. */
export function MoralBreakdown({
  moral: m,
  simulated,
}: {
  moral: MoralOverlay | undefined;
  simulated: boolean;
}) {
  return (
    <div data-testid="moral-breakdown">
      <h3 className="eyebrow">Trinitarium moral overlay</h3>
      {hasMoral(m) && m ? (
        <>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <Meter label="Moral score" value={m.moralScore} />
            <Meter label="Virtue alignment" value={m.virtueAlignment} />
            <Meter label="Harm potential" value={m.harmPotential} />
            <Meter label="Intent alignment" value={m.intentAlignment} />
            <Meter label="Gematria fusion" value={m.gematriaFusion} />
            <Meter label="Fusion sealed" value={m.fusionSealed} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Chips
              items={m.detectedVirtues}
              tone="border-pass/35 text-pass"
              empty="no virtues flagged"
            />
            <Chips
              items={m.detectedConcerns}
              tone="border-revise/35 text-revise"
              empty="no concerns flagged"
            />
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3">
            <Fact label="Moral-numerological tension" value={m.tension ?? "—"} />
            <Fact label="Sacred text affinity" value={fmt(m.sacredTextAffinity)} />
            <Fact label="7D verdict" value={m.fullBox7DVerdict ?? "—"} />
            <Fact label="7D composite" value={fmt(m.fullBox7DComposite)} />
            <Fact label="Hybrid 4D composite" value={fmt(m.hybrid4DComposite)} />
            <Fact label="Calibrated wave 4D" value={fmt(m.calibratedWave4DComposite)} />
            <Fact
              label="Gematria TDF"
              value={m.gematriaTDF === null ? "—" : String(m.gematriaTDF)}
            />
            <Fact label="Gematria resonance" value={fmt(m.gematriaResonance)} />
            <Fact label="Solar gematria resonance" value={fmt(m.solarGematriaResonance)} />
            <Fact label="Score spec" value={m.scoreSpecVersion ?? "—"} />
            <Fact label="Embedder" value={m.embedder ?? "—"} />
          </dl>
        </>
      ) : (
        <p className="mt-2 text-[13px] text-muted-foreground">
          {simulated
            ? "Simulated capsule — no moral overlay."
            : "This capsule carried no moral overlay."}
        </p>
      )}
    </div>
  );
}
