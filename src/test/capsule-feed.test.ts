import { spawnSync } from "node:child_process";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { matchesFilter } from "@/components/capsule/EvaluationsPanel";
import {
  accumulateTotals,
  flareClass,
  addNewTotals,
  countUpTotals,
  streamStatus,
  lastCapsuleAge,
  historyWindow,
  departureOf,
  normalizeEntry,
  mostRecentRun,
  panelReadout,
  liveHoldAfterPoll,
  mergeLiveQueue,
  playbackTick,
  replayPlayed,
  replaySinceLast,
  seriesMark,
  solarOnStream,
  stablePanelTotals,
  streamPanelTotals,
  summarize,
  RUN_GAP_MS,
  parseHistory,
  parseInstant,
  parseKp,
  parseXray,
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
  it("counts a vortex only for PASS at alignment 0.75 or more", () => {
    expect(
      normalizeEntry(entry({ fullBox7DVerdict: "PASS", vortexAlignment: 0.75 })).isVortex,
    ).toBe(true);
    expect(
      normalizeEntry(entry({ fullBox7DVerdict: "PASS", vortexAlignment: 0.7499 })).isVortex,
    ).toBe(false);
    expect(
      normalizeEntry(entry({ fullBox7DVerdict: "REJECT", vortexAlignment: 0.99 })).isVortex,
    ).toBe(false);
    expect(
      normalizeEntry(entry({ fullBox7DVerdict: "NEEDS_REVISION", vortexAlignment: 0.99 })).isVortex,
    ).toBe(false);
  });

  it("does not increment Vortex for a high-alignment REJECT or NEEDS_REVISION", () => {
    const evals = parseHistory([
      entry({ fullBox7DVerdict: "PASS", vortexAlignment: 0.75 }, "pass", "2026-12-15T12:03:00.000Z"),
      entry(
        { fullBox7DVerdict: "REJECT", vortexAlignment: 0.99 },
        "reject",
        "2026-12-15T12:02:00.000Z",
      ),
      entry(
        { fullBox7DVerdict: "NEEDS_REVISION", vortexAlignment: 0.99 },
        "revise",
        "2026-12-15T12:01:00.000Z",
      ),
    ]);
    expect(summarize(evals)).toMatchObject({
      total: 3,
      pass: 1,
      revise: 1,
      reject: 1,
      vortex: 1,
    });
    expect(evals.filter((e) => e.isVortex).map((e) => e.proposal)).toEqual(["pass"]);
    expect(evals.filter((e) => matchesFilter(e, "vortex")).map((e) => e.proposal)).toEqual(["pass"]);
    expect(panelReadout(summarize(evals)).chips.vortex).toBe(1);
  });
});

describe("history", () => {
  const history = {
    entries: [
      entry({ fullBox7DVerdict: "PASS", vortexAlignment: 0.9 }, "a", "2026-12-15T12:03:00.000Z"),
      entry({ fullBox7DVerdict: "REJECT", vortexAlignment: 0.1 }, "b", "2026-12-15T12:02:00.000Z"),
      entry({ fullBox7DVerdict: "REJECT", vortexAlignment: 0.1 }, "b", "2026-12-15T12:02:00.000Z"),
      entry(
        { fullBox7DVerdict: "NEEDS_REVISION", vortexAlignment: 0.8 },
        "c",
        "2026-12-15T12:01:00.000Z",
      ),
    ],
  };

  it("drops duplicate evaluations and totals the window", () => {
    const evals = parseHistory(history);
    expect(evals).toHaveLength(3);
    expect(summarize(evals)).toMatchObject({ total: 3, pass: 1, revise: 1, reject: 1, vortex: 1 });
  });

  it("tallies a replay from the oldest evaluation and never past the window", () => {
    const evals = parseHistory(history);
    expect(replayProgress(evals, 1)).toMatchObject({ total: 1, pass: 0, revise: 1, vortex: 0 });
    expect(replayProgress(evals, 2)).toMatchObject({ total: 2, pass: 0, reject: 1, vortex: 0 });
    expect(replayProgress(evals, 99)).toMatchObject({ total: 3, pass: 1, vortex: 1 });
  });

  it("reports each evaluation as new only once", () => {
    const seen = new Set<string>();
    expect(takeNew(parseHistory(history), seen)).toHaveLength(3);
    expect(takeNew(parseHistory(history), seen)).toHaveLength(0);
  });
});

describe("latest run", () => {
  const at = (minutes: number, verdict = "PASS") =>
    normalizeEntry(
      entry(
        { evaluatedAtMs: Date.UTC(2026, 11, 15, 12, minutes), fullBox7DVerdict: verdict },
        `proposal-${minutes}`,
      ),
    );

  it("replays only the newest close-together cluster, keeping full history intact", () => {
    const history = [at(45), at(43, "REJECT"), at(40), at(20), at(18)];
    expect(mostRecentRun(history).map((e) => e.proposal)).toEqual([
      "proposal-45",
      "proposal-43",
      "proposal-40",
    ]);
    expect(summarize(history).total).toBe(5);
    expect(replayProgress(mostRecentRun(history), 0).total).toBe(0);
    expect(replayProgress(mostRecentRun(history), 2)).toMatchObject({
      total: 2,
      pass: 1,
      reject: 1,
    });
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

  it("keeps the loaded total through a replay loop and when old rows leave the feed", () => {
    const history = [at(45), at(43, "REJECT"), at(40), at(20)];
    const seen = new Set<string>();
    const loaded = accumulateTotals(null, history, seen);
    expect(loaded.totals).toMatchObject({ total: 4, pass: 3, reject: 1 });
    expect(loaded.fresh).toEqual([]);

    // The same rows shown again, including a second pass of the newest one.
    const replayRows = [...history, history[0]!];
    let totals = loaded.totals;
    for (const row of replayRows) {
      const step = accumulateTotals(totals, [row], seen);
      totals = step.totals;
      expect(step.fresh).toEqual([]);
    }
    expect(totals).toEqual(loaded.totals);

    // 9e1af65 added every shown row on top of the loaded mark, so a loop of these
    // five displays climbed 4 → 9 and the on-screen total never settled.
    let climbed = loaded.totals;
    for (const row of replayRows) climbed = addNewTotals(climbed, [row]);
    expect(climbed.total).toBe(loaded.totals.total + replayRows.length);
    expect(totals.total).toBe(loaded.totals.total);

    const fresh = at(59);
    const poll = [fresh, history[0]!, history[1]!];
    const next = accumulateTotals(totals, poll, seen);
    expect(next.fresh.map((e) => e.proposal)).toEqual(["proposal-59"]);
    expect(next.totals).toMatchObject({ total: 5, pass: 4, reject: 1 });
    // Replacing the baseline with summarize(poll) would drop the two evicted rows.
    expect(summarize(poll).total).toBe(3);
    expect(accumulateTotals(next.totals, poll, seen)).toEqual({ totals: next.totals, fresh: [] });
    expect(replayProgress(history, 2).total).toBe(2);
    expect(next.totals.total).toBe(5);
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

  it("shows the viewer's wall time, including when that crosses the UTC date", () => {
    const lateEvening = Date.UTC(2026, 11, 14, 23, 59, 30);
    const afterMidnightUtc = Date.UTC(2026, 11, 15, 3, 30, 0);
    // A UTC formatter (toISOString / getUTC*) returns 23:59:30 and 15 Dec for these.
    expect(utcTime(lateEvening, true, "America/Chicago")).toBe("17:59:30");
    expect(utcTime(lateEvening, false, "America/Chicago")).toBe("17:59");
    expect(utcDate(lateEvening, true, "America/Chicago")).toBe("14 Dec 2026");
    expect(utcStamp(lateEvening, true, "America/Chicago")).toBe("14 Dec 17:59:30");
    expect(utcStamp(afterMidnightUtc, false, "America/Chicago")).toBe("14 Dec 21:30");
    expect(utcStamp(lateEvening, true, "UTC")).toBe("14 Dec 23:59:30");
    expect(utcStamp(lateEvening, true, "Pacific/Auckland")).toBe("15 Dec 12:59:30");
    expect(utcTime(Date.UTC(2026, 11, 15, 0, 0, 0), true, "UTC")).toBe("00:00:00");
  });

  it("uses the runtime zone when the caller does not name one", () => {
    const feed = path.resolve(process.cwd(), "src/lib/capsule/feed.ts");
    const script = `
      import { utcTime, utcDate, utcStamp, normalizeEntry } from ${JSON.stringify(feed)};
      const absolute = Date.UTC(2026, 11, 14, 23, 59, 30);
      const zoneless = normalizeEntry({
        proposal: "p",
        timestamp: "2026-12-14T23:59:30",
        response: { fullBox7DVerdict: "PASS" },
      });
      console.log([
        utcTime(absolute),
        utcDate(absolute, true),
        utcStamp(absolute),
        String(zoneless.time),
        utcTime(zoneless.time),
      ].join("|"));
    `;
    const run = (tz: string) => {
      const result = spawnSync(
        process.execPath,
        ["--experimental-strip-types", "--input-type=module", "-e", script],
        { env: { ...process.env, TZ: tz }, encoding: "utf8" },
      );
      expect(result.status, result.stderr).toBe(0);
      return result.stdout.trim();
    };
    const epoch = String(Date.UTC(2026, 11, 14, 23, 59, 30));
    expect(run("America/Chicago")).toBe(`17:59:30|14 Dec 2026|14 Dec 17:59:30|${epoch}|17:59:30`);
    expect(run("UTC")).toBe(`23:59:30|14 Dec 2026|14 Dec 23:59:30|${epoch}|23:59:30`);
    expect(run("Pacific/Auckland")).toBe(`12:59:30|15 Dec 2026|15 Dec 12:59:30|${epoch}|12:59:30`);
  });
});

describe("feed instants", () => {
  it("reads a zoneless clock as UTC, and keeps offsets that are already present", () => {
    const utc = Date.UTC(2026, 11, 14, 23, 59, 30);
    expect(parseInstant("2026-12-14T23:59:30")).toBe(utc);
    expect(parseInstant("2026-12-14T23:59:30Z")).toBe(utc);
    expect(parseInstant("2026-12-14T23:59:30.000Z")).toBe(utc);
    expect(parseInstant("2026-12-15 09:00:00.000")).toBe(Date.UTC(2026, 11, 15, 9, 0, 0));
    expect(parseInstant("2026-12-14T17:59:30-06:00")).toBe(utc);
    expect(
      parseXray([{ energy: "0.1-0.8nm", flux: 1.4e-7, time_tag: "2026-12-14T23:59:30" }])
        .observedAt,
    ).toBe(utc);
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
    const fresh = normalizeEntry(
      entry({ fullBox7DVerdict: "PASS", vortexAlignment: 0.8 }, "fresh"),
    );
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

describe("stream panels", () => {
  const row = (
    minutes: number,
    verdict = "PASS",
    alignment = 0.2,
    solar: Record<string, unknown> = {},
  ) =>
    normalizeEntry(
      entry(
        {
          evaluatedAtMs: Date.UTC(2026, 11, 15, 12, minutes),
          fullBox7DVerdict: verdict,
          vortexAlignment: alignment,
          solarProvenance: {
            observationTime: `2026-12-15T12:${String(minutes).padStart(2, "0")}:00.000Z`,
            values: {
              xrayLong: 1e-7 * minutes,
              xrayShort: 1e-9 * minutes,
              kp: minutes / 10,
              spectralIndex: minutes / 100,
              activityLevel: "quiet",
              ...solar,
            },
          },
        },
        `proposal-${minutes}`,
      ),
    );

  // Newest first, as parseHistory returns. Twelve rows: two sit before the
  // ten-evaluation replay, which plays oldest first.
  const history = [
    row(12, "PASS", 0.9),
    row(11, "REJECT", 0.2),
    row(10, "NEEDS_REVISION", 0.8),
    row(9, "PASS", 0.1),
    row(8, "REJECT", 0.9),
    row(7, "PASS", 0.2),
    row(6, "NEEDS_REVISION", 0.1),
    row(5, "PASS", 0.8),
    row(4, "REJECT", 0.2),
    row(3, "PASS", 0.9),
    row(2, "NEEDS_REVISION", 0.2),
    row(1, "PASS", 0.1),
  ];
  const replay = replaySinceLast(history);
  const prior = history.filter((e) => !replay.some((r) => r.key === e.key));
  const at = (shown: number, rows = history, pending: typeof history = [], live = false) =>
    streamPanelTotals(rows, replaySinceLast(rows), shown, pending, live);

  it("counts pass 1 up from the history before the replay, matching each event", () => {
    expect(replay).toHaveLength(10);
    expect(replay[0]?.proposal).toBe("proposal-3");
    expect(replay[9]?.proposal).toBe("proposal-12");
    expect(at(0)).toEqual(summarize(prior));
    expect(at(0).total).toBe(2);
    replay.forEach((event, i) => {
      const shown = i + 1;
      const totals = at(shown);
      expect(totals).toEqual(summarize([...prior, ...replay.slice(0, shown)]));
      expect(totals.total).toBe(prior.length + shown);
      expect(replayPlayed(replay, shown)).toEqual(summarize(replay.slice(0, shown)));
      // The step adds that event's own verdict and vortex.
      const before = at(i);
      expect(totals.pass - before.pass).toBe(event.isProof ? 1 : 0);
      expect(totals.vortex - before.vortex).toBe(event.isVortex ? 1 : 0);
    });
    expect(at(replay.length)).toEqual(summarize(history));
  });

  it("resets on pass 2 and counts the same stretch again without passing the true total", () => {
    const pass1 = replay.map((_, i) => at(i + 1));
    const pass2 = replay.map((_, i) => at(i + 1));
    expect(pass2).toEqual(pass1);
    expect(pass2[0]?.total).toBe(prior.length + 1);
    expect(pass2.at(-1)?.total).toBe(history.length);
    expect(at(99).total).toBe(history.length);
    const doubled = [replay[0]!, replay[0]!, ...replay];
    expect(streamPanelTotals(history, doubled, doubled.length).total).toBe(history.length);
  });

  it("raises the true total when a live evaluation plays, and not while it is still waiting", () => {
    expect(at(replay.length).total).toBe(history.length);
    const live = row(13, "PASS", 0.95);
    const next = [live, ...history];
    const waiting = streamPanelTotals(next, replaySinceLast(next), 0, [live], true);
    expect(waiting).toEqual(summarize(history));
    const played = streamPanelTotals(next, replaySinceLast(next), 0, [], true);
    expect(played).toEqual(summarize(next));
    expect(played.total).toBe(history.length + 1);
    expect(played.pass).toBe(summarize(history).pass + 1);
    // Playing the same live row again, once it is no longer pending, does not add a second time.
    expect(
      streamPanelTotals([live, live, ...history], replaySinceLast(next), 0, [], true).total,
    ).toBe(played.total);
  });

  it("does not inflate when a poll drops older rows or repeats a row", () => {
    const full = at(replay.length);
    expect(full.total).toBe(history.length);
    const shrunk = history.slice(0, 3);
    const after = streamPanelTotals(shrunk, replaySinceLast(shrunk), 99, [], false);
    expect(after).toEqual(summarize(shrunk));
    expect(after.total).toBeLessThan(full.total);
    const simulated = { ...replay[0]!, key: "simulated-row", simulated: true };
    expect(streamPanelTotals([...history, simulated], replay, replay.length).total).toBe(
      history.length,
    );
  });

  it("keeps every numbers panel on one readout at each tick of a pass", () => {
    for (let shown = 0; shown <= replay.length; shown++) {
      const totals = at(shown);
      const desktop = panelReadout(totals);
      const phoneDock = panelReadout(totals);
      const phoneSheet = panelReadout(totals);
      expect(phoneDock).toEqual(desktop);
      expect(phoneSheet).toEqual(desktop);
      expect(desktop.chips).toEqual({
        all: desktop.evaluated,
        pass: desktop.proofs,
        revise: totals.revise,
        reject: totals.reject,
        vortex: desktop.vortexes,
      });
      expect(desktop.bar.pass + desktop.bar.revise + desktop.bar.reject).toBe(desktop.evaluated);
      expect(phoneDock.proofs).toBe(desktop.chips.pass);
      expect(phoneDock.evaluated).toBe(desktop.chips.all);
    }
  });

  it("uses an evaluation's own solar snapshot and does not invent a chart mark", () => {
    const event = history[0]!;
    const live = { xrayLong: 9e-6, xrayShort: 9e-8, kp: 4, observedAt: 1 };
    const snap = solarOnStream(event, live);
    expect(snap.xrayLong).toBe(event.solar.xrayLong);
    expect(snap.xrayShort).toBe(event.solar.xrayShort);
    expect(snap.kp).toBe(event.solar.kp);
    expect(snap.spectralIndex).toBe(event.solar.spectralIndex);
    expect(snap.xrayLongFromEvent).toBe(true);
    expect(snap.observedAt).toBe(event.observedAt);
    const quiet = solarOnStream(null, live);
    expect(quiet.xrayLong).toBe(live.xrayLong);
    expect(quiet.spectralIndex).toBeNull();
    expect(quiet.xrayLongFromEvent).toBe(false);
    const bare = { ...event, solar: { ...event.solar, xrayLong: null } };
    expect(solarOnStream(bare, live).xrayLong).toBe(live.xrayLong);
    expect(solarOnStream(bare, live).xrayLongFromEvent).toBe(false);
    const series = [
      { t: 1_000, flux: 1e-7 },
      { t: 5_000, flux: 2e-7 },
    ];
    expect(seriesMark(series, 3_000)).toBe(3_000);
    expect(seriesMark(series, 500)).toBeNull();
    expect(seriesMark(series, null)).toBeNull();
  });
});

describe("rapid live polls", () => {
  const row = (minutes: number, verdict = "PASS", alignment = 0.2) =>
    normalizeEntry(
      entry(
        {
          evaluatedAtMs: Date.UTC(2026, 11, 15, 12, minutes),
          fullBox7DVerdict: verdict,
          vortexAlignment: alignment,
        },
        `proposal-${minutes}`,
      ),
    );

  const historyOf = (count: number) =>
    Array.from({ length: count }, (_, i) => {
      const minute = count - i;
      const verdict = minute % 5 === 0 ? "REJECT" : minute % 2 === 0 ? "NEEDS_REVISION" : "PASS";
      return row(minute, verdict, minute % 3 === 0 ? 0.9 : 0.2);
    });

  it("appends a new poll behind pulses that have not played yet", () => {
    const queued = [row(12), row(13), row(14)];
    const fresh = [row(15), row(16)];
    expect(mergeLiveQueue(queued, fresh).map((e) => e.proposal)).toEqual([
      "proposal-12",
      "proposal-13",
      "proposal-14",
      "proposal-15",
      "proposal-16",
    ]);
    // A second copy of a queued pulse must not play twice or jump the queue.
    expect(mergeLiveQueue(queued, [row(13), row(15)]).map((e) => e.proposal)).toEqual([
      "proposal-12",
      "proposal-13",
      "proposal-14",
      "proposal-15",
    ]);
    expect(liveHoldAfterPoll(fresh.length, queued.length)).toBe(true);
    expect(liveHoldAfterPoll(0, queued.length)).toBe(true);
    expect(liveHoldAfterPoll(0, 0)).toBe(false);
  });

  it("plays every queued pulse before replaying, and a poll does not reset that queue", () => {
    const replay = [row(2), row(3), row(4)];
    let queue = [row(12), row(13), row(14)];
    let index = 4;
    const played: string[] = [];

    const beat = (holdLive: boolean) => {
      const cue = playbackTick({ queue, holdLive, replay, index });
      queue = cue.queue;
      index = cue.index;
      if (cue.kind === "live" || cue.kind === "replay") played.push(cue.evaluation.proposal);
      return cue.kind;
    };

    expect(beat(true)).toBe("live");
    // The next poll lands before proposal-13 and proposal-14 have played.
    queue = mergeLiveQueue(queue, [row(15), row(16)]);
    expect(beat(true)).toBe("live");
    expect(beat(true)).toBe("live");
    expect(beat(true)).toBe("live");
    expect(beat(true)).toBe("live");
    // The batch is finished, but the stream is still live: do not jump into the last ten.
    expect(beat(true)).toBe("hold");
    expect(index).toBe(4);
    const resumed = beat(false);
    expect(resumed).toBe("replay");
    // Index 4 kept its place in the three-capsule stretch (4 % 3 = 1), so this is
    // proposal-3. A restarted pass would have jumped back to proposal-2.
    expect(played).toEqual([
      "proposal-12",
      "proposal-13",
      "proposal-14",
      "proposal-15",
      "proposal-16",
      "proposal-3",
    ]);
  });

  it("keeps the loaded window when a replay pass restarts", () => {
    const history = historyOf(100);
    const replay = replaySinceLast(history);
    const loaded = streamPanelTotals(history, replay, replay.length, [], true);
    expect(loaded.total).toBe(100);
    const restarted = streamPanelTotals(history, replay, 1, [], false);
    expect(restarted.total).toBe(91);
    expect(restarted.pass).toBeLessThan(loaded.pass);
    expect(stablePanelTotals(loaded, restarted, history.length)).toEqual(loaded);
    expect(panelReadout(stablePanelTotals(loaded, restarted, history.length)).evaluated).toBe(100);
  });

  it("updates a capped 100-row window once the new row plays, and does not rewind", () => {
    const history = historyOf(100).map((evaluation, index, rows) =>
      index === rows.length - 1 ? row(1, "PASS", 0.9) : evaluation,
    );
    const full = summarize(history);
    expect(full.total).toBe(100);
    const oldest = history[history.length - 1]!;
    expect(oldest.isProof).toBe(true);
    expect(oldest.isVortex).toBe(true);
    const live = row(101, oldest.isProof ? "REJECT" : "PASS", oldest.isVortex ? 0.2 : 0.95);
    expect(live.isProof).not.toBe(oldest.isProof);
    expect(live.isVortex).not.toBe(oldest.isVortex);

    const slid = [live, ...history.slice(0, 99)];
    expect(slid).toHaveLength(100);
    const replay = replaySinceLast(slid);

    const waiting = streamPanelTotals(slid, replay, 0, [live], true);
    expect(waiting.total).toBe(99);
    // The unplayed row must not pull the total down, and the evicted verdict stays until it plays.
    expect(stablePanelTotals(full, waiting, slid.length)).toEqual(full);

    const played = streamPanelTotals(slid, replay, 0, [], true);
    expect(played.total).toBe(100);
    expect(played.pass).toBe(full.pass + (live.isProof ? 1 : 0) - (oldest.isProof ? 1 : 0));
    expect(played.vortex).toBe(full.vortex + (live.isVortex ? 1 : 0) - (oldest.isVortex ? 1 : 0));
    expect(played.pass).not.toBe(full.pass);
    expect(played.vortex).not.toBe(full.vortex);
    expect(stablePanelTotals(full, played, slid.length)).toEqual(played);

    const restarted = streamPanelTotals(slid, replay, 1, [], false);
    expect(restarted.total).toBe(91);
    expect(stablePanelTotals(played, restarted, slid.length)).toEqual(played);
    expect(panelReadout(stablePanelTotals(played, restarted, slid.length))).toMatchObject({
      proofs: played.pass,
      vortexes: played.vortex,
      evaluated: 100,
    });
  });

  it("follows bucket counts as a 100-entry window slides old proofs out", () => {
    // Newest first. Minutes 1–60 are PASS and 61–100 are REJECT.
    const windowAt = (newest: number) =>
      Array.from({ length: 100 }, (_, index) => {
        const minute = newest - index;
        return row(minute, minute <= 60 ? "PASS" : "REJECT");
      });

    const opened = summarize(windowAt(100));
    expect(opened).toMatchObject({ total: 100, pass: 60, reject: 40 });
    const afterThree = summarize(windowAt(103));
    expect(afterThree).toMatchObject({ total: 100, pass: 57, reject: 43 });
    const afterSlide = summarize(windowAt(133));
    expect(afterSlide).toMatchObject({ total: 100, pass: 27, reject: 73, vortex: 0 });

    // Total holds at 100, so the lower proof count replaces the floor. A replay prefix does not.
    expect(stablePanelTotals(afterThree, afterSlide, 100)).toEqual(afterSlide);
    const prefix = streamPanelTotals(windowAt(133), replaySinceLast(windowAt(133)), 1, [], false);
    expect(prefix.total).toBe(91);
    expect(stablePanelTotals(afterSlide, prefix, 100).pass).toBe(27);
    expect(panelReadout(stablePanelTotals(afterSlide, prefix, 100)).proofs).toBe(27);
  });
});

describe("capsule naming and departure clock", () => {
  const mk = (minutes: number, simulated = false) => {
    const e = normalizeEntry(
      entry(
        {
          evaluatedAtMs: Date.UTC(2026, 11, 15, 12, minutes),
          fullBox7DVerdict: "PASS",
          solarProvenance: {
            observationTime: `2026-12-15T12:${String(minutes).padStart(2, "0")}:00.000Z`,
            values: { xrayLong: 1e-7 },
          },
        },
        `capsule-${minutes}`,
      ),
    );
    return simulated ? { ...e, simulated: true } : e;
  };

  it("reports the age of the newest real capsule, and nothing when none is loaded", () => {
    const rows = [mk(12), mk(5), mk(1)];
    const newest = Math.max(...rows.map((e) => e.time));
    expect(lastCapsuleAge(rows, newest + 2 * 60_000)).toBe(2 * 60_000);
    expect(lastCapsuleAge(rows, newest + 3 * 60_000)).toBe(3 * 60_000);
    expect(lastCapsuleAge([], newest)).toBeNull();
    expect(lastCapsuleAge([mk(20, true)], newest)).toBeNull();
    // A clock slightly behind the feed never shows a negative age.
    expect(lastCapsuleAge(rows, newest - 5_000)).toBe(0);
  });

  it("reports the loaded history span from the oldest real capsule", () => {
    const rows = [mk(12), mk(5), mk(1)];
    const oldest = Math.min(...rows.map((e) => e.time));
    const now = oldest + 16 * 3_600_000 + 8 * 60_000;
    expect(historyWindow(rows, now)).toBe(16 * 3_600_000 + 8 * 60_000);
    expect(historyWindow([mk(1, true), ...rows], now)).toBe(historyWindow(rows, now));
    expect(historyWindow([], now)).toBeNull();
  });

  it("names a replayed capsule Last capsule and a fresh arrival Live capsule", () => {
    expect(streamStatus("replay", 4, 10, "12:04", "proof")).toBe(
      "Last capsule 4/10 · 12:04 · proof",
    );
    expect(streamStatus("replay", 0, 0, "12:04", "reject")).toBe("Last capsule · 12:04 · reject");
    expect(streamStatus("live", 0, 0, "12:04", "proof")).toBe("Live capsule · proof");
    expect(streamStatus("demo", 0, 0, "12:04", "proof")).toBe("Simulated evaluation · proof");
    // Once the live capsule has played, the next replayed tick reads Last capsule again.
    expect(streamStatus("replay", 1, 10, "12:01", "proof")).toMatch(/^Last capsule 1\/10/);
  });

  it("uses the capsule's own emission time for the departure clock", () => {
    const e = mk(7);
    const emitted = e.time - 499_000;
    expect(departureOf({ ...e, emittedAt: emitted })).toBe(emitted);
    expect(departureOf({ ...e, emittedAt: null })).toBe(
      (e.observedAt ?? e.time) - e.lightSeconds * 1000,
    );
    const other = mk(2);
    expect(departureOf({ ...other, emittedAt: other.time - 500_000 })).not.toBe(
      departureOf({ ...e, emittedAt: emitted }),
    );
  });
});
