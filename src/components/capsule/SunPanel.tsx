import {
  activityFromFlux,
  flareClass,
  formatDuration,
  utcStamp,
  type FluxPoint,
} from "@/lib/capsule/feed";
import { cn } from "@/lib/utils";

export interface SunReadings {
  xrayLong: number | null;
  xrayShort: number | null;
  kp: number | null;
  kpSource: "NOAA" | "Dynamo" | "event" | null;
  spectralIndex: number | null;
  spectralFromEvent: boolean;
  xrayLongFromEvent: boolean;
  xrayShortFromEvent: boolean;
  activity: string | null;
  observedAt: number | null;
  series: FluxPoint[];
  /** Observation time to mark on the live series, only when the series covers it. */
  markAt: number | null;
  noaa: "ok" | "loading" | "error";
  /** Numbers are the evaluation on the Sun, not the live GOES reading. */
  fromEvent: boolean;
}

const CLASS_AT: Record<number, string> = { [-8]: "A", [-7]: "B", [-6]: "C", [-5]: "M", [-4]: "X" };

function FluxChart({ series, markAt }: { series: FluxPoint[]; markAt: number | null }) {
  const W = 280;
  const H = 104;
  const padL = 18;
  const padB = 4;
  const first = series[0];
  const last = series.at(-1);
  if (series.length < 2 || !first || !last) {
    return (
      <div className="flex h-[104px] items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
        Waiting for the last six hours of X-ray readings…
      </div>
    );
  }
  const logs = series.map((p) => Math.log10(p.flux));
  let lo = Math.min(...logs) - 0.25;
  let hi = Math.max(...logs) + 0.25;
  if (hi - lo < 1.3) {
    const mid = (hi + lo) / 2;
    lo = mid - 0.65;
    hi = mid + 0.65;
  }
  const t0 = first.t;
  const span = Math.max(1, last.t - t0);
  const x = (t: number) => padL + ((t - t0) / span) * (W - padL - 4);
  const y = (l: number) => 4 + (1 - (l - lo) / (hi - lo)) * (H - padB - 8);
  const line = series
    .map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(logs[i] ?? lo).toFixed(1)}`)
    .join("");
  const area = `${line}L${x(last.t).toFixed(1)},${H}L${padL},${H}Z`;
  const decades: number[] = [];
  for (let d = Math.ceil(lo); d <= Math.floor(hi); d++) decades.push(d);
  const lastY = y(Math.log10(last.flux));
  const markX = markAt !== null && markAt >= first.t && markAt <= last.t ? x(markAt) : null;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-[104px] w-full"
      role="img"
      aria-label={`Long-band X-ray flux over the last ${formatDuration(span)}, currently class ${flareClass(last.flux)}`}
    >
      <defs>
        <linearGradient id="flux-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--xray-long)" stopOpacity="0.35" />
          <stop offset="1" stopColor="var(--xray-long)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {decades.map((d) => (
        <g key={d}>
          <line x1={padL} x2={W} y1={y(d)} y2={y(d)} stroke="var(--border)" strokeDasharray="2 4" />
          <text x={0} y={y(d) - 3} className="fill-muted-foreground font-mono text-[10px]">
            {CLASS_AT[d] ?? ""}
          </text>
        </g>
      ))}
      <path d={area} fill="url(#flux-fill)" />
      <path
        d={line}
        fill="none"
        stroke="var(--xray-long)"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      {markX !== null ? (
        <line
          x1={markX}
          x2={markX}
          y1={4}
          y2={H - padB}
          stroke="var(--foreground)"
          strokeDasharray="2 2"
        />
      ) : null}
      <circle cx={x(last.t)} cy={lastY} r="6" fill="var(--xray-long)" opacity="0.25" />
      <circle cx={x(last.t)} cy={lastY} r="2.6" fill="var(--foreground)" />
    </svg>
  );
}

function kpWord(kp: number): string {
  if (kp >= 5) return `storm G${Math.min(5, Math.floor(kp) - 4)}`;
  if (kp >= 4) return "active";
  if (kp >= 3) return "unsettled";
  return "quiet";
}

function Row({
  swatch,
  label,
  value,
  note,
  testId,
}: {
  swatch?: string;
  label: string;
  value: string;
  note?: string | undefined;
  testId?: string | undefined;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        {swatch ? (
          <span className={cn("size-2 shrink-0 rounded-full", swatch)} aria-hidden="true" />
        ) : null}
        <span className="truncate text-[13px] text-muted-foreground">{label}</span>
      </div>
      <div className="text-right">
        <span className="font-mono text-[13px] tabular-nums text-foreground" data-testid={testId}>
          {value}
        </span>
        {note ? (
          <span className="ml-2 font-mono text-[11px] text-muted-foreground">{note}</span>
        ) : null}
      </div>
    </div>
  );
}

const sci = (v: number | null) => (v === null ? "—" : `${v.toExponential(2)} W/m²`);

export function SunPanel({ readings, now }: { readings: SunReadings; now: number }) {
  const {
    xrayLong,
    xrayShort,
    kp,
    kpSource,
    spectralIndex,
    spectralFromEvent,
    xrayLongFromEvent,
    xrayShortFromEvent,
    observedAt,
    series,
    markAt,
    noaa,
    fromEvent,
  } = readings;
  const activity = readings.activity ?? (xrayLong === null ? null : activityFromFlux(xrayLong));
  const age = observedAt === null ? null : now - observedAt;
  const stale = !fromEvent && (noaa === "error" || (age !== null && age > 15 * 60_000));

  return (
    <section aria-labelledby="sun-now-title" className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h2 id="sun-now-title" className="eyebrow" data-testid="sun-headline">
          {fromEvent ? "This evaluation" : "The Sun now"}
        </h2>
        <p
          className={cn("font-mono text-[11px]", stale ? "text-revise" : "text-muted-foreground")}
          data-testid="sun-measured"
        >
          {fromEvent && observedAt !== null
            ? `Snapshot ${utcStamp(observedAt, false)} · ${formatDuration(age ?? 0)} ago`
            : noaa === "error" && observedAt === null
              ? "NOAA unreachable"
              : observedAt === null
                ? "Connecting to NOAA…"
                : `Measured ${utcStamp(observedAt, false)} · ${formatDuration(age ?? 0)} ago`}
        </p>
      </header>

      <div className="flex items-end justify-between gap-4">
        <div>
          <p
            className="font-display text-6xl leading-none tracking-tight text-foreground"
            data-testid="flare-class"
          >
            {flareClass(xrayLong)}
          </p>
          <p className="mt-2 text-[13px] text-muted-foreground">
            Flare class
            {activity ? (
              <>
                {" "}
                · Sun is <span className="text-foreground">{activity}</span>
              </>
            ) : null}
          </p>
        </div>
      </div>

      <FluxChart series={series} markAt={markAt} />
      <div className="-mt-2 flex justify-between font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
        <span>6 h ago</span>
        <span>X-ray long band</span>
        <span>latest</span>
      </div>
      {markAt !== null ? (
        <p className="-mt-2 font-mono text-[10px] text-muted-foreground">
          Live GOES chart · marker is this evaluation
        </p>
      ) : null}

      <div className="divide-y divide-border border-t">
        <Row
          swatch="bg-xray-long"
          label="X-ray long · 0.1–0.8 nm"
          value={sci(xrayLong)}
          note={xrayLongFromEvent ? "snapshot" : undefined}
          testId="xray-long"
        />
        <Row
          swatch="bg-xray-short"
          label="X-ray short · 0.05–0.4 nm"
          value={sci(xrayShort)}
          note={xrayShortFromEvent ? "snapshot" : undefined}
          testId="xray-short"
        />
        <Row
          swatch="bg-spectral"
          label="Spectral index"
          value={spectralIndex === null ? "—" : spectralIndex.toFixed(3)}
          note={spectralFromEvent ? "snapshot" : "Dynamo"}
          testId="spectral-index"
        />
      </div>

      <div>
        <div className="flex items-baseline justify-between">
          <p className="text-[13px] text-muted-foreground">Planetary Kp · geomagnetic turbulence</p>
          <p className="font-mono text-[13px] tabular-nums">
            {kp === null ? "—" : kp.toFixed(2)}
            {kp !== null ? (
              <span className="ml-2 text-[11px] text-muted-foreground">{kpWord(kp)}</span>
            ) : null}
          </p>
        </div>
        <div
          className="mt-2 grid grid-cols-9 gap-1"
          role="meter"
          aria-label="Planetary Kp index"
          aria-valuemin={0}
          aria-valuemax={9}
          aria-valuenow={kp ?? 0}
        >
          {Array.from({ length: 9 }, (_, i) => (
            <span
              key={i}
              className={cn(
                "h-1.5 rounded-full",
                kp !== null && i < Math.round(kp)
                  ? i >= 4
                    ? "bg-reject"
                    : i >= 3
                      ? "bg-revise"
                      : "bg-primary"
                  : "bg-input",
              )}
            />
          ))}
        </div>
        {kpSource === "Dynamo" ? (
          <p className="mt-2 text-[11px] text-revise">
            NOAA's Kp feed is unavailable — showing Dynamo's last snapshot.
          </p>
        ) : null}
      </div>
    </section>
  );
}
