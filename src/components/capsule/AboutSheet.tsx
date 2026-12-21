import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

import { LINKS } from "@/lib/capsule/links";

import { ProofBadges } from "./ProofBadges";
import { VerdictBadge } from "./verdict";

function Swatch({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className={`mt-1.5 size-2.5 shrink-0 rounded-full ${className}`} aria-hidden="true" />
      <span>{children}</span>
    </li>
  );
}

export function AboutSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        className="panel thin-scroll w-[min(92vw,440px)] overflow-y-auto rounded-none sm:max-w-none"
      >
        <SheetHeader className="text-left">
          <p className="eyebrow">What you're seeing</p>
          <SheetTitle className="font-display text-4xl font-normal leading-none">
            Measured light, pinned.
          </SheetTitle>
          <SheetDescription className="text-[15px] leading-relaxed">
            Dynamo is 0xRay's governance oracle. It scores decisions against the measured state of
            the Sun instead of opinion, so AI has a source of truth outside itself.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-7 text-[14px] leading-relaxed text-foreground/90">
          <section>
            <h3 className="eyebrow mb-3">The solar instruments</h3>
            <ul className="space-y-2.5">
              <Swatch className="bg-xray-long">
                <b className="font-medium">Orange</b> — long-band X-rays (0.1–0.8 nm), measured by
                NOAA's GOES satellite. The chart shows the measured flux, not the brightness of the
                illustration.
              </Swatch>
              <Swatch className="bg-xray-short">
                <b className="font-medium">Blue</b> — short-band X-rays (0.05–0.4 nm), also from
                GOES.
              </Swatch>
              <Swatch className="bg-spectral">
                <b className="font-medium">Pink</b> — the spectral index. This one is computed by
                Dynamo, not NOAA.
              </Swatch>
            </ul>
            <p className="mt-3 text-muted-foreground">
              The planetary Kp index measures geomagnetic activity. Sunlight takes about 499 seconds
              to arrive. The Sun is an illustration driven by these readings, not a live photograph.
              Continuous tapered beams stream toward you: their strength and speed respond to the
              available readings. Orange and blue represent the two X-ray bands; pink represents
              Dynamo's computed index, not a third measured band. These colours are visual labels,
              not the actual colours of X-rays. Missing readings produce no beams for that signal.
            </p>
          </section>

          <section>
            <h3 className="eyebrow mb-3">The evaluations</h3>
            <p>
              Separate from the reading-driven Sun beams, only evaluation data produces bursts or
              spinning funnels—no decorative pinwheels. There are two kinds of burst: every
              evaluation erupts in its verdict colour, largest for a proof, with a labelled marker;
              a vortex (alignment 0.75 or more) flies out as a spinning funnel labelled ✦ vortex
              with its score and verdict. Passed vortexes stay bright blue; vortexes that need
              revision are muted lavender; rejected vortexes are dim with red edges. Nothing flashes
              across the whole screen.
            </p>
            <ul className="mt-3 space-y-2">
              <li className="flex items-center gap-3">
                <VerdictBadge verdict="PASS" /> A proof.
              </li>
              <li className="flex items-center gap-3">
                <VerdictBadge verdict="NEEDS_REVISION" /> A proposal to revise.
              </li>
              <li className="flex items-center gap-3">
                <VerdictBadge verdict="REJECT" /> A rejected proposal.
              </li>
            </ul>
            <p className="mt-3 text-muted-foreground">
              Open any evaluation to see the snapshot hash and solar reference it was pinned to. A
              matching hash is a green ring. A row with no hash is a hollow ring. A later NOAA
              change of that window is a note, not a failed page. “Show on the Sun” replays its
              burst and never changes the totals.
            </p>
          </section>

          <section>
            <h3 className="eyebrow mb-3">The numbers</h3>
            <dl className="space-y-3">
              <div>
                <dt className="font-medium text-pass">Proofs</dt>
                <dd>
                  Evaluations Dynamo passed. A proof is an evaluation whose verdict is PASS; “needs
                  revision” and “reject” are not proofs.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-vortex">Vortexes</dt>
                <dd>
                  PASS evaluations whose vortex alignment score is 0.75 or higher, on a scale from 0
                  to 1. REJECT and NEEDS_REVISION rows do not add to this count, even when alignment
                  is high. Signed witness rows are not vortexes. A proof may still miss the
                  alignment threshold. High-alignment evaluations still fly out of the Sun as a
                  spinning funnel labelled ✦ vortex with their score and verdict. Passed funnels are
                  bright blue; funnels that need revision are muted lavender; rejected funnels are
                  dim and red-edged.
                </dd>
              </div>
              <div>
                <dt className="font-medium">Evaluated</dt>
                <dd>
                  The history loaded before this replay, plus each evaluation as the current pass
                  plays it. The next pass counts that stretch again from the same start and does not
                  go past the loaded evaluations. A new live evaluation raises the total when it
                  plays. Proofs, revisions and rejections add up to this number.
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-muted-foreground">
              Each pass of the live stream starts at the history before that replay and counts up
              with every tick, in the same order as the proposals. The next pass does it again and
              does not go past the loaded evaluations. A live evaluation raises the total when it
              plays. While a past capsule replays, the solar numbers, the Sun itself, and the clock
              of light leaving the Sun follow that capsule's own snapshot and the moment its light
              left. A fresh live evaluation, or a wait for the next one, shows the Sun now. The
              six-hour GOES chart stays live, and its marker moves to the capsule being replayed.
              Still view holds the numbers where the stream stopped, without the count-up animation.
            </p>
          </section>

          <section>
            <h3 className="eyebrow mb-3">A live stream</h3>
            <p>
              Only the most recent run replays one evaluation at a time, about every three seconds,
              until new data arrives from Dynamo. A gap of more than ten minutes starts a new run;
              the full history stays available in the evaluation list. There are no screen-wide
              flashes. “Still view” stops all movement, and the view opens still when your device
              asks for reduced motion.
            </p>
            <p className="mt-3 text-muted-foreground">
              This is not a medical treatment or a guarantee of epilepsy safety. If viewing feels
              uncomfortable, stop using it.
            </p>
          </section>

          <section>
            <h3 className="eyebrow mb-3">Trinitarium moral overlay</h3>
            <p className="text-muted-foreground">
              Dynamo adds a separate moral layer to each evaluation, computed by the blurrn-mcp
              engine. It does not change the 7D resonance verdict. It scores moral alignment, virtue
              alignment, harm potential, and intent alignment, and lists the virtues and concerns it
              detected, with a moral-numerological tension such as “Mild”. Open any evaluation to
              see its full overlay and engine scores.
            </p>
            <p className="mt-3 text-muted-foreground">
              <a
                className="text-foreground underline underline-offset-4 hover:text-primary"
                href={LINKS.moralOverlay}
                target="_blank"
                rel="noopener noreferrer"
              >
                Codex v5.2 — Trinitarium Moral Overlay
              </a>
            </p>
          </section>

          <section>
            <h3 className="eyebrow mb-3">Proofs and links</h3>
            <ProofBadges />
            <p className="mt-3 text-muted-foreground">
              The Dynamo core arithmetic has a Lean 4 checker, and the Riemann limit-frame bridge
              was checked in Lean 4. The docs describe both. Neither badge is a claim about any one
              evaluation on this page.
            </p>
          </section>

          <section>
            <h3 className="eyebrow mb-3">Sources</h3>
            <ul className="space-y-1.5 text-muted-foreground">
              <li>NOAA SWPC — GOES X-ray flux and planetary Kp, checked every minute.</li>
              <li>
                Dynamo — public evaluation history, checked every 15 seconds while this tab is open.
              </li>
              <li>
                <a
                  className="text-foreground underline underline-offset-4 hover:text-primary"
                  href="https://github.com/0xRayAI/light-capsule"
                  target="_blank"
                  rel="noreferrer"
                >
                  Source code (MIT)
                </a>{" "}
                · built by @Blaze0x1 for @0xRayAI
              </li>
            </ul>
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
