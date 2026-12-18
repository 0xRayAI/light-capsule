import { useEffect, useRef, useState } from "react";

import { countUpTotals, summarize, type Summary } from "@/lib/capsule/feed";

/** Share one animated total across desktop stats, the phone dock, the phone sheet, and the filter chips. */
export function useCountUpTotals(target: Summary, paused: boolean): Summary {
  const [shown, setShown] = useState<Summary>(() => summarize([]));
  const current = useRef(shown);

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
    if (paused || motion.matches) {
      finish();
      return;
    }
    const start = current.current;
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
