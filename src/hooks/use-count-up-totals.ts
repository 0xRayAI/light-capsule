import { useEffect, useRef, useState } from "react";

import { countUpTotals, summarize, type Summary } from "@/lib/capsule/feed";

const sameCounts = (a: Summary, b: Summary) =>
  a.total === b.total &&
  a.pass === b.pass &&
  a.revise === b.revise &&
  a.reject === b.reject &&
  a.vortex === b.vortex &&
  a.witness === b.witness;

/** Share one animated total across desktop stats, the phone dock, the phone sheet, and the filter chips. */
export function useCountUpTotals(target: Summary, paused: boolean): Summary {
  const [shown, setShown] = useState<Summary>(() => summarize([]));
  const current = useRef(shown);
  // A stream tick moves the total by one, and a new pass drops it back to the
  // baseline. Apply those during render so the panels match the stream on the
  // same paint. The opening climb from zero is the only eased count-up.
  if (!sameCounts(shown, target) && target.total - shown.total <= 1) {
    current.current = target;
    setShown(target);
  }

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const update = (value: Summary) => {
      current.current = value;
      setShown(value);
    };
    const finish = () => {
      window.cancelAnimationFrame(frame);
      update(target);
    };
    const start = current.current;
    if (paused || motion.matches || target.total - start.total <= 1) {
      finish();
      return;
    }
    const began = performance.now();
    const tick = (now: number) => {
      const fraction = Math.min(1, (now - began) / 1400);
      update(countUpTotals(start, target, fraction));
      if (fraction < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    motion.addEventListener("change", finish);
    return () => {
      window.cancelAnimationFrame(frame);
      motion.removeEventListener("change", finish);
    };
  }, [target, paused]);

  return shown;
}
