import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CapsuleEngine, REVISION_RGB, sunAnchor, type BurstInput } from "@/lib/capsule/engine";

const root = path.resolve(__dirname, "../..");
const css = readFileSync(path.join(root, "src/styles.css"), "utf8");

describe("Sun stays centred on its orbital guide", () => {
  let engine: CapsuleEngine;
  let frame: FrameRequestCallback | undefined;
  let centres: [number, number][];
  let context: CanvasRenderingContext2D;

  const viewport = (w: number, h: number, dpr = 1) => {
    Object.defineProperty(window, "innerWidth", { value: w, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: h, configurable: true });
    Object.defineProperty(window, "devicePixelRatio", { value: dpr, configurable: true });
    window.dispatchEvent(new Event("resize"));
  };
  const run = (seconds: number) => {
    for (let ms = 1000; ms <= 1000 + seconds * 1000; ms += 50) frame?.(ms);
  };

  beforeEach(() => {
    centres = [];
    context = {
      fillStyle: "",
      fillRect: vi.fn(),
      // The Sun's own glow is the first radial gradient of each frame, centred on the Sun.
      createRadialGradient: vi.fn(
        (x: number, y: number, _r0: number, _x1: number, _y1: number, r: number) => {
          if (r > 40) centres.push([x, y]);
          return { addColorStop: vi.fn() };
        },
      ),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      measureText: () => ({ width: 10 }),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      drawImage: vi.fn(),
      fillText: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context);
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((cb: FrameRequestCallback) => {
        frame = cb;
        return 1;
      }),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  afterEach(() => {
    engine?.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    frame = undefined;
  });

  it.each([
    [1440, 900, 1],
    [1280, 720, 2],
    [1024, 768, 1.5],
    [768, 1024, 2],
    [390, 844, 3],
  ])("holds one Sun centre across animation ticks at %ix%i", (w, h, dpr) => {
    viewport(w, h, dpr);
    engine = new CapsuleEngine(document.createElement("canvas"));
    engine.setSolar({
      xrayLong: 1e-6,
      xrayShort: 1e-8,
      kp: 5,
      spectralIndex: 0.5,
      activity: "active",
    });
    engine.setReducedMotion(false);
    engine.start();
    centres = [];
    run(8);
    expect(centres.length).toBeGreaterThan(50);
    const xs = new Set(centres.map(([x]) => x));
    const ys = new Set(centres.map(([, y]) => y));
    expect(xs.size).toBe(1);
    expect(ys.size).toBe(1);
    const W = Math.floor(w * Math.min(dpr, w < 700 ? 1.5 : 1.75));
    const H = Math.floor(h * Math.min(dpr, w < 700 ? 1.5 : 1.75));
    const anchor = sunAnchor(W / Math.min(dpr, w < 700 ? 1.5 : 1.75));
    expect([...xs][0]).toBeCloseTo(W * anchor.x, 6);
    expect([...ys][0]).toBeCloseTo(H * anchor.y, 6);
  });

  it("keeps the centre after a resize", () => {
    viewport(1440, 900);
    engine = new CapsuleEngine(document.createElement("canvas"));
    engine.setReducedMotion(false);
    engine.start();
    run(20);
    viewport(390, 844, 2);
    centres = [];
    run(20);
    expect(new Set(centres.map(([x]) => x)).size).toBe(1);
    expect(centres[0]![0]).toBeCloseTo(Math.floor(390 * 1.5) * 0.5, 6);
  });

  it("matches the orbital guide position in styles.css at every breakpoint", () => {
    const rule = (selector: string, within?: string) => {
      const scope = within ? css.slice(css.indexOf(within)) : css;
      const start = scope.indexOf(selector + " {");
      return scope.slice(start, scope.indexOf("}", start));
    };
    const pct = (block: string, prop: string) => {
      const m = block.match(new RegExp(prop + ":\\s*([0-9.]+)%"));
      return m ? Number(m[1]) / 100 : null;
    };
    const base = rule(".orbital-guide");
    expect(sunAnchor(1440)).toEqual({ x: pct(base, "left"), y: pct(base, "top") });
    const mid = rule(".orbital-guide", "@media (max-width: 1099px)");
    expect(sunAnchor(900).x).toBe(pct(mid, "left"));
    expect(sunAnchor(900).y).toBe(pct(base, "top"));
    const small = rule(".orbital-guide", "@media (max-width: 639px)");
    expect(sunAnchor(390)).toEqual({ x: pct(mid, "left"), y: pct(small, "top") });
  });
});

describe("needs revision colour", () => {
  const token = (name: string) => {
    const m = css.match(
      new RegExp("--" + name + ":\\s*oklch\\(([0-9.]+)\\s+([0-9.]+)\\s+([0-9.]+)\\)"),
    );
    if (!m) throw new Error("missing token " + name);
    return { l: Number(m[1]), c: Number(m[2]), h: Number(m[3]) };
  };

  it("is muted, not red, and distinct from pass and reject", () => {
    const revise = token("revise");
    const pass = token("pass");
    const reject = token("reject");
    // Muted: low chroma, well below the saturated amber it replaces (0.15).
    expect(revise.c).toBeLessThanOrEqual(0.06);
    // Not red/orange (red sits near hue 28, orange near 60) and not the gold of pass (hue 90).
    expect(revise.h).toBeGreaterThan(180);
    const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
    expect(hueGap(revise.h, pass.h)).toBeGreaterThan(90);
    expect(hueGap(revise.h, reject.h)).toBeGreaterThan(90);
  });

  it("uses the same muted colour on the canvas bursts", () => {
    const hex = "#" + REVISION_RGB.map((v) => v.toString(16).padStart(2, "0")).join("");
    expect(hex).toBe("#b3abce");
    const engineSrc = readFileSync(path.join(root, "src/lib/capsule/engine.ts"), "utf8");
    for (const old of [
      "255,180,80",
      "#ffb454",
      "#ffd08a",
      "255,226,170",
      "255,176,70",
      "230,140,40",
      "200,110,20",
    ]) {
      expect(engineSrc).not.toContain(old);
    }
    // Every revision colour on the canvas derives from REVISION_RGB.
    expect(engineSrc).not.toMatch(/Math\.sin\(t \* 0\.07\)/);
  });

  it("draws a revision burst in the muted colour", () => {
    const strokes: string[] = [];
    const context = {
      fillStyle: "",
      strokeStyle: "",
      fillRect: vi.fn(),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      measureText: () => ({ width: 10 }),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(function (this: unknown) {
        strokes.push(String(context.strokeStyle));
      }),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      drawImage: vi.fn(),
      fillText: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context);
    let frame: FrameRequestCallback | undefined;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((cb: FrameRequestCallback) => {
        frame = cb;
        return 1;
      }),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const engine = new CapsuleEngine(document.createElement("canvas"));
    engine.setReducedMotion(false);
    engine.start();
    const revise: BurstInput = {
      id: "r",
      verdict: "NEEDS_REVISION",
      time: 0,
      tdf: null,
      vortexAlignment: 0.2,
      mode: "replay",
    };
    engine.burst(revise);
    for (let ms = 1000; ms <= 3000; ms += 50) frame?.(ms);
    expect(strokes).toContain("#b3abce");
    expect(strokes).not.toContain("#ffb454");
    engine.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
});

describe("needs revision vortex funnel", () => {
  it("draws the funnel rings in muted lavender, not the passed funnel blue", () => {
    const strokes: { color: string; arc: boolean }[] = [];
    const images: unknown[] = [];
    let drawingArc = false;
    const context = {
      fillStyle: "",
      strokeStyle: "",
      fillRect: vi.fn(),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      measureText: () => ({ width: 10 }),
      beginPath: vi.fn(() => {
        drawingArc = false;
      }),
      arc: vi.fn(() => {
        drawingArc = true;
      }),
      fill: vi.fn(),
      stroke: vi.fn(() => {
        strokes.push({ color: String(context.strokeStyle), arc: drawingArc });
      }),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      drawImage: vi.fn((img: unknown) => {
        images.push(img);
      }),
      fillText: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context);
    let frame: FrameRequestCallback | undefined;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((cb: FrameRequestCallback) => {
        frame = cb;
        return 1;
      }),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const engine = new CapsuleEngine(document.createElement("canvas"));
    engine.setReducedMotion(false);
    engine.start();
    engine.burst({
      id: "rv",
      verdict: "NEEDS_REVISION",
      time: 0,
      tdf: null,
      vortexAlignment: 0.9,
      mode: "replay",
    });
    for (let ms = 1000; ms <= 4000; ms += 50) frame?.(ms);
    const rings = strokes.slice(-200).filter((s) => s.arc);
    expect(rings.some((s) => s.color === "#b3abce")).toBe(true);
    expect(strokes.some((s) => s.color === "rgba(150,225,255,.9)")).toBe(false);
    expect(strokes.some((s) => s.color === "#d9463a")).toBe(false);
    const texts = vi.mocked(context.fillText).mock.calls.map(([text]) => String(text));
    expect(texts).toContain("✦ vortex 0.900 · NEEDS REVISION");
    engine.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
});
