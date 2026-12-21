import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Capsule } from "@/components/capsule/Capsule";
import { normalizeEntry, summarize, type Evaluation } from "@/lib/capsule/feed";

const feeds = vi.hoisted(() => ({
  history: undefined as unknown[] | undefined,
  witnesses: [] as Evaluation[],
  witnessPayload: { rows: [] as Evaluation[], ok: true },
  dataUpdatedAt: 0,
  witnessUpdatedAt: 0,
}));

vi.mock("@/hooks/use-capsule-feeds", () => ({
  useDynamoHistory: () => ({
    data: feeds.history,
    dataUpdatedAt: feeds.dataUpdatedAt,
    isFetched: feeds.dataUpdatedAt > 0,
    isError: false,
    isLoading: !feeds.history,
  }),
  useWitnessHistory: () => ({
    data: feeds.witnessPayload,
    dataUpdatedAt: feeds.witnessUpdatedAt,
    // The playback tests model a witness feed that has already settled empty.
    isFetched: true,
    isError: false,
    isLoading: false,
  }),
  useNoaa: () => ({ data: undefined, isError: false, isLoading: false }),
}));

vi.mock("@/lib/capsule/engine", () => ({
  CapsuleEngine: class {
    setReducedMotion() {}
    setSolar() {}
    start() {}
    stop() {}
    burst() {}
    destroy() {}
  },
}));

const row = (minutes: number, verdict = "PASS", alignment = 0.2): Evaluation =>
  normalizeEntry({
    proposal: `proposal-${minutes}`,
    timestamp: `2026-12-15T12:${String(minutes).padStart(2, "0")}:00.000Z`,
    response: {
      evaluatedAtMs: Date.UTC(2026, 11, 15, 12, minutes),
      fullBox7DVerdict: verdict,
      vortexAlignment: alignment,
    },
  });

const publish = (rows: Evaluation[]) => {
  feeds.history = [...rows].sort((a, b) => b.time - a.time);
  feeds.dataUpdatedAt += 1;
};

/** A completed poll whose structurally shared payload is the same array. */
const refetchSame = () => {
  feeds.dataUpdatedAt += 1;
};

describe("live pulse stream", () => {
  const advance = (ms: number) => {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  };

  beforeEach(() => {
    feeds.history = undefined;
    feeds.witnesses = [];
    feeds.witnessPayload = { rows: feeds.witnesses, ok: true };
    feeds.dataUpdatedAt = 0;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(performance.now() + 5000);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("plays overlapping polls without a waiting flash, a dropped pulse, or rewound totals", () => {
    const base = Array.from({ length: 11 }, (_, i) => {
      const minute = i + 1;
      const verdict = minute % 2 === 0 ? "REJECT" : "PASS";
      return row(minute, verdict, minute % 3 === 0 ? 0.91 : 0.2);
    });
    const firstBatch = [12, 13, 14].map((minute) =>
      row(minute, "PASS", minute === 14 ? 0.95 : 0.1),
    );
    const secondBatch = [15, 16].map((minute) => row(minute, "NEEDS_REVISION", 0.8));
    const loaded = [...base, ...firstBatch, ...secondBatch];

    publish(base);
    const view = render(
      <Capsule demo={false} filter="all" onFilter={() => {}} onExitDemo={() => {}} />,
    );

    const statuses: string[] = [];
    const aired: string[] = [];
    const samples: { proofs: number; vortexes: number; evaluated: number }[] = [];
    const sameText = (id: string) => {
      const values = screen.getAllByTestId(id).map((node) => node.textContent ?? "");
      expect(new Set(values).size).toBe(1);
      return values[0] ?? "";
    };
    const note = () => {
      const status = sameText("capsule-status");
      statuses.push(status);
      const onAir = screen
        .queryAllByTestId("on-air")
        .map((node) => node.textContent ?? "")
        .join(" ");
      const proposal = onAir.match(/proposal-\d+/)?.[0];
      if (proposal && aired[aired.length - 1] !== proposal) aired.push(proposal);
      samples.push({
        proofs: Number(sameText("stat-proofs")),
        vortexes: Number(sameText("stat-vortexes")),
        evaluated: Number(sameText("stat-evaluated")),
      });
    };

    note();
    advance(1500);
    note();
    expect(statuses.at(-1)).toMatch(/^Last capsule 1\/10/);

    publish([...base, ...firstBatch]);
    view.rerender(<Capsule demo={false} filter="all" onFilter={() => {}} onExitDemo={() => {}} />);
    note();
    expect(statuses.at(-1)).not.toBe("Live · waiting for the next evaluation");

    advance(100);
    note();
    advance(3000);
    note();

    // The third pulse of this batch is still queued when the next poll arrives.
    publish(loaded);
    view.rerender(<Capsule demo={false} filter="all" onFilter={() => {}} onExitDemo={() => {}} />);
    note();
    expect(statuses.at(-1)).not.toBe("Live · waiting for the next evaluation");
    expect(statuses.at(-1)).not.toMatch(/^Last capsule/);

    advance(100);
    note();
    advance(3000);
    note();
    advance(3000);
    note();
    // Queue drained, next poll has not arrived: stay on the live capsule.
    advance(3000);
    note();
    expect(statuses.at(-1)).toMatch(/^Live capsule/);

    expect(aired).toEqual([
      "proposal-2",
      "proposal-12",
      "proposal-13",
      "proposal-14",
      "proposal-15",
      "proposal-16",
    ]);

    const during = statuses.slice(statuses.findIndex((s) => s.startsWith("Live capsule")));
    expect(during.some((s) => s === "Live · waiting for the next evaluation")).toBe(false);
    expect(during.some((s) => s.startsWith("Last capsule"))).toBe(false);

    for (let i = 1; i < samples.length; i++) {
      expect(samples[i]!.proofs).toBeGreaterThanOrEqual(samples[i - 1]!.proofs);
      expect(samples[i]!.vortexes).toBeGreaterThanOrEqual(samples[i - 1]!.vortexes);
      expect(samples[i]!.evaluated).toBeGreaterThanOrEqual(samples[i - 1]!.evaluated);
    }

    // A quiet poll is what releases the live hold. Returning to replay must not rewind.
    publish(loaded);
    view.rerender(<Capsule demo={false} filter="all" onFilter={() => {}} onExitDemo={() => {}} />);
    note();
    expect(statuses.at(-1)).toMatch(/^Live capsule/);
    advance(3000);
    note();
    expect(statuses.at(-1)).toMatch(/^Last capsule/);

    const full = summarize(loaded);
    const settled = samples.at(-1)!;
    expect(settled).toEqual({
      proofs: full.pass,
      vortexes: full.vortex,
      evaluated: full.total,
    });
    expect(screen.getByTestId("filter-all")).toHaveTextContent(String(full.total));
    expect(screen.getByTestId("filter-pass")).toHaveTextContent(String(full.pass));
    expect(screen.getByTestId("filter-vortex")).toHaveTextContent(String(full.vortex));
    expect(document.querySelector(".mobile-dock")?.textContent).toContain(
      `${full.pass} / ${full.total}`,
    );

    fireEvent.click(screen.getByRole("button", { name: /Proofs · evaluations/ }));
    const evaluated = screen.getAllByTestId("stat-evaluated").map((node) => node.textContent);
    expect(evaluated.length).toBeGreaterThan(0);
    expect(evaluated.every((value) => value === String(full.total))).toBe(true);
    expect(
      screen.getAllByTestId("stat-proofs").every((node) => node.textContent === String(full.pass)),
    ).toBe(true);
    expect(
      screen
        .getAllByTestId("stat-vortexes")
        .every((node) => node.textContent === String(full.vortex)),
    ).toBe(true);
  });

  it("returns to replay when a quiet refetch keeps the same history array", () => {
    const base = Array.from({ length: 11 }, (_, i) => row(i + 1, "PASS"));
    publish(base);
    const view = render(
      <Capsule demo={false} filter="all" onFilter={() => {}} onExitDemo={() => {}} />,
    );
    const status = () =>
      screen.getAllByTestId("capsule-status").map((node) => node.textContent ?? "");

    advance(1500);
    expect(status()[0]).toMatch(/^Last capsule 1\/10/);

    publish([...base, row(12, "REJECT")]);
    view.rerender(<Capsule demo={false} filter="all" onFilter={() => {}} onExitDemo={() => {}} />);
    advance(100);
    expect(status().every((line) => line.startsWith("Live capsule"))).toBe(true);

    const same = feeds.history;
    refetchSame();
    expect(feeds.history).toBe(same);
    view.rerender(<Capsule demo={false} filter="all" onFilter={() => {}} onExitDemo={() => {}} />);
    expect(feeds.history).toBe(same);
    expect(status().every((line) => line.startsWith("Live capsule"))).toBe(true);

    advance(3000);
    expect(status().every((line) => line.startsWith("Last capsule"))).toBe(true);
  });

  it("follows proofs as a 100-entry window slides and does not rewind them on replay", () => {
    const windowAt = (newest: number) =>
      Array.from({ length: 100 }, (_, index) => {
        const minute = newest - index;
        return row(minute, minute <= 60 ? "PASS" : "REJECT");
      });
    const proofs = () =>
      screen.getAllByTestId("stat-proofs").map((node) => Number(node.textContent));
    const evaluated = () =>
      screen.getAllByTestId("stat-evaluated").map((node) => Number(node.textContent));
    const play = (count: number) => {
      advance(100);
      for (let i = 1; i < count; i++) advance(3000);
    };

    publish(windowAt(100));
    const view = render(
      <Capsule demo={false} filter="all" onFilter={() => {}} onExitDemo={() => {}} />,
    );
    advance(1500);

    // Three REJECT pulses push out three PASS rows: 60 → 57.
    publish(windowAt(103));
    view.rerender(<Capsule demo={false} filter="all" onFilter={() => {}} onExitDemo={() => {}} />);
    expect(proofs()).toEqual([57]);
    play(3);
    expect(proofs()).toEqual([57]);
    expect(evaluated()).toEqual([100]);

    // Thirty more leave 27 PASS in the same 100 slots. While they are still waiting the
    // total stays put; once they have played, a frozen 57 would be the bug.
    publish(windowAt(133));
    view.rerender(<Capsule demo={false} filter="all" onFilter={() => {}} onExitDemo={() => {}} />);
    expect(proofs()).toEqual([57]);
    expect(evaluated()).toEqual([100]);
    play(30);
    expect(proofs()).toEqual([27]);
    expect(evaluated()).toEqual([100]);
    expect(
      screen.getAllByTestId("filter-pass").every((node) => node.textContent?.includes("27")),
    ).toBe(true);
    expect(
      screen.getAllByTestId("filter-reject").every((node) => node.textContent?.includes("73")),
    ).toBe(true);
    expect(document.querySelector(".mobile-dock")?.textContent).toContain("27 / 100");

    const same = feeds.history;
    refetchSame();
    expect(feeds.history).toBe(same);
    view.rerender(<Capsule demo={false} filter="all" onFilter={() => {}} onExitDemo={() => {}} />);
    advance(3000);
    expect(
      screen
        .getAllByTestId("capsule-status")
        .every((node) => node.textContent?.startsWith("Last capsule")),
    ).toBe(true);
    expect(proofs()).toEqual([27]);
    expect(evaluated()).toEqual([100]);
    expect(document.querySelector(".mobile-dock")?.textContent).toContain("27 / 100");

    fireEvent.click(screen.getByRole("button", { name: /Proofs · evaluations/ }));
    expect(screen.getAllByTestId("stat-proofs").every((node) => node.textContent === "27")).toBe(
      true,
    );
    expect(
      screen.getAllByTestId("stat-evaluated").every((node) => node.textContent === "100"),
    ).toBe(true);
  }, 20_000);
});
