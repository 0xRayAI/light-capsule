import { describe, expect, it } from "vitest";

import {
  flareClass,
  addNewTotals,
  countUpTotals,
  normalizeEntry,
  mostRecentRun,
  replaySinceLast,
  summarize,
  withReplay,
  RUN_GAP_MS,
  parseHistory,
  parseKp,
  replayProgress,
  takeNew,
  utcDate,
  utcStamp,
  utcTime,
} from "@/lib/capsule/feed";

const entry = (over: Record<string, unknown>, proposal = "p", ts = "2026-12-15T12:00:00.000Z") => ({
  proposal,
  timestamp: ts,
  response: { ...over },
});

describe("proof rule", () => {
  it("counts an evaluation as a proof only when its verdict is PASS", () => {
    expect(normalizeEntry(entry({ fullBox7DVerdict: "PASS" })).isProof).toBe(true);
    expect(normalizeEntry(entry({ fullBox7DVerdict: "NEEDS_REVISION" })).isProof).toBe(false);
    expect(normalizeEntry(entry({ fullBox7DVerdict: "REJECT" })).isProof).toBe(false);
  });

  it("falls back to hybridVerdict, then recommendation", () => {
    expect(normalizeEntry(entry({ hybridVerdict: "pass" })).verdict).toBe("PASS");
    expect(normalizeEntry(entry({ recommendation: "REJECT" })).verdict).toBe("REJECT");
  });
});

describe("vortex rule", () => {
  it("lights a vortex at alignment 0.75 or more", () => {
    expect(normalizeEntry(entry({ vortexAlignment: 0.75 })).isVortex).toBe(true);
    expect(normalizeEntry(entry({ vortexAlignment: 0.7499 })).isVortex).toBe(false);
  });
});

describe("history", () => {
  const history = {
    entries: [
      entry({ fullBox7DVerdict: "PASS", vortexAlignment: 0.9 }, "a", "2026-12-15T12:03:00.000Z"),
      entry({ fullBox7DVerdict: "REJECT", vortexAlignment: 0.1 }, "b", "2026-12-15T12:02:00.000Z"),
      entry({ fullBox7DVerdict: "REJECT", vortexAlignment: 0.1 }, "b", "2026-12-15T12:02:00.000Z"),
      entry({ fullBox7DVerdict: "NEEDS_REVISION", vortexAlignment: 0.8 }, "c", "2026-12-15T12:01:00.000Z"),
    ],
  };

  it("drops duplicate evaluations and totals the window", () => {
    const evals = parseHistory(history);
    expect(evals).toHaveLength(3);
    expect(summarize(evals)).toMatchObject({ total: 3, pass: 1, revise: 1, reject: 1, vortex: 2 });
  });

  it("tallies a replay from the oldest evaluation and never past the window", () => {
    const evals = parseHistory(history);
    expect(replayProgress(evals, 1)).toMatchObject({ total: 1, pass: 0, revise: 1, vortex: 1 });
    expect(replayProgress(evals, 2)).toMatchObject({ total: 2, pass: 0, reject: 1, vortex: 1 });
    expect(replayProgress(evals, 99)).toMatchObject({ total: 3, pass: 1, vortex: 2 });
  });

  it("reports each evaluation as new only once", () => {
    const seen = new Set<string>();
    expect(takeNew(parseHistory(history), seen)).toHaveLength(3);
    expect(takeNew(parseHistory(history), seen)).toHaveLength(0);
  });
});

describe("latest run", () => {
  const at = (minutes: number, verdict = "PASS") => normalizeEntry(entry(
    { evaluatedAtMs: Date.UTC(2026, 11, 15, 12, minutes), fullBox7DVerdict: verdict },
    `proposal-${minutes}`,
  ));

  it("replays only the newest close-together cluster, keeping full history intact", () => {
    const history = [at(45), at(43, "REJECT"), at(40), at(20), at(18)];
    expect(mostRecentRun(history).map((e) => e.proposal)).toEqual(["proposal-45", "proposal-43", "proposal-40"]);
    expect(summarize(history).total).toBe(5);
    expect(replayProgress(mostRecentRun(history), 0).total).toBe(0);
    expect(replayProgress(mostRecentRun(history), 2)).toMatchObject({ total: 2, pass: 1, reject: 1 });
  });

  it("includes the ten-minute boundary but excludes larger gaps", () => {
    expect(RUN_GAP_MS).toBe(600_000);
    expect(mostRecentRun([at(45), at(35), at(24)])).toHaveLength(2);
  });

  it("replays the latest evaluation and the ones just before it until a newer row arrives", () => {
    const history = Array.from({ length: 12 }, (_, i) => at(11 - i, i % 2 ? "REJECT" : "PASS"));
    const replay = replaySinceLast(history);
    expect(replay).toHaveLength(10);
    expect(replay[0]?.proposal).toBe("proposal-2");
    expect(replay[9]?.proposal).toBe("proposal-11");
  });

  it("opens on the loaded mark and adds the replay on top", () => {
    const history = [at(45), at(43, "REJECT"), at(40)];
    const mark = summarize(history);
    const shown = withReplay(mark, summarize([at(45)]));
    expect(mark.total).toBe(3);
    expect(shown.total).toBe(4);
    expect(shown.pass).toBe(mark.pass + 1);
  });

  it("switches to a new isolated run when new data arrives", () => {
    expect(mostRecentRun([at(59), at(45), at(43)]).map((e) => e.proposal)).toEqual(["proposal-59"]);
    expect(mostRecentRun([])).toEqual([]);
  });
});

describe("NOAA readings", () => {
  it("reads Kp from the current object format", () => {
    expect(
      parseKp([
        { time_tag: "2026-12-15T06:00:00", Kp: 3.33 },
        { time_tag: "2026-12-15T09:00:00", Kp: 3.67 },
      ]),
    ).toBe(3.67);
  });

  it("reads Kp from the older row format", () => {
    expect(
      parseKp([
        ["time_tag", "Kp", "a_running", "station_count"],
        ["2026-12-15 09:00:00.000", "2.33", "9", "8"],
      ]),
    ).toBe(2.33);
  });

  it("names the flare class of an X-ray flux", () => {
    expect(flareClass(4.08e-7)).toBe("B4.1");
    expect(flareClass(2.5e-5)).toBe("M2.5");
    expect(flareClass(1.2e-4)).toBe("X1.2");
  });

  it("shows the browser's local date with every time", () => {
    const lateEvening = Date.UTC(2026, 11, 14, 23, 59, 30);
    const d = new Date(lateEvening);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const pad = (n: number) => String(n).padStart(2, "0");
    expect(utcTime(lateEvening)).toBe(`${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`);
    expect(utcDate(lateEvening, true)).toBe(`${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`);
    expect(utcStamp(lateEvening)).toBe(`${utcDate(lateEvening)} ${utcTime(lateEvening)}`);
  });
});


describe("real-data-only counters", () => {
  const loaded = parseHistory([
    entry({ fullBox7DVerdict: "PASS", vortexAlignment: 0.9 }, "a"),
    entry({ fullBox7DVerdict: "REJECT" }, "b"),
  ]);

  it("counts up to the loaded totals once without overshooting", () => {
    const target = summarize(loaded);
    expect(countUpTotals(summarize([]), target, 0)).toMatchObject({ total: 0, pass: 0 });
    expect(countUpTotals(summarize([]), target, 0.5).total).toBe(1);
    expect(countUpTotals(summarize([]), target, 1)).toEqual(target);
    expect(countUpTotals(summarize([]), target, 2)).toEqual(target);
  });

  it("increments only unseen evaluations and holds through repeated polls or replays", () => {
    const seen = new Set(loaded.map((e) => e.key));
    const baseline = summarize(loaded);
    const fresh = normalizeEntry(entry({ fullBox7DVerdict: "PASS", vortexAlignment: 0.8 }, "fresh"));
    // Upstream dropped the oldest row: the baseline must not fall back.
    const poll = [fresh, loaded[0]!];
    const next = addNewTotals(baseline, takeNew(poll, seen));
    expect(next).toMatchObject({ total: 3, pass: 2, reject: 1, vortex: 2 });
    expect(addNewTotals(next, takeNew(poll, seen))).toEqual(next);
    replayProgress(poll, 1);
    replayProgress(poll, 2);
    expect(addNewTotals(next, takeNew(poll, seen))).toEqual(next);
  });

  it("never adds simulated bursts to real totals", () => {
    const simulated = { ...loaded[0]!, simulated: true };
    expect(addNewTotals(summarize(loaded), [simulated])).toEqual(summarize(loaded));
  });
});
