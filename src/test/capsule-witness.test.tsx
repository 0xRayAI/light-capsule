import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EvaluationDetail } from "@/components/capsule/EvaluationDetail";
import { EvaluationsPanel, type Filter } from "@/components/capsule/EvaluationsPanel";
import { fetchWitnessHistory } from "@/hooks/use-capsule-feeds";
import {
  DYNAMO_WITNESS_HISTORY_URL,
  mergeFeeds,
  normalizeEntry,
  normalizeWitness,
  parseWitnessHistory,
  replaySinceLast,
  stablePanelTotals,
  streamPanelTotals,
  summarize,
  takeNew,
  witnessEvaluatedAtMs,
  witnessObservedLabel,
  witnessSignatureLabel,
  witnessStreamLabel,
  type AdvisoryBand,
  type Evaluation,
} from "@/lib/capsule/feed";

const BASE = Date.UTC(2026, 11, 18, 12, 0, 0);

function gov(index: number, verdict = "PASS"): Evaluation {
  const time = BASE + index * 60_000;
  return normalizeEntry({
    proposal: `gov-${index}`,
    timestamp: new Date(time).toISOString(),
    response: { evaluatedAtMs: time, fullBox7DVerdict: verdict, vortexAlignment: 0.2 },
  });
}

function wit(
  id: string,
  index: number,
  band: AdvisoryBand,
  extra: Record<string, unknown> = {},
): Evaluation {
  const observed = new Date(BASE + index * 60_000).toISOString();
  const witnessed = new Date(BASE + index * 60_000 + 30_000).toISOString().replace(/Z$/, "");
  const row = normalizeWitness({
    witnessId: id,
    advisoryBand: band,
    witnessedAt: witnessed,
    observedAt: observed,
    signature: `sig-${id}`,
    keyId: "witness-key-1",
    action: `note ${id}`,
    solarProvenance: {
      observedAt: observed,
      xrayFlux: 2.5e-6,
      kpIndex: 4,
      protonFlux: 12.5,
      imfBz: -5.5,
      bzSource: "DSCOVR",
    },
    ...extra,
  });
  if (!row) throw new Error(`witness ${id} did not parse`);
  return row;
}

const receipt = {
  witnessId: "alpha",
  advisoryBand: "QUIET",
  witnessedAt: "2026-12-18T21:04:00",
  observedAt: "2026-12-18T21:03:00Z",
  signature: "ed25519-sig",
  keyId: "witness-key-1",
  action: "hold the window",
  solarProvenance: { observedAt: "2026-12-18T21:03:00Z", xrayFlux: 1.2e-6, kpIndex: 3 },
};

describe("witness history parsing", () => {
  it("reads history, entries, receipts, and a top-level array", () => {
    for (const json of [
      { history: [receipt] },
      { entries: [receipt] },
      { receipts: [receipt] },
      [receipt],
    ]) {
      const [row] = parseWitnessHistory(json);
      expect(row?.key).toBe("witness:alpha");
      expect(row?.kind).toBe("witness");
      expect(row?.witness?.advisoryBand).toBe("QUIET");
    }
  });

  it("treats a missing route shape as an empty list and drops rows with no stable id", () => {
    expect(parseWitnessHistory(null)).toEqual([]);
    expect(parseWitnessHistory({})).toEqual([]);
    expect(parseWitnessHistory({ history: null })).toEqual([]);
    expect(parseWitnessHistory({ receipts: [{ advisoryBand: "STORM" }] })).toEqual([]);
  });

  it("dedupes on witnessId, falls back to actionHash, and keeps a zone-less clock in UTC", () => {
    const doubled = parseWitnessHistory({ history: [receipt, { ...receipt }] });
    expect(doubled).toHaveLength(1);
    const byHash = parseWitnessHistory([
      { actionHash: "abc123", advisoryBand: "ACTIVE", timestamp: "2026-12-18T21:00:00Z" },
    ]);
    expect(byHash[0]?.key).toBe("witness:abc123");
    expect(byHash[0]?.witness?.signed).toBe(false);
    expect(byHash[0]?.kind).toBe("witness");

    const expected = Date.UTC(2026, 11, 18, 21, 4, 0);
    expect(witnessEvaluatedAtMs(receipt)).toBe(expected);
    expect(doubled[0]?.evaluatedAtMs).toBe(expected);
    expect(doubled[0]?.time).toBe(expected);
    expect(doubled[0]?.observedAt).toBe(Date.UTC(2026, 11, 18, 21, 3, 0));
  });

  it("does not coerce an advisory band into a governance verdict", () => {
    const row = normalizeWitness({
      ...receipt,
      witnessId: "storm",
      advisoryBand: "STORM",
      recommendation: "REJECT",
      fullBox7DVerdict: "PASS",
    });
    expect(row?.verdict).toBe("UNKNOWN");
    expect(row?.isProof).toBe(false);
    expect(row?.isVortex).toBe(false);
    expect(row?.witness?.advisoryBand).toBe("STORM");
    expect(summarize(row ? [row] : [])).toMatchObject({
      total: 1,
      pass: 0,
      revise: 0,
      reject: 0,
      vortex: 0,
      witness: 1,
    });
    expect(witnessStreamLabel(row!)).toBe("Witness STORM · signed");
    expect(witnessSignatureLabel(row?.witness)).toBe("Signed witness · witness-key-1");
    expect(witnessObservedLabel(row?.observedAt ?? null)).toMatch(/^NOAA /);
  });

  it("reads a Phase 1 WitnessHistoryEntry, including nested receipt telemetry", () => {
    const observedAt = "2026-12-18T20:57:30.000Z";
    const telemetryWindow = "2026-12-18T20:55:00.000Z";
    const evaluatedAtMs = Date.UTC(2026, 11, 18, 21, 4, 0);
    const evaluatedAt = new Date(evaluatedAtMs).toISOString();
    const disclosure =
      "Telemetry is an operator-attested TLS observation of NOAA SWPC. NOAA SWPC feeds are unsigned TLS. This receipt records that observation and does not claim safety authority.";
    // Shape of WitnessHistoryEntry in htafolla/chrono-warp-drive mcp/lib/witnessSolar.ts.
    const entry = {
      kind: "witness",
      proposal: "hold the flare window open",
      timestamp: evaluatedAt,
      evaluatedAtMs,
      witnessId: "wtn_11111111-2222-4333-8444-555555555555",
      actionHash: "abc123deadbeef",
      telemetryWindow,
      solarStabilityBand: "MODERATE",
      snapshotHash: "feedcafefeedcafe",
      trustDisclosure: disclosure,
      keyId: "witness-key-1",
      signature: "ed25519-signature-bytes",
      persisted: true,
      receipt: {
        schema: "witness-receipt-v1",
        kind: "witness",
        witnessId: "wtn_11111111-2222-4333-8444-555555555555",
        evaluatedAtMs,
        evaluatedAt,
        canonicalAction: "hold the flare window open",
        actionHash: "abc123deadbeef",
        telemetryWindow,
        solarStabilityBand: "MODERATE",
        solarProvenance: {
          snapshotHash: "feedcafefeedcafe",
          source: "NOAA_SWPC",
          transport: "operator-attested-tls",
          signedBySource: false,
          telemetryWindow,
          observedAt,
          bzSource: "https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json",
          bzObservedAt: "2026-12-18T20:56:00.000Z",
          values: {
            kpIndex: 4,
            flareClass: "C",
            xrayFlux: 2.5e-6,
            xrayShort: 1.1e-7,
            protonFlux: 12.5,
            imfBz: -6.2,
          },
        },
        trust: {
          kind: "operator-attested-tls-observation",
          source: "NOAA_SWPC",
          signedFeed: false,
          safetyAuthority: false,
          disclosure,
        },
        keyId: "witness-key-1",
        alg: "EdDSA",
      },
    };

    const row = parseWitnessHistory({ entries: [entry] })[0];
    expect(row?.kind).toBe("witness");
    expect(row?.key).toBe("witness:wtn_11111111-2222-4333-8444-555555555555");
    expect(row?.verdict).toBe("UNKNOWN");
    expect(row?.witness?.advisoryBand).toBe("MODERATE");
    expect(row?.evaluatedAtMs).toBe(evaluatedAtMs);
    expect(row?.time).toBe(evaluatedAtMs);
    expect(row?.observedAt).toBe(Date.parse(observedAt));
    expect(row?.observedAt).not.toBe(Date.parse(telemetryWindow));
    expect(row?.witness?.keyId).toBe("witness-key-1");
    expect(row?.witness?.signature).toBe("ed25519-signature-bytes");
    expect(row?.witness?.signed).toBe(true);
    expect(row?.witness?.actionHash).toBe("abc123deadbeef");
    expect(row?.solar.xrayLong).toBe(2.5e-6);
    expect(row?.solar.xrayShort).toBe(1.1e-7);
    expect(row?.solar.kp).toBe(4);
    expect(row?.witness?.protonFlux).toBe(12.5);
    expect(row?.witness?.imfBz).toBe(-6.2);
    expect(row?.witness?.bzSource).toBe(
      "https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json",
    );
    expect(row?.proposal).toBe("hold the flare window open");

    const nestedOnly = normalizeWitness({
      receipt: {
        witnessId: "wtn_receipt_only",
        evaluatedAtMs,
        actionHash: "hash-from-receipt",
        telemetryWindow,
        solarStabilityBand: "ACTIVE",
        keyId: "key-from-receipt",
        signature: "sig-from-receipt",
        solarProvenance: {
          observedAt,
          bzSource: "DSCOVR",
          values: {
            kpIndex: 5,
            xrayFlux: 3e-6,
            xrayShort: 2e-8,
            protonFlux: 20,
            imfBz: -8,
          },
        },
      },
    });
    expect(nestedOnly?.key).toBe("witness:wtn_receipt_only");
    expect(nestedOnly?.evaluatedAtMs).toBe(evaluatedAtMs);
    expect(nestedOnly?.witness?.advisoryBand).toBe("ACTIVE");
    expect(nestedOnly?.witness?.keyId).toBe("key-from-receipt");
    expect(nestedOnly?.witness?.signature).toBe("sig-from-receipt");
    expect(nestedOnly?.witness?.actionHash).toBe("hash-from-receipt");
    expect(nestedOnly?.observedAt).toBe(Date.parse(observedAt));
    expect(nestedOnly?.solar.kp).toBe(5);
    expect(nestedOnly?.solar.xrayLong).toBe(3e-6);
    expect(nestedOnly?.solar.xrayShort).toBe(2e-8);
    expect(nestedOnly?.witness?.protonFlux).toBe(20);
    expect(nestedOnly?.witness?.imfBz).toBe(-8);
    expect(nestedOnly?.witness?.bzSource).toBe("DSCOVR");
  });
});

describe("witness fetch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("returns an empty list on 404, 5xx, a bad body, and a network error without logging", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cases = [
      async () => new Response("missing", { status: 404 }),
      async () => new Response("down", { status: 503 }),
      async () => new Response("not-json", { status: 200 }),
      async () => {
        throw new TypeError("Failed to fetch");
      },
    ];
    for (const responder of cases) {
      vi.stubGlobal("fetch", vi.fn(responder));
      await expect(fetchWitnessHistory(new AbortController().signal)).resolves.toEqual({
        rows: [],
        ok: false,
      });
    }
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("marks a real HTTP 200 as ok, including an empty list", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ entries: [] })),
    );
    await expect(fetchWitnessHistory(new AbortController().signal)).resolves.toEqual({
      rows: [],
      ok: true,
    });
  });

  it("parses a live payload and rethrows only when this query is aborted", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ history: [receipt] })),
    );
    const result = await fetchWitnessHistory(new AbortController().signal);
    expect(result.ok).toBe(true);
    expect(result.rows.map((row) => row.key)).toEqual(["witness:alpha"]);
    expect(fetch).toHaveBeenCalledWith(
      DYNAMO_WITNESS_HISTORY_URL,
      expect.objectContaining({ cache: "no-store" }),
    );

    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("The operation was aborted", "AbortError");
      }),
    );
    await expect(fetchWitnessHistory(controller.signal)).rejects.toThrow(/aborted/i);
  });
});

describe("merged feed, takeNew, and stablePanelTotals", () => {
  it("keeps witness ids unique beside governance and does not replay them", () => {
    const governance = gov(10, "PASS");
    const sameInstant = wit("same-text", 10, "MODERATE", {
      action: governance.proposal,
      witnessedAt: new Date(governance.time).toISOString().replace(/Z$/, ""),
    });
    expect(sameInstant.key).toBe("witness:same-text");
    expect(sameInstant.key).not.toBe(governance.key);
    expect(sameInstant.evaluatedAtMs).toBe(governance.evaluatedAtMs);
    const governanceOnly = [governance];
    expect(mergeFeeds(governanceOnly, [])).toBe(governanceOnly);

    const merged = mergeFeeds([governance], [sameInstant]);
    expect(merged.map((row) => row.kind).sort()).toEqual(["governance", "witness"]);
    expect(summarize(merged)).toMatchObject({
      total: 2,
      pass: 1,
      revise: 0,
      reject: 0,
      witness: 1,
    });

    const seen = new Set<string>();
    for (const row of merged) seen.add(row.key);
    expect(takeNew(merged, seen)).toEqual([]);
    // A quiet refetch returns the same array.
    expect(takeNew(merged, seen)).toEqual([]);

    const again = wit("same-text", 10, "MODERATE");
    const freshWitness = wit("beta", 12, "ACTIVE");
    const freshGov = gov(11, "REJECT");
    const next = mergeFeeds([freshGov, governance], [again, freshWitness]);
    expect(takeNew(next, seen).map((row) => row.key)).toEqual(
      [freshGov, freshWitness].sort((a, b) => a.time - b.time).map((row) => row.key),
    );
    expect(takeNew(next, seen)).toEqual([]);
  });

  it("does not rewind totals when a mixed window slides or a replay restarts", () => {
    const openedGov = Array.from({ length: 90 }, (_, index) =>
      gov(200 - index, index < 50 ? "PASS" : "REJECT"),
    );
    const openedWit = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((slot) =>
      wit(`open-${slot}`, 100 + slot, slot % 2 ? "QUIET" : "STORM"),
    );
    const opened = mergeFeeds(openedGov, openedWit);
    expect(opened).toHaveLength(100);
    for (let i = 1; i < opened.length; i++) {
      expect(opened[i - 1]!.time).toBeGreaterThanOrEqual(opened[i]!.time);
    }
    const full = summarize(opened);
    expect(full.witness).toBe(10);
    expect(full.pass + full.reject + full.revise + full.witness).toBe(full.total);
    expect(full.revise).toBe(0);

    const slidGov = Array.from({ length: 90 }, (_, index) =>
      gov(230 - index, index < 20 ? "PASS" : "REJECT"),
    );
    const slidWit = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((slot) =>
      wit(`slide-${slot}`, 140 + slot, "ACTIVE"),
    );
    const slid = mergeFeeds(slidGov, slidWit);
    const after = summarize(slid);
    expect(after.total).toBe(100);
    expect(after.pass).toBe(20);
    expect(after.pass).not.toBe(full.pass);
    expect(after.witness).toBe(10);
    expect(after.revise).toBe(0);
    expect(stablePanelTotals(full, after, slid.length)).toEqual(after);

    const prefix = streamPanelTotals(slid, replaySinceLast(slid), 1, [], false);
    expect(prefix.total).toBeLessThan(after.total);
    expect(stablePanelTotals(after, prefix, slid.length)).toEqual(after);
    expect(stablePanelTotals(after, prefix, slid.length).pass).toBe(after.pass);

    const seen = new Set(opened.map((row) => row.key));
    const fresh = takeNew(slid, seen);
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.every((row) => !opened.some((old) => old.key === row.key))).toBe(true);
    expect(takeNew(slid, seen)).toEqual([]);

    const waiting = streamPanelTotals(slid, replaySinceLast(slid), 0, fresh, true);
    expect(waiting.total).toBeLessThan(after.total);
    expect(stablePanelTotals(after, waiting, slid.length)).toEqual(after);
  });
});

describe("witness rendering", () => {
  const governance = gov(4, "NEEDS_REVISION");
  const proof = gov(5, "PASS");
  const witness = wit("alpha", 6, "QUIET");
  const rows = [witness, proof, governance];

  function panel(filter: Filter, onAir: Evaluation | null = null) {
    return (
      <EvaluationsPanel
        evaluations={rows}
        totals={summarize(rows)}
        filter={filter}
        onFilter={() => {}}
        onSelect={() => {}}
        activeKey={onAir?.key ?? null}
        sessionNew={0}
        now={BASE + 60 * 60_000}
        state="ready"
        onAir={onAir}
      />
    );
  }

  it("shows the advisory band, the signature, and the NOAA time without counting a verdict", () => {
    const view = render(panel("all", witness));
    expect(screen.getAllByTestId("witness-mark").length).toBeGreaterThan(0);
    expect(screen.getAllByText("QUIET").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Signed witness · witness-key-1").length).toBeGreaterThan(0);
    expect(screen.getAllByTestId("witness-noaa")[0]).toHaveTextContent(
      witnessObservedLabel(witness.observedAt),
    );
    expect(screen.getAllByText("note alpha").length).toBeGreaterThan(0);
    expect(screen.getByTestId("stat-proofs")).toHaveTextContent("1");
    expect(screen.getByTestId("stat-evaluated")).toHaveTextContent("3");
    expect(screen.getByTestId("filter-pass")).toHaveTextContent("1");
    expect(screen.getByTestId("filter-revise")).toHaveTextContent("1");
    expect(screen.getByTestId("filter-reject")).toHaveTextContent("0");
    expect(screen.getByTestId("filter-all")).toHaveTextContent("3");

    view.rerender(panel("revise"));
    expect(screen.queryByText("QUIET")).not.toBeInTheDocument();
    expect(screen.queryByText("note alpha")).not.toBeInTheDocument();
    expect(screen.getByText("gov-4")).toBeInTheDocument();

    view.rerender(panel("pass"));
    expect(screen.queryByText("QUIET")).not.toBeInTheDocument();
    expect(screen.getByText("gov-5")).toBeInTheDocument();
    expect(screen.queryByText("note alpha")).not.toBeInTheDocument();
  });

  it("opens a witness card with the band, the key, and the NOAA observation", () => {
    render(
      <EvaluationDetail
        evaluation={witness}
        seal={undefined}
        onClose={() => {}}
        onReplay={() => {}}
      />,
    );
    const detail = screen.getByTestId("witness-detail");
    expect(detail).toHaveTextContent("QUIET");
    expect(detail).toHaveTextContent("Signed witness · witness-key-1");
    expect(detail).toHaveTextContent("witness-key-1");
    expect(detail).toHaveTextContent("NOAA observed");
    expect(detail).toHaveTextContent(
      witnessObservedLabel(witness.observedAt).replace(/^NOAA /, ""),
    );
    expect(screen.getByText("note alpha")).toBeInTheDocument();
    expect(screen.queryByText("Pass · proof")).not.toBeInTheDocument();
    expect(screen.queryByText("Reject")).not.toBeInTheDocument();
    expect(screen.queryByText("Needs revision")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show on the Sun" }));
  });
});
