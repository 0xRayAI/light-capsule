import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CapsuleEngine, type BurstInput } from "@/lib/capsule/engine";

const BACKGROUND = "#050d1a";

describe("Sun animation", () => {
  let engine: CapsuleEngine;
  let frame: FrameRequestCallback | undefined;
  let screenFills: string[];
  let context: CanvasRenderingContext2D;
  let strokes: { color: string; alpha: number; arc: boolean }[];
  let drawingArc: boolean;

  const texts = () => vi.mocked(context.fillText).mock.calls.map(([text]) => String(text));
  const run = (seconds: number) => {
    for (let ms = 1000; ms <= 1000 + seconds * 1000; ms += 50) frame?.(ms);
  };

  beforeEach(() => {
    screenFills = [];
    strokes = [];
    drawingArc = false;
    context = {
      fillStyle: "",
      // Sprite canvases are 64px; anything wider that starts at the corner covers the screen.
      fillRect: (x: number, y: number, width: number) => {
        if (x === 0 && y === 0 && width > 64) screenFills.push(String(context.fillStyle));
      },
      createRadialGradient: () => ({ addColorStop: vi.fn() }),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      measureText: () => ({ width: 10 }),
      beginPath: vi.fn(() => { drawingArc = false; }),
      arc: vi.fn(() => { drawingArc = true; }),
      fill: vi.fn(),
      stroke: vi.fn(() => {
        strokes.push({ color: String(context.strokeStyle), alpha: context.globalAlpha, arc: drawingArc });
      }),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      drawImage: vi.fn(),
      fillText: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context);
    vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => {
      frame = callback;
      return 1;
    }));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    engine = new CapsuleEngine(document.createElement("canvas"));
  });

  afterEach(() => {
    engine.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    frame = undefined;
  });

  const proof: BurstInput = {
    id: "proof-1", verdict: "PASS", time: 0, tdf: null, vortexAlignment: 0.2, mode: "replay",
  };

  it("starts still, and in Still view an evaluation gets a label instead of a burst", () => {
    expect(requestAnimationFrame).not.toHaveBeenCalled();
    engine.burst(proof);
    expect(requestAnimationFrame).not.toHaveBeenCalled();
    expect(context.lineTo).not.toHaveBeenCalled();
    expect(texts()).toContain("SELECTED / PASS");
  });

  it("never fills the whole screen with light: no screen-wide flash for a proof or a major flare", () => {
    engine.setSolar({ xrayLong: 0.01, xrayShort: 0.01, kp: 9, spectralIndex: 1, activity: "extreme" });
    engine.setReducedMotion(false);
    engine.start();
    engine.burst({ ...proof, mode: "live" });
    run(3);
    expect(screenFills.length).toBeGreaterThan(10);
    expect(screenFills.every((color) => color === BACKGROUND)).toBe(true);
  });

  it("streams light and erupts a labelled burst for every evaluation while playing", () => {
    engine.setReducedMotion(false);
    engine.start();
    engine.burst(proof);
    run(3);
    expect(context.lineTo).toHaveBeenCalled();
    expect(texts().some((text) => text.includes("replay") && text.includes("PASS"))).toBe(true);
  });

  it("adds the vortex comet only for a validated vortex (alignment 0.75 or more)", () => {
    engine.setReducedMotion(false);
    engine.start();
    engine.burst({ ...proof, vortexAlignment: 0.74 });
    run(3);
    expect(texts().some((text) => text.includes("vortex"))).toBe(false);
    engine.burst({ ...proof, vortexAlignment: 0.75 });
    run(3);
    expect(texts()).toContain("✦ vortex 0.750 · PASS");
  });

  it("emits no beams without solar readings and no spinning light without evaluations", () => {
    engine.setReducedMotion(false);
    engine.start();
    run(10);
    expect(context.lineTo).not.toHaveBeenCalled();
    expect(context.drawImage).not.toHaveBeenCalled();
    expect(context.arc).not.toHaveBeenCalled();
  });

  it("streams all available solar signals without spawning vortexes", () => {
    engine.setSolar({ xrayLong: 1e-6, xrayShort: 1e-8, kp: 2, spectralIndex: 0.5, activity: "quiet" });
    engine.setReducedMotion(false);
    engine.start();
    run(2);
    expect(context.createLinearGradient).toHaveBeenCalled();
    expect(context.lineTo).toHaveBeenCalled();
    expect(context.arc).not.toHaveBeenCalled();
    const stops = vi.mocked(context.createLinearGradient).mock.results.flatMap((r) =>
      vi.mocked(r.value.addColorStop).mock.calls.map((c: [number, string]) => c[1]));
    expect(stops).toContain("rgba(255,168,56,1)");
    expect(stops).toContain("rgba(70,188,255,1)");
    expect(stops).toContain("rgba(232,92,210,1)");
  });

  it("does not invent beams for missing short-band or spectral readings", () => {
    engine.setSolar({ xrayLong: 1e-6, xrayShort: null, kp: 2, spectralIndex: null, activity: "quiet" });
    engine.setReducedMotion(false);
    engine.start();
    run(1);
    const stops = vi.mocked(context.createLinearGradient).mock.results.flatMap((r) =>
      vi.mocked(r.value.addColorStop).mock.calls.map((c: [number, string]) => c[1]));
    expect(stops).toContain("rgba(255,168,56,1)");
    expect(stops).not.toContain("rgba(70,188,255,1)");
    expect(stops).not.toContain("rgba(232,92,210,1)");
  });

  it("makes measured beams brighter as flux increases", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    engine.setReducedMotion(false);
    engine.start();
    engine.setSolar({ xrayLong: 1e-9, xrayShort: null, kp: 2, spectralIndex: null, activity: "quiet" });
    run(1);
    const low = Math.max(...strokes.map((s) => s.alpha));
    strokes = [];
    engine.setSolar({ xrayLong: 1e-4, xrayShort: null, kp: 2, spectralIndex: null, activity: "quiet" });
    run(1);
    expect(Math.max(...strokes.map((s) => s.alpha))).toBeGreaterThan(low);
  });

  it("keeps passed vortex funnels bright blue", () => {
    engine.setReducedMotion(false);
    engine.start();
    engine.burst({ ...proof, vortexAlignment: 0.9 });
    run(3);
    const rings = strokes.filter((s) => s.arc && s.color === "rgba(150,225,255,.9)");
    expect(rings.length).toBeGreaterThan(0);
    expect(Math.max(...rings.map((s) => s.alpha))).toBeGreaterThan(0.7);
    expect(texts()).toContain("✦ vortex 0.900 · PASS");
  });

  it("dims rejected vortex funnels and edges them red without changing qualification", () => {
    engine.setReducedMotion(false);
    engine.start();
    engine.burst({ ...proof, verdict: "REJECT", vortexAlignment: 0.9 });
    run(3);
    // The Sun's launch ring expires before the funnel reaches full size.
    const rings = strokes.slice(-200).filter((s) => s.arc && s.color === "#d9463a");
    expect(rings.length).toBeGreaterThan(0);
    expect(Math.max(...rings.map((s) => s.alpha))).toBeLessThanOrEqual(0.31);
    expect(strokes.some((s) => s.color === "rgba(150,225,255,.9)")).toBe(false);
    expect(texts()).toContain("✦ vortex 0.900 · REJECT");
  });

  it("draws a signed witness as its advisory band, not as a verdict or a vortex", () => {
    const witness: BurstInput = {
      id: "w-quiet",
      verdict: "UNKNOWN",
      time: Date.UTC(2026, 11, 18, 21, 4),
      tdf: null,
      vortexAlignment: 0.95,
      mode: "replay",
      witness: { band: "QUIET", signed: true, keyId: "witness-key-1" },
    };
    engine.burst(witness);
    expect(texts()).toContain("SELECTED / WITNESS · QUIET");
    expect(texts()).toContain("Signed witness · witness-key-1");
    expect(texts().some((text) => /PASS|REJECT|NEEDS REVISION|UNKNOWN|vortex/.test(text))).toBe(false);

    engine.setReducedMotion(false);
    engine.start();
    engine.burst({ ...witness, mode: "live" });
    run(3);
    expect(texts().some((text) => text.includes("QUIET"))).toBe(true);
    expect(texts().some((text) => text.includes("Signed witness · witness-key-1"))).toBe(true);
    expect(texts().some((text) => text.includes("vortex"))).toBe(false);
    expect(texts().some((text) => /PASS|REJECT|NEEDS REVISION/.test(text))).toBe(false);
    expect(screenFills.every((color) => color === BACKGROUND)).toBe(true);
  });

  it("draws no moving light under reduced motion", () => {
    engine.setSolar({ xrayLong: 1e-6, xrayShort: 1e-8, kp: 2, spectralIndex: 0.5, activity: "quiet" });
    engine.setReducedMotion(true);
    engine.start();
    engine.burst(proof);
    run(3);
    expect(context.lineTo).not.toHaveBeenCalled();
  });
});
