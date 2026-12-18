import { BookOpen, Github, ShieldCheck } from "lucide-react";

import { LINKS } from "@/lib/capsule/links";
import { cn } from "@/lib/utils";

const badge =
  "pointer-events-auto inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** Lean 4 Verified and Riemann Overlay Bridged Proof badges, plus Docs and Repo links. */
export function ProofBadges({ className }: { className?: string }) {
  return (
    <nav
      aria-label="Proofs, docs, and source"
      className={cn("flex flex-wrap items-center gap-1.5", className)}
    >
      <a
        className={cn(badge, "border-pass/40 bg-pass/10 text-pass hover:bg-pass/20")}
        href={LINKS.lean}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="badge-lean"
        title="Dynamo core arithmetic checked in Lean 4"
      >
        <ShieldCheck className="size-3" aria-hidden="true" /> Lean 4 Verified
      </a>
      <a
        className={cn(badge, "border-vortex/40 bg-vortex/10 text-vortex hover:bg-vortex/20")}
        href={LINKS.riemann}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="badge-riemann"
        title="Riemann limit-frame bridge, checked in Lean 4"
      >
        <ShieldCheck className="size-3" aria-hidden="true" /> Riemann Overlay Bridged Proof
      </a>
      <a
        className={cn(
          badge,
          "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
        )}
        href={LINKS.docs}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="link-docs"
      >
        <BookOpen className="size-3" aria-hidden="true" /> Docs
      </a>
      <a
        className={cn(
          badge,
          "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
        )}
        href={LINKS.repo}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="link-repo"
      >
        <Github className="size-3" aria-hidden="true" /> Repo
      </a>
    </nav>
  );
}
