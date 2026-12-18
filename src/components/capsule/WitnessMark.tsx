import { witnessSignatureLabel, type AdvisoryBand, type Evaluation } from "@/lib/capsule/feed";
import { cn } from "@/lib/utils";

const BAND_CLASS: Record<AdvisoryBand, string> = {
  QUIET: "border-band-quiet/40 bg-band-quiet/12 text-band-quiet",
  MODERATE: "border-band-moderate/40 bg-band-moderate/12 text-band-moderate",
  ACTIVE: "border-band-active/40 bg-band-active/12 text-band-active",
  STORM: "border-band-storm/40 bg-band-storm/12 text-band-storm",
};

/** Advisory band and Ed25519 mark for a witness. Not a governance verdict badge. */
export function WitnessMark({
  evaluation,
  className,
}: {
  evaluation: Evaluation;
  className?: string;
}) {
  const band = evaluation.witness?.advisoryBand;
  return (
    <span
      data-testid="witness-mark"
      className={cn("inline-flex min-w-0 items-center gap-1.5", className)}
    >
      <span
        className={cn(
          "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-medium uppercase tracking-wider",
          band ? BAND_CLASS[band] : "border-witness/40 bg-witness/12 text-witness",
        )}
      >
        {band ?? "Witness"}
      </span>
      <span className="truncate font-mono text-[11px] tracking-wide text-witness">
        {witnessSignatureLabel(evaluation.witness)}
      </span>
    </span>
  );
}
