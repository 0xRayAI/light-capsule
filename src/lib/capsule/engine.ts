// Canvas engine for the Light Capsule, as in the original site: sunlight streams from
// the Sun toward the viewer, every evaluation erupts as a verdict burst with a labelled
// waypoint, and a validated vortex flies out as a spinning comet shaped like a funnel. The original's
// screen-wide flash is deliberately left out. Browser-only; create it in an effect.

import { utcStamp, type Verdict } from "./feed";

type Band = 0 | 1 | 2;
type RGB = readonly [number, number, number];
type Triple = [number, number, number];
type Sprite = HTMLCanvasElement;
type VerdictKey = "PASS" | "NEEDS_REVISION" | "REJECT";

export interface SolarInput {
  xrayLong: number;
  xrayShort: number | null;
  kp: number;
  spectralIndex: number | null;
  activity: string;
}

export interface BurstInput {
  id: string;
  verdict: Verdict;
  time: number;
  tdf: string | null;
  vortexAlignment: number | null;
  mode: "live" | "replay" | "demo";
  seal?: "open" | "match" | "diff";
}

const TAU = Math.PI * 2;
const BANDS: readonly Band[] = [0, 1, 2];
// Canvas mirrors of the --xray-long / --xray-short / --spectral tokens in styles.css.
const BAND_RGB: readonly [RGB, RGB, RGB] = [
  [255, 168, 56],
  [70, 188, 255],
  [232, 92, 210],
];
const WARM: RGB = [255, 205, 130];
const HOT: RGB = [190, 215, 255];
const BACKGROUND = "#050d1a";
const LABEL_FONT = '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (c: RGB, t: RGB, k: number): Triple => [
  Math.round(lerp(c[0], t[0], k)),
  Math.round(lerp(c[1], t[1], k)),
  Math.round(lerp(c[2], t[2], k)),
];

function radialSprite(stops: ReadonlyArray<readonly [number, string]>): Sprite {
  const e = document.createElement("canvas");
  e.width = e.height = 64;
  const g = e.getContext("2d");
  if (g) {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const [at, color] of stops) gr.addColorStop(at, color);
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  }
  return e;
}

interface VerdictStyle {
  count: number;
  scale: number;
  bloom: string;
  stroke: string;
  life: number;
  label: string;
}

const VERDICT_STYLE: Record<VerdictKey, VerdictStyle> = {
  PASS: { count: 320, scale: 1, bloom: "255,220,150", stroke: "#ffe2a8", life: 4.4, label: "#ffffff" },
  NEEDS_REVISION: { count: 140, scale: 0.62, bloom: "255,180,80", stroke: "#ffb454", life: 3.2, label: "#ffd08a" },
  REJECT: { count: 80, scale: 0.45, bloom: "210,60,45", stroke: "#d9463a", life: 2.6, label: "#ff9a8a" },
};
const VERDICT_TEXT: Record<Verdict, string> = {
  PASS: "PASS",
  NEEDS_REVISION: "NEEDS REVISION",
  REJECT: "REJECT",
  UNKNOWN: "UNKNOWN",
};
const styleKey = (v: Verdict): VerdictKey => (v === "PASS" || v === "REJECT" ? v : "NEEDS_REVISION");

function tempOf(activity: string): number {
  const a = activity.toLowerCase();
  if (/extreme|severe/.test(a)) return 1;
  if (/high|strong|storm|major/.test(a)) return 0.8;
  if (/active|moderate/.test(a)) return 0.55;
  if (/unsettled|minor/.test(a)) return 0.3;
  return 0.05;
}

interface WavePoint {
  a: number;
  d: number;
  sp: number;
  sz: number;
  white: boolean;
}
interface Wave {
  t: number;
  pts: WavePoint[];
  key: VerdictKey;
}
interface Waypoint {
  ang: number;
  p: number;
  age: number;
  key: VerdictKey;
  line1: string;
  line2: string;
  swirl: number;
  seal: "open" | "match" | "diff";
}
interface VortexBurst {
  ang: number;
  p: number;
  rot: number;
  alignment: number;
  verdict: Verdict;
  swirl: number;
}

export class CapsuleEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private W = 2;
  private H = 2;
  private dpr = 1;
  private cx = 0;
  private cy = 0;
  private rMax = 1;
  private sunR = 1;
  private px = 0;
  private py = 0;
  private a0 = 0;
  private swirlK = 1;
  private clock = 0;
  private last = 0;
  private raf = 0;
  private running = false;
  private reduced = true;
  private selected: BurstInput | null = null;
  private small = false;
  private solarObserved = false;
  private readonly motes: Array<{
    alive: boolean;
    p: number;
    ang: number;
    sp: number;
    sw: number;
    sd: number;
    band: Band;
  }> = [];
  private readonly moteFree: number[] = [];
  private readonly moteAcc = [0, 0, 0];
  private readonly beams = Array.from({ length: 210 }, (_, i) => ({
    band: (i % 3) as Band,
    angle: Math.random() * TAU,
    progress: Math.random(),
    speed: 0.75 + Math.random() * 0.5,
  }));

  private solar: SolarInput = { xrayLong: 3.7e-7, xrayShort: 1e-9, kp: 2, spectralIndex: 0.5, activity: "quiet" };
  private turb = 0.25;
  private temp = 0.05;
  private spriteTemp = -1;
  private sprites: [Sprite, Sprite, Sprite];
  private readonly verdictSprites: Record<VerdictKey, Sprite>;

  private waves: Wave[] = [];
  private waypoints: Waypoint[] = [];
  private vortexBursts: VortexBurst[] = [];
  private queue: BurstInput[] = [];
  private queueAt = -10;
  private bloom = 0;
  private bloomColor = "255,214,140";
  private readonly onResize = () => this.resize();

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D is not available");
    this.canvas = canvas;
    this.ctx = ctx;
    const blank = radialSprite([]);
    this.sprites = [blank, blank, blank];
    this.verdictSprites = {
      PASS: radialSprite([
        [0, "rgba(255,255,255,1)"],
        [0.18, "rgba(255,236,190,.9)"],
        [0.5, "rgba(255,196,110,.22)"],
        [1, "rgba(255,180,90,0)"],
      ]),
      NEEDS_REVISION: radialSprite([
        [0, "rgba(255,226,170,1)"],
        [0.18, "rgba(255,176,70,.85)"],
        [0.5, "rgba(230,140,40,.2)"],
        [1, "rgba(200,110,20,0)"],
      ]),
      REJECT: radialSprite([
        [0, "rgba(255,170,150,1)"],
        [0.18, "rgba(220,60,50,.85)"],
        [0.5, "rgba(150,25,25,.22)"],
        [1, "rgba(110,10,10,0)"],
      ]),
    };
    for (let i = 0; i < 700; i++) {
      this.motes.push({ alive: false, p: 0, ang: 0, sp: 0, sw: 0, sd: 1, band: 0 });
      this.moteFree.push(i);
    }
    this.buildSprites();
    this.resize();
    window.addEventListener("resize", this.onResize);
    // Paint one frame so a paused or reduced-motion visitor still sees the Sun.
    this.render(0);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = 0;
    this.raf = requestAnimationFrame(this.frame);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  destroy() {
    this.stop();
    window.removeEventListener("resize", this.onResize);
  }

  setReducedMotion(reduced: boolean) {
    this.reduced = reduced;
    if (!this.running) this.render(0);
  }

  setSolar(s: SolarInput) {
    this.solar = s;
    this.solarObserved = true;
  }

  /** Queue an evaluation to erupt from the Sun. Bursts are spaced so they never stack. */
  burst(input: BurstInput) {
    this.selected = input;
    // Still view and reduced motion get a label beside the Sun instead of a burst.
    if (this.running && !this.reduced) {
      if (this.queue.length < 8) this.queue.push(input);
    } else this.render(0);
  }

  private resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.small = w < 700;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.small ? 1.5 : 1.75);
    this.W = this.canvas.width = Math.max(2, Math.floor(w * this.dpr));
    this.H = this.canvas.height = Math.max(2, Math.floor(h * this.dpr));
    this.rMax = Math.min(this.W, this.H);
    this.sunR = Math.min(this.W, this.H) * 0.042;
    if (!this.running) this.render(0);
  }

  private buildSprites() {
    this.spriteTemp = this.temp;
    const tint = mix(WARM, HOT, this.temp);
    for (const b of BANDS) {
      const rgb = mix(BAND_RGB[b], tint, 0.18).join(",");
      this.sprites[b] = radialSprite([
        [0, "rgba(255,255,255,1)"],
        [0.14, `rgba(${rgb},.85)`],
        [0.5, `rgba(${rgb},.16)`],
        [1, `rgba(${rgb},0)`],
      ]);
    }
  }

  private radius(p: number) {
    return this.sunR * 0.35 + this.rMax * Math.pow(p, 2.3);
  }

  private pos(ang: number, p: number, swirl: number) {
    const a =
      ang +
      this.a0 +
      swirl * Math.pow(p, 1.4) * this.swirlK +
      Math.sin(ang * 3 + this.clock * 0.7 + p * 5) * this.turb * 0.1 * p;
    const r = this.radius(p);
    this.px = this.cx + Math.cos(a) * r;
    this.py = this.cy + Math.sin(a) * r;
  }

  private fire(x: BurstInput) {
    const key = styleKey(x.verdict);
    const K = VERDICT_STYLE[key];
    this.bloom = key === "PASS" ? 1 : key === "NEEDS_REVISION" ? 0.5 : 0.32;
    this.bloomColor = K.bloom;
    const n = Math.round(
      K.count * (this.small ? 0.6 : 1) * (x.mode === "live" ? 1.3 : x.mode === "replay" ? 0.85 : 1),
    );
    const pts: WavePoint[] = [];
    for (let q = 0; q < n; q++) {
      pts.push({
        a: (q / n) * TAU + (Math.random() - 0.5) * 0.25,
        d: Math.random() * 0.1,
        sp: 0.55 + Math.random() * 0.9,
        sz: 0.6 + Math.random() * 1.1,
        white: Math.random() < 0.25,
      });
    }
    this.waves.push({ t: 0, pts, key });
    if (this.waves.length > 4) this.waves.shift();
    const hm = utcStamp(x.time, false);
    const prefix = x.mode === "live" ? "● live" : x.mode === "demo" ? "◇ demo" : `↻ replay ${hm}`;
    this.waypoints.push({
      ang: Math.random() * TAU,
      p: 0,
      age: 0,
      key,
      line1: `${prefix} · ${VERDICT_TEXT[x.verdict]}`,
      line2: x.id,
      swirl: (Math.random() - 0.5) * 1.2,
      seal: x.seal ?? "open",
    });
    if (this.waypoints.length > 6) this.waypoints.shift();
    if (x.vortexAlignment !== null && x.vortexAlignment >= 0.75) {
      if (this.vortexBursts.length > 6) this.vortexBursts.shift();
      this.vortexBursts.push({
        ang: Math.random() * TAU,
        p: 0,
        rot: Math.random() * TAU,
        alignment: x.vortexAlignment,
        verdict: x.verdict,
        swirl: (Math.random() - 0.5) * 1.2,
      });
    }
  }

  private readonly frame = (ts: number) => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    const raw = this.last ? (ts - this.last) / 1000 : 0.016;
    this.last = ts;
    this.render(this.reduced ? 0 : Math.min(0.05, raw));
  };

  private label(lines: readonly string[], x: number, y: number, fs: number, color: string, alpha: number) {
    const { ctx } = this;
    ctx.font = `400 ${fs}px ${LABEL_FONT}`;
    ctx.globalCompositeOperation = "source-over";
    ctx.shadowColor = "#000";
    ctx.shadowBlur = 8 * this.dpr;
    ctx.fillStyle = color;
    lines.forEach((line, i) => {
      ctx.globalAlpha = i === 0 ? alpha : alpha * 0.7;
      ctx.fillText(line, x, y + i * fs * 1.3);
    });
    ctx.shadowBlur = 0;
    ctx.globalCompositeOperation = "lighter";
  }

  private render(dt: number) {
    const { ctx, W, H, dpr } = this;
    const t = (this.clock += dt);
    const S = this.solar;

    // Ease the visual parameters toward the measured Sun.
    const k = Math.min(1, dt * 0.9);
    this.turb = lerp(this.turb, 0.3 + 0.7 * clamp(S.kp / 9, 0, 1), k);
    this.temp = lerp(this.temp, tempOf(S.activity), k);
    if (Math.abs(this.temp - this.spriteTemp) > 0.06) this.buildSprites();

    // Centred on the orbital guide in styles.css; the view barely sways.
    const vw = W / dpr;
    this.cx = W * (vw >= 1100 ? 0.48 : 0.5) + Math.sin(t * 0.07) * W * 0.005;
    this.cy = H * (vw < 640 ? 0.46 : 0.49) + Math.cos(t * 0.05) * H * 0.005;
    this.a0 = t * 0.012 + Math.sin(t * 0.03) * 0.25;
    this.swirlK = 0.5 + this.turb * 1.5;

    const next = this.queue[0];
    if (next && t - this.queueAt > 1.3) {
      this.queueAt = t;
      this.queue.shift();
      this.fire(next);
    }

    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";

    // Sun
    const tint = mix(WARM, HOT, this.temp).join(",");
    const sr = this.sunR * (4.2 + Math.sin(t * 1.7) * 0.05);
    const g = ctx.createRadialGradient(this.cx, this.cy, 0, this.cx, this.cy, sr);
    g.addColorStop(0, "rgba(255,255,255,.95)");
    g.addColorStop(0.1, `rgba(${tint},.85)`);
    g.addColorStop(0.35, `rgba(${tint},.22)`);
    g.addColorStop(1, `rgba(${tint},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(this.cx - sr, this.cy - sr, sr * 2, sr * 2);

    // Continuous light represents available readings, never decorative vortexes.
    if (this.solarObserved && this.running && !this.reduced) {
      const fluxStrength = (value: number | null, floor: number) =>
        value !== null && Number.isFinite(value) && value > 0
          ? clamp((Math.log10(value) - floor) / 5, 0.08, 1)
          : 0;
      const strengths = [
        fluxStrength(S.xrayLong, -9),
        fluxStrength(S.xrayShort, -11),
        S.spectralIndex !== null && Number.isFinite(S.spectralIndex)
          ? clamp(S.spectralIndex, 0, 1) : 0,
      ];
      for (const beam of this.beams) {
        const strength = strengths[beam.band] ?? 0;
        if (strength <= 0) continue;
        beam.progress = (beam.progress + dt * (0.1 + strength * 0.13) * beam.speed) % 1;
        const p = beam.progress;
        this.pos(beam.angle, Math.max(0, p - 0.014 - p * 0.018), 0.12);
        const x0 = this.px;
        const y0 = this.py;
        this.pos(beam.angle, p, 0.12);
        const rgb = BAND_RGB[beam.band].join(",");
        const trail = ctx.createLinearGradient(x0, y0, this.px, this.py);
        trail.addColorStop(0, `rgba(${rgb},0)`);
        trail.addColorStop(1, `rgba(${rgb},1)`);
        ctx.globalAlpha = Math.min(1, p * 5) * Math.min(1, (1 - p) * 6) * (0.12 + strength * 0.3);
        ctx.strokeStyle = trail;
        ctx.lineWidth = (0.5 + p * 1.2) * dpr;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(this.px, this.py);
        ctx.stroke();
      }
      for (let band = 0; band < 3; band++) {
        const strength = strengths[band] ?? 0;
        if (strength <= 0) continue;
        this.moteAcc[band] = (this.moteAcc[band] ?? 0) + 36 * strength * dt;
        while ((this.moteAcc[band] ?? 0) >= 1 && this.moteFree.length) {
          this.moteAcc[band] = (this.moteAcc[band] ?? 0) - 1;
          const i = this.moteFree.pop();
          if (i === undefined) break;
          const mote = this.motes[i];
          if (!mote) break;
          mote.alive = true;
          mote.p = Math.random() * 0.02;
          mote.ang = Math.random() * TAU;
          mote.sp = 0.16 + Math.random() * 0.18;
          mote.sw = (Math.random() - 0.5) * 2;
          mote.sd = 0.5 + Math.random();
          mote.band = band as Band;
        }
      }
      for (let i = 0; i < this.motes.length; i++) {
        const mote = this.motes[i];
        if (!mote?.alive) continue;
        mote.p += mote.sp * dt * (0.85 + (strengths[0] ?? 0) * 0.4);
        if (mote.p >= 1) {
          mote.alive = false;
          this.moteFree.push(i);
          continue;
        }
        const strength = strengths[mote.band] ?? 0;
        const al = Math.min(
          1,
          strength * (0.35 + 0.65 * Math.min(1, mote.p * 2.5)) * (mote.p > 0.88 ? (1 - mote.p) / 0.12 : 1),
        );
        if (al < 0.02) continue;
        const size = (1.4 + 8 * Math.pow(mote.p, 1.2)) * mote.sd * dpr;
        this.pos(mote.ang, mote.p, mote.sw);
        const x = this.px;
        const y = this.py;
        this.pos(mote.ang, Math.max(0, mote.p - 0.02 - 0.04 * mote.p), mote.sw);
        const rgb = BAND_RGB[mote.band].join(",");
        ctx.globalAlpha = al;
        ctx.strokeStyle = `rgba(${rgb},1)`;
        ctx.lineWidth = Math.max(0.8 * dpr, size * 0.35);
        ctx.beginPath();
        ctx.moveTo(this.px, this.py);
        ctx.lineTo(x, y);
        ctx.stroke();
        if (size > 2 * dpr) {
          ctx.globalAlpha = al * 0.65;
          ctx.drawImage(this.sprites[mote.band], x - size * 1.6, y - size * 1.6, size * 3.2, size * 3.2);
        }
      }
      ctx.globalAlpha = 1;
    }
    const minDim = Math.min(W, H);

    // Vortex bursts (aligned evaluations): drawn after the clear so they are actually visible.
    this.vortexBursts = this.vortexBursts.filter((v) => {
      v.p += dt * 0.2;
      v.rot += dt * 4.2;
      if (v.p >= 0.98) return false;
      this.pos(v.ang, v.p, v.swirl);
      const vx = this.px;
      const vy = this.py;
      const rv = (10 + minDim * 0.26 * Math.pow(v.p, 1.25)) * 0.6;
      const fade = (v.p < 0.1 ? v.p / 0.1 : 1) * (v.p > 0.8 ? (0.98 - v.p) / 0.18 : 1);
      const grow = Math.min(1, v.p * 4);
      // A funnel seen down its mouth: the rim faces the viewer and the throat recedes
      // back toward the Sun, so deeper rings shrink, darken and slide sunward.
      const toSunX = this.cx - vx;
      const toSunY = this.cy - vy;
      const toSun = Math.hypot(toSunX, toSunY) || 1;
      const lean = rv * 0.62;
      const dirX = (toSunX / toSun) * lean;
      const dirY = (toSunY / toSun) * lean;
      const coneR = (depth: number) => rv * (0.05 + 0.95 * Math.pow(1 - depth, 1.9));
      const rejected = v.verdict === "REJECT";
      // An approved vortex is drawn after the verdict burst so the proof shockwave
      // does not cover it. Rejected funnels stay here, dim and red.
      if (!rejected) return true;
      const show = fade * grow * 0.38;

      // The dark throat, so the centre reads as depth rather than glow.
      const tx = vx + dirX;
      const ty = vy + dirY;
      const throat = ctx.createRadialGradient(tx, ty, 0, tx, ty, rv * 0.5);
      throat.addColorStop(0, "rgba(1,4,12,.95)");
      throat.addColorStop(0.45, "rgba(3,10,24,.6)");
      throat.addColorStop(1, "rgba(3,10,24,0)");
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = show;
      ctx.fillStyle = throat;
      ctx.beginPath();
      ctx.arc(tx, ty, rv * 0.5, 0, TAU);
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";

      // Cone walls: rings that tighten, dim and turn faster the deeper they sit.
      ctx.strokeStyle = "#d9463a";
      for (let k = 0; k < 8; k++) {
        const depth = k / 8;
        const turn = v.rot * (0.5 + depth * 1.6) + k * 0.9;
        ctx.globalAlpha = show * (0.8 - depth * 0.62);
        ctx.lineWidth = (1.5 - depth * 0.9) * dpr;
        ctx.beginPath();
        ctx.arc(vx + dirX * depth, vy + dirY * depth, coneR(depth), -turn, TAU - turn - 1.1);
        ctx.stroke();
      }

      // Spiral arms wind down the wall, coiling tighter into the throat.
      for (let a = 0; a < 4; a++) {
        for (let q = 0; q < 30; q++) {
          const depth = q / 30;
          const th = (a * TAU) / 4 + v.rot + depth * depth * 7.5 + depth * 1.4;
          const rr = coneR(depth);
          const sz = (1.1 + (1 - depth) * 7.4) * dpr * (0.6 + v.p);
          ctx.globalAlpha = Math.max(0, show * (0.95 - depth * 0.8));
          ctx.drawImage(
            this.verdictSprites.REJECT,
            vx + dirX * depth + Math.cos(th) * rr - sz,
            vy + dirY * depth + Math.sin(th) * rr - sz,
            sz * 2,
            sz * 2,
          );
        }
      }
      if (v.p > 0.22) {
        const fs = Math.round((10 + v.p * 4) * dpr);
        const text = `✦ vortex ${v.alignment.toFixed(3)} · ${VERDICT_TEXT[v.verdict]}`;
        ctx.font = `400 ${fs}px ${LABEL_FONT}`;
        const tw = ctx.measureText(text).width;
        const lx = clamp(vx - tw / 2, 8, W - tw - 8);
        const ly = clamp(vy + rv * 1.05 + fs * 1.4, fs * 2, H - fs * 2);
        this.label([text], lx, ly, fs, "#ff9a8a", fade);
      }
      return true;
    });

    // Verdict explosions
    this.bloom = Math.max(0, this.bloom - dt * 1.6);
    if (this.bloom > 0) {
      const br = this.sunR * (3 + 7 * (1 - this.bloom));
      const bg = ctx.createRadialGradient(this.cx, this.cy, 0, this.cx, this.cy, br);
      bg.addColorStop(0, `rgba(255,255,255,${this.bloom})`);
      bg.addColorStop(0.25, `rgba(${this.bloomColor},${this.bloom * 0.6})`);
      bg.addColorStop(1, `rgba(${this.bloomColor},0)`);
      ctx.globalAlpha = this.bloom * 0.2;
      ctx.fillStyle = bg;
      ctx.fillRect(this.cx - br, this.cy - br, br * 2, br * 2);
    }
    this.waves = this.waves.filter((wv) => {
      const K = VERDICT_STYLE[wv.key];
      const sprite = this.verdictSprites[wv.key];
      wv.t += dt;
      if (wv.t > K.life + 0.9) return false;
      const T = wv.t;
      const life = T < 0.12 ? T / 0.12 : T > K.life ? Math.max(0, 1 - (T - K.life) / 0.9) : 1;
      for (const q of wv.pts) {
        const e = Math.max(0, T - q.d);
        if (e <= 0) continue;
        const p = Math.min(1.05, (0.012 + (0.05 + 0.42 * q.sp) * e * e) * K.scale + (K.scale < 1 ? 0.01 : 0));
        if (p >= 1.05) continue;
        const pp = Math.max(0, p - (0.012 + 0.05 * p) * (0.6 + e * 0.5));
        this.pos(q.a, pp, 0);
        const x0 = this.px;
        const y0 = this.py;
        this.pos(q.a, p, 0);
        const sz = (1.2 + 9 * Math.pow(p, 1.1)) * q.sz * dpr * (0.55 + 0.45 * K.scale);
        const al = life * Math.min(1, e * 6) * (0.75 + 0.25 * q.sp) * (0.45 + 0.55 * K.scale);
        ctx.globalAlpha = Math.min(1, al * 0.66);
        ctx.strokeStyle = q.white && wv.key === "PASS" ? "#ffffff" : K.stroke;
        ctx.lineWidth = Math.max(0.8 * dpr, sz * 0.38);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(this.px, this.py);
        ctx.stroke();
        if (sz > 2 * dpr) {
          ctx.globalAlpha = Math.min(1, al * 0.48);
          ctx.drawImage(sprite, this.px - sz * 1.6, this.py - sz * 1.6, sz * 3.2, sz * 3.2);
        }
      }
      if (T < 0.7) {
        const rr = this.sunR * (1 + T * 9 * K.scale);
        ctx.globalAlpha = (1 - T / 0.7) * 0.5 * K.scale + 0.05;
        ctx.strokeStyle = K.stroke;
        ctx.lineWidth = (1 + 5 * (1 - T / 0.7)) * dpr;
        ctx.beginPath();
        ctx.arc(this.cx, this.cy, rr, 0, TAU);
        ctx.stroke();
      }
      return true;
    });

    // Approved vortexes, from the original capsule: a bright spiral on top of the proof burst.
    for (const v of this.vortexBursts) {
      if (v.verdict === "REJECT") continue;
      this.pos(v.ang, v.p, v.swirl);
      const vx = this.px;
      const vy = this.py;
      const rv = (10 + minDim * 0.32 * Math.pow(v.p, 1.25)) * 0.6;
      const fade = (v.p < 0.1 ? v.p / 0.1 : 1) * (v.p > 0.8 ? (0.98 - v.p) / 0.18 : 1);
      const grow = Math.min(1, v.p * 4);
      ctx.globalCompositeOperation = "lighter";
      for (let a = 0; a < 4; a++) {
        for (let q = 1; q <= 22; q++) {
          const depth = q / 22;
          const th = (a * TAU) / 4 + v.rot + depth * 3.4;
          const rr = rv * depth;
          const sz = (2.2 + depth * 7) * dpr * (0.6 + v.p);
          ctx.globalAlpha = Math.max(0, fade * (1 - depth * 0.45) * 0.95 * grow);
          ctx.drawImage(
            (a + q) % 2 ? this.sprites[1] : this.sprites[2],
            vx + Math.cos(th) * rr - sz,
            vy + Math.sin(th) * rr - sz,
            sz * 2,
            sz * 2,
          );
        }
      }
      const core = rv * 0.35;
      ctx.globalAlpha = fade * 0.9 * grow;
      ctx.drawImage(this.verdictSprites.PASS, vx - core, vy - core, core * 2, core * 2);
      ctx.globalAlpha = fade * 0.8;
      ctx.strokeStyle = "rgba(150,225,255,.9)";
      ctx.lineWidth = 1.2 * dpr;
      ctx.beginPath();
      ctx.arc(vx, vy, rv * 1.05, -v.rot, TAU - v.rot - 0.9);
      ctx.stroke();
      if (v.p > 0.1) {
        const fs = Math.round((9 + v.p * 8) * dpr);
        const text = `✦ vortex ${v.alignment.toFixed(3)} · ${VERDICT_TEXT[v.verdict]}`;
        ctx.font = `400 ${fs}px ${LABEL_FONT}`;
        const tw = ctx.measureText(text).width;
        let lx = vx - rv * 1.1 - 6 * dpr - tw;
        if (lx < 8) lx = vx + rv * 1.1 + 6 * dpr;
        lx = clamp(lx, 8, W - tw - 8);
        const ly = clamp(vy + rv * 0.4, fs * 2, H - fs * 3);
        this.label([text], lx, ly, fs, "#bfe9ff", fade);
      }
    }

    // Waypoints: one labelled marker per evaluation, readable once clear of the Sun's glare.
    ctx.textBaseline = "middle";
    this.waypoints = this.waypoints.filter((w) => {
      const scale = VERDICT_STYLE[w.key].scale;
      w.age += dt;
      w.p = Math.min(1.02, (0.012 + 0.2 * w.age * w.age) * scale + (scale < 1 ? 0.01 : 0));
      if (w.p >= 1.02 || w.age > (scale < 1 ? 7 : 5.2)) return false;
      this.pos(w.ang, w.p, w.swirl);
      const x = this.px;
      const y = this.py;
      const s = (5 + Math.pow(w.p, 1.1) * 30) * dpr;
      const end = scale < 1 ? 5.4 : 3.6;
      const fade = (w.age > end ? Math.max(0, 1 - (w.age - end) / 1.4) : 1) * Math.min(1, w.age * 3);
      ctx.globalAlpha = fade;
      ctx.drawImage(this.verdictSprites[w.key], x - s * 2, y - s * 2, s * 4, s * 4);
      const ring = w.seal === "match" ? "rgba(80,230,200,.95)" : w.seal === "diff" ? "rgba(220,90,70,.85)" : "rgba(255,255,255,.55)";
      ctx.globalAlpha = fade * (w.seal === "match" ? 0.95 : 0.45);
      ctx.strokeStyle = ring;
      ctx.lineWidth = (w.seal === "match" ? 2.4 : 1.15) * dpr;
      ctx.beginPath();
      ctx.arc(x, y, s * 1.7, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = fade;
      ctx.strokeStyle = "rgba(255,255,255,.9)";
      ctx.lineWidth = 1.2 * dpr;
      ctx.beginPath();
      ctx.moveTo(x - s * 1.4, y);
      ctx.lineTo(x + s * 1.4, y);
      ctx.moveTo(x, y - s * 1.4);
      ctx.lineTo(x, y + s * 1.4);
      ctx.stroke();
      if (this.radius(w.p) > this.sunR * 4.4) {
        const fs = Math.round((11 + w.p * 4) * dpr);
        ctx.font = `400 ${fs}px ${LABEL_FONT}`;
        const tw = Math.max(ctx.measureText(w.line1).width, ctx.measureText(w.line2).width);
        let lx = x + s * 1.6 + 6 * dpr;
        if (lx + tw > W - 8) lx = x - s * 1.6 - 6 * dpr - tw;
        lx = clamp(lx, 8, W - tw - 8);
        const ly = clamp(y, fs * 2, H - fs * 3);
        this.label([w.line1, w.line2], lx, ly, fs, VERDICT_STYLE[w.key].label, fade);
      }
      return true;
    });
    ctx.globalAlpha = 1;

    // Still view: name the selected evaluation beside the Sun, without motion.
    if (this.selected && (!this.running || this.reduced)) {
      const x = this.selected;
      const fs = Math.round(11 * dpr);
      const mode = x.mode === "live" ? "LIVE" : x.mode === "demo" ? "SIMULATED" : "SELECTED";
      const lines = [`${mode} / ${VERDICT_TEXT[x.verdict]}`, x.id];
      if ((x.vortexAlignment ?? 0) >= 0.75) lines.push(`✦ vortex ${(x.vortexAlignment ?? 0).toFixed(3)}`);
      ctx.font = `400 ${fs}px ${LABEL_FONT}`;
      const tw = Math.max(...lines.map((line) => ctx.measureText(line).width));
      this.label(lines, this.cx - tw / 2, this.cy + this.sunR * 5.2, fs, "#dbe6f5", 1);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    }
  }
}
