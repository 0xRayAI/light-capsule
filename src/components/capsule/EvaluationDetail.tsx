import { Play, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  VORTEX_THRESHOLD,
  flareClass,
  utcDate,
  utcStamp,
  utcTime,
  witnessObservedLabel,
  witnessSignatureLabel,
  type Evaluation,
} from "@/lib/capsule/feed";
import { BASE_V2_REGISTRY, NEAR_REGISTRY, type Seal } from "@/lib/capsule/seal";

import { MoralBreakdown } from "./MoralOverlay";
import { VerdictBadge } from "./verdict";
import { WitnessMark } from "./WitnessMark";

function Meter({
  label,
  value,
  mark,
  tone,
}: {
  label: string;
  value: number | null;
  mark?: number;
  tone: string;
}) {
  const v = value === null ? 0 : Math.max(0, Math.min(1, value));
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] text-muted-foreground">{label}</span>
        <span className="font-mono text-[13px] tabular-nums">
          {value === null ? "—" : value.toFixed(3)}
        </span>
      </div>
      <div className="relative mt-1.5 h-1.5 rounded-full bg-input">
        <span
          className={`absolute inset-y-0 left-0 rounded-full ${tone}`}
          style={{ width: `${v * 100}%` }}
        />
        {mark !== undefined ? (
          <span
            className="absolute -inset-y-1 w-px bg-foreground/70"
            style={{ left: `${mark * 100}%` }}
          />
        ) : null}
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

interface Props {
  evaluation: Evaluation | null;
  seal?: { seal: Seal; note: string } | undefined;
  onClose: () => void;
  onReplay: (e: Evaluation) => void;
}

function sealWords(seal: Seal | undefined): string {
  if (seal === "match") return "green ring — pinned snapshot matches";
  if (seal === "diff") return "hash does not match this snapshot";
  return "hollow ring — no snapshot hash";
}

export function EvaluationDetail({ evaluation: e, seal, onClose, onReplay }: Props) {
  const witness = e?.kind === "witness";
  return (
    <Dialog open={e !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      {e ? (
        <DialogContent className="panel thin-scroll max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader className="text-left">
            <div className="flex flex-wrap items-center gap-2">
              {witness ? <WitnessMark evaluation={e} /> : <VerdictBadge verdict={e.verdict} long />}
              {e.isVortex ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-vortex/35 bg-vortex/10 px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider text-vortex">
                  <Sparkles className="size-3" aria-hidden="true" /> Vortex
                </span>
              ) : null}
              {e.simulated ? (
                <span className="rounded-full border px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Simulated
                </span>
              ) : null}
            </div>
            <DialogTitle className="pt-2 font-display text-3xl font-normal leading-tight">
              {witness ? e.proposal || "Solar witness" : e.proposal || "Untitled proposal"}
            </DialogTitle>
            <DialogDescription>
              {witness
                ? `Witnessed ${utcDate(e.time, true)} at ${utcTime(e.time)}. ${witnessObservedLabel(e.observedAt)}.`
                : `Evaluated ${utcDate(e.time, true)} at ${utcTime(e.time)}${e.reason ? ` — ${e.reason}` : ""}`}
            </DialogDescription>
          </DialogHeader>

          {e.message ? (
            <blockquote className="border-l-2 border-primary/60 pl-4 font-display text-xl italic leading-snug text-foreground/90">
              {e.message}
            </blockquote>
          ) : null}

          {witness ? (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3" data-testid="witness-detail">
              <Fact label="Advisory band" value={e.witness?.advisoryBand ?? "—"} />
              <Fact label="Signature" value={witnessSignatureLabel(e.witness)} />
              <Fact label="Signing key" value={e.witness?.keyId ?? "—"} />
              <Fact label="NOAA observed" value={e.observedAt ? utcStamp(e.observedAt) : "—"} />
              <Fact
                label="X-ray flux"
                value={
                  e.solar.xrayLong === null
                    ? "—"
                    : `${flareClass(e.solar.xrayLong)} · ${e.solar.xrayLong.toExponential(2)}`
                }
              />
              <Fact label="Kp" value={e.solar.kp === null ? "—" : String(e.solar.kp)} />
              <Fact
                label="Proton flux"
                value={
                  e.witness?.protonFlux === null || e.witness?.protonFlux === undefined
                    ? "—"
                    : e.witness.protonFlux.toExponential(2)
                }
              />
              <Fact
                label="IMF Bz"
                value={
                  e.witness?.imfBz === null || e.witness?.imfBz === undefined
                    ? "—"
                    : `${e.witness.imfBz}${e.witness.bzSource ? ` · ${e.witness.bzSource}` : ""}`
                }
              />
            </dl>
          ) : null}

          {witness ? null : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Meter label="Confidence" value={e.confidence} tone="bg-primary" />
                <Meter label="Composite score" value={e.composite} tone="bg-primary" />
                <Meter label="Solar resonance" value={e.resonance} tone="bg-xray-long" />
                <Meter
                  label="Vortex alignment"
                  value={e.vortexAlignment}
                  mark={VORTEX_THRESHOLD}
                  tone="bg-vortex"
                />
              </div>

              <div>
                <h3 className="eyebrow">Pinned to this sunlight</h3>
                <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3">
                  <Fact label="Left the Sun" value={e.emittedAt ? utcStamp(e.emittedAt) : "—"} />
                  <Fact
                    label="Measured by NOAA"
                    value={e.observedAt ? utcStamp(e.observedAt) : "—"}
                  />
                  <Fact
                    label="X-ray long"
                    value={
                      e.solar.xrayLong === null
                        ? "—"
                        : `${flareClass(e.solar.xrayLong)} · ${e.solar.xrayLong.toExponential(2)}`
                    }
                  />
                  <Fact
                    label="Kp · spectral index"
                    value={`${e.solar.kp ?? "—"} · ${e.solar.spectralIndex?.toFixed(3) ?? "—"}`}
                  />
                  <Fact label="Solar reference TDF" value={e.tdf ?? "—"} />
                  <Fact label="Snapshot hash" value={e.hash ?? "—"} />
                  <Fact
                    label="Seal"
                    value={
                      seal ? `${sealWords(seal.seal)}${seal.note ? ` · ${seal.note}` : ""}` : "—"
                    }
                  />
                  <Fact label="Base v2" value={BASE_V2_REGISTRY} />
                  <Fact label="NEAR" value={NEAR_REGISTRY} />
                </dl>
              </div>

              <MoralBreakdown moral={e.moral} simulated={e.simulated} />
            </>
          )}

          <div className="flex justify-end">
            <Button onClick={() => onReplay(e)}>
              <Play className="size-4" aria-hidden="true" /> Show on the Sun
            </Button>
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
