import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Capsule } from "@/components/capsule/Capsule";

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

type Phase =
  "hold" | "base" | "plus" | "historical" | "fresh" | "later" | "missing" | "down" | "empty";

let historyGate = gate();
let witnessGate = gate();
let historyPhase: Phase = "hold";
let witnessPhase: Phase = "hold";

function gate() {
  let resolve: (value: Response) => void = () => {};
  const promise = new Promise<Response>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function rawGov(minute: number, verdict = "PASS") {
  return {
    proposal: `gov-${minute}`,
    timestamp: `2026-12-15T12:${String(minute).padStart(2, "0")}:00.000Z`,
    response: {
      evaluatedAtMs: Date.UTC(2026, 11, 15, 12, minute),
      fullBox7DVerdict: verdict,
    },
  };
}

function rawWitness(id: string, band: string, iso: string, action: string) {
  return {
    witnessId: id,
    advisoryBand: band,
    witnessedAt: iso,
    observedAt: iso,
    signature: `sig-${id}`,
    keyId: "witness-key-1",
    action,
  };
}

const baseHistory = [rawGov(1), rawGov(2, "NEEDS_REVISION"), rawGov(3, "REJECT")];
const extraGov = rawGov(4, "PASS");
const oldWitness = rawWitness(
  "old-quiet",
  "QUIET",
  "2026-12-15T10:00:00.000Z",
  "historical quiet window",
);
const newWitness = rawWitness(
  "new-active",
  "ACTIVE",
  "2026-12-15T12:40:00.000Z",
  "fresh active window",
);

function statuses(): string[] {
  return screen.getAllByTestId("capsule-status").map((node) => node.textContent ?? "");
}

describe("first witness payload is a baseline", () => {
  beforeEach(() => {
    historyGate = gate();
    witnessGate = gate();
    historyPhase = "hold";
    witnessPhase = "hold";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(performance.now() + 5000);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("witness_history")) {
        if (witnessPhase === "hold") return witnessGate.promise;
        if (witnessPhase === "missing")
          return Promise.resolve(new Response("missing", { status: 404 }));
        if (witnessPhase === "down") return Promise.resolve(new Response("down", { status: 503 }));
        if (witnessPhase === "empty") return Promise.resolve(Response.json({ entries: [] }));
        if (witnessPhase === "fresh") {
          return Promise.resolve(Response.json({ entries: [oldWitness, newWitness] }));
        }
        if (witnessPhase === "later") {
          return Promise.resolve(Response.json({ entries: [newWitness] }));
        }
        return Promise.resolve(Response.json({ entries: [oldWitness] }));
      }
      if (url.includes("/history")) {
        if (historyPhase === "hold") return historyGate.promise;
        if (historyPhase === "plus")
          return Promise.resolve(Response.json([...baseHistory, extraGov]));
        return Promise.resolve(Response.json(baseHistory));
      }
      return Promise.resolve(Response.json([]));
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function flush(ms = 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  function mount() {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    const view = render(
      <QueryClientProvider client={client}>
        <Capsule demo={false} filter="all" onFilter={() => {}} onExitDemo={() => {}} />
      </QueryClientProvider>,
    );
    return { client, ...view };
  }

  it("does not play a delayed first /witness_history as live, and does play a later receipt", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = mount();

    historyPhase = "base";
    historyGate.resolve(Response.json(baseHistory));
    await flush(20);
    expect(statuses().some((line) => line.startsWith("Live capsule"))).toBe(false);

    witnessPhase = "historical";
    witnessGate.resolve(Response.json({ entries: [oldWitness] }));
    // Long enough for a mistaken live nudge (100ms) to have fired.
    await flush(500);

    expect(screen.getAllByText("historical quiet window").length).toBeGreaterThan(0);
    expect(statuses().some((line) => line.startsWith("Live capsule"))).toBe(false);
    expect(screen.queryByText(/new since you arrived/)).not.toBeInTheDocument();
    expect(error).not.toHaveBeenCalled();

    witnessPhase = "fresh";
    await act(async () => {
      await client.refetchQueries({ queryKey: ["capsule", "witness-history"] });
    });
    await flush(200);

    expect(statuses().every((line) => line.startsWith("Live capsule"))).toBe(true);
    expect(statuses().every((line) => line.includes("Witness ACTIVE · signed"))).toBe(true);
    expect(screen.getAllByText("fresh active window").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/new since you arrived/).length).toBeGreaterThan(0);
  });

  it("settles a 404 witness fallback so a later governance row can still play live", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = mount();

    historyPhase = "base";
    historyGate.resolve(Response.json(baseHistory));
    await flush(20);

    witnessPhase = "missing";
    witnessGate.resolve(new Response("missing", { status: 404 }));
    await flush(500);

    expect(statuses().some((line) => line.startsWith("Live capsule"))).toBe(false);
    expect(error).not.toHaveBeenCalled();

    historyPhase = "plus";
    await act(async () => {
      await client.refetchQueries({ queryKey: ["capsule", "dynamo-history"] });
    });
    await flush(200);

    expect(statuses().every((line) => line.startsWith("Live capsule"))).toBe(true);
    expect(screen.getAllByText("gov-4").length).toBeGreaterThan(0);
  });

  it("does not announce historical receipts as live after a transient witness failure recovers", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = mount();

    historyPhase = "base";
    historyGate.resolve(Response.json(baseHistory));
    await flush(20);

    witnessPhase = "down";
    witnessGate.resolve(new Response("down", { status: 503 }));
    await flush(500);

    expect(statuses().some((line) => line.startsWith("Live capsule"))).toBe(false);
    expect(screen.queryByText("historical quiet window")).not.toBeInTheDocument();
    expect(error).not.toHaveBeenCalled();

    historyPhase = "plus";
    await act(async () => {
      await client.refetchQueries({ queryKey: ["capsule", "dynamo-history"] });
    });
    await flush(200);

    expect(statuses().every((line) => line.startsWith("Live capsule"))).toBe(true);
    expect(screen.getAllByText("gov-4").length).toBeGreaterThan(0);

    witnessPhase = "historical";
    await act(async () => {
      await client.refetchQueries({ queryKey: ["capsule", "witness-history"] });
    });
    await flush(500);

    expect(screen.getAllByText("historical quiet window").length).toBeGreaterThan(0);
    expect(statuses().some((line) => line.includes("Witness"))).toBe(false);

    witnessPhase = "fresh";
    await act(async () => {
      await client.refetchQueries({ queryKey: ["capsule", "witness-history"] });
    });
    await flush(200);

    expect(statuses().every((line) => line.startsWith("Live capsule"))).toBe(true);
    expect(statuses().every((line) => line.includes("Witness ACTIVE · signed"))).toBe(true);
    expect(screen.getAllByText("fresh active window").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/new since you arrived/).length).toBeGreaterThan(0);
  });

  it("baselines a real empty HTTP 200 so a later receipt can play live", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = mount();

    historyPhase = "base";
    historyGate.resolve(Response.json(baseHistory));
    await flush(20);

    witnessPhase = "empty";
    witnessGate.resolve(Response.json({ entries: [] }));
    await flush(500);

    expect(statuses().some((line) => line.startsWith("Live capsule"))).toBe(false);
    expect(error).not.toHaveBeenCalled();

    witnessPhase = "later";
    await act(async () => {
      await client.refetchQueries({ queryKey: ["capsule", "witness-history"] });
    });
    await flush(200);

    expect(statuses().every((line) => line.startsWith("Live capsule"))).toBe(true);
    expect(statuses().every((line) => line.includes("Witness ACTIVE · signed"))).toBe(true);
    expect(screen.getAllByText("fresh active window").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/new since you arrived/).length).toBeGreaterThan(0);
  });
});
