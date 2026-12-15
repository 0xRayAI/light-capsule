import { Check, CircleHelp, RotateCcw, X, type LucideIcon } from "lucide-react";

import type { Verdict } from "@/lib/capsule/feed";
import { cn } from "@/lib/utils";

interface VerdictMeta {
  label: string;
  short: string;
  Icon: LucideIcon;
  text: string;
  dot: string;
  soft: string;
}

export const VERDICT_META: Record<Verdict, VerdictMeta> = {
  PASS: {
    label: "Pass · proof",
    short: "Pass",
    Icon: Check,
    text: "text-pass",
    dot: "bg-pass",
    soft: "bg-pass/12 border-pass/35",
  },
  NEEDS_REVISION: {
    label: "Needs revision",
    short: "Revise",
    Icon: RotateCcw,
    text: "text-revise",
    dot: "bg-revise",
    soft: "bg-revise/12 border-revise/35",
  },
  REJECT: {
    label: "Reject",
    short: "Reject",
    Icon: X,
    text: "text-reject",
    dot: "bg-reject",
    soft: "bg-reject/12 border-reject/35",
  },
  UNKNOWN: {
    label: "No verdict",
    short: "Unknown",
    Icon: CircleHelp,
    text: "text-muted-foreground",
    dot: "bg-muted-foreground",
    soft: "bg-muted border-border",
  },
};

export function VerdictBadge({
  verdict,
  long = false,
  className,
}: {
  verdict: Verdict;
  long?: boolean;
  className?: string;
}) {
  const m = VERDICT_META[verdict];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] font-medium uppercase tracking-wider",
        m.soft,
        m.text,
        className,
      )}
    >
      <m.Icon className="size-3" aria-hidden="true" />
      {long ? m.label : m.short}
    </span>
  );
}
