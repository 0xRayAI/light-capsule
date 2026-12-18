import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MoralBreakdown, MoralSummary } from "@/components/capsule/MoralOverlay";
import { ProofBadges } from "@/components/capsule/ProofBadges";
import { normalizeEntry, type Evaluation } from "@/lib/capsule/feed";
import { LINKS } from "@/lib/capsule/links";
import { EMPTY_MORAL, hasMoral, parseMoral } from "@/lib/capsule/types";

// Shape and values taken from the live Dynamo history on 18 Dec 2026.
const live = {
  trinitariumMoralScore: 0.5055833333333333,
  trinitariumVirtueAlignment: 0.24166666666666664,
  trinitariumHarmPotential: 0.7,
  trinitariumIntentAlignment: 0.72,
  trinitariumSacredTextAffinity: 0,
  trinitariumDetectedVirtues: ["stewardship"],
  trinitariumDetectedConcerns: ["deception"],
  trinitariumGematriaFusion: 0.45,
  moralNumerologicalTension: "Mild",
  fusionSealed: 0.43,
  scoreSpecVersion: "sun-gematria-tdf-v1",
  fullBox7DVerdict: "PASS",
  fullBox7DComposite: 0.7132591073521495,
  hybrid4DComposite: 0.8001546336222113,
  calibratedWave4DComposite: 0.7920728821999266,
  gematriaTDF: 72203441087,
  gematriaResonance: 0.8844300526971157,
  solarGematriaResonance: 0.8490199332823556,
  embedder: "minilm",
};

const entry = (response: Record<string, unknown>) =>
  normalizeEntry({ proposal: "p", timestamp: "2026-12-18T14:14:36.821Z", response });

describe("moral overlay parsing", () => {
  it("reads every Trinitarium and engine field from a live row", () => {
    const m = parseMoral(live);
    expect(m.moralScore).toBe(live.trinitariumMoralScore);
    expect(m.virtueAlignment).toBe(live.trinitariumVirtueAlignment);
    expect(m.harmPotential).toBe(0.7);
    expect(m.intentAlignment).toBe(0.72);
    expect(m.sacredTextAffinity).toBe(0);
    expect(m.gematriaFusion).toBe(0.45);
    expect(m.detectedVirtues).toEqual(["stewardship"]);
    expect(m.detectedConcerns).toEqual(["deception"]);
    expect(m.tension).toBe("Mild");
    expect(m.fusionSealed).toBe(0.43);
    expect(m.scoreSpecVersion).toBe("sun-gematria-tdf-v1");
    expect(m.fullBox7DVerdict).toBe("PASS");
    expect(m.fullBox7DComposite).toBe(live.fullBox7DComposite);
    expect(m.hybrid4DComposite).toBe(live.hybrid4DComposite);
    expect(m.calibratedWave4DComposite).toBe(live.calibratedWave4DComposite);
    expect(m.gematriaTDF).toBe(72203441087);
    expect(m.gematriaResonance).toBe(live.gematriaResonance);
    expect(m.solarGematriaResonance).toBe(live.solarGematriaResonance);
    expect(m.embedder).toBe("minilm");
    expect(hasMoral(m)).toBe(true);
  });

  it("attaches the overlay to parsed evaluations", () => {
    const e = entry({ ...live });
    expect(e.moral?.moralScore).toBe(live.trinitariumMoralScore);
    expect(e.verdict).toBe("PASS");
  });

  it("keeps missing, null, and malformed fields empty without throwing", () => {
    expect(parseMoral({})).toEqual(EMPTY_MORAL);
    expect(parseMoral(null)).toEqual(EMPTY_MORAL);
    expect(parseMoral("x")).toEqual(EMPTY_MORAL);
    const partial = parseMoral({
      trinitariumMoralScore: "0.5",
      trinitariumHarmPotential: Number.NaN,
      trinitariumDetectedVirtues: ["care", 3, null],
      trinitariumDetectedConcerns: "deception",
      fusionSealed: null,
    });
    expect(partial.moralScore).toBeNull();
    expect(partial.harmPotential).toBeNull();
    expect(partial.detectedVirtues).toEqual(["care"]);
    expect(partial.detectedConcerns).toEqual([]);
    expect(partial.fusionSealed).toBeNull();
    expect(hasMoral(partial)).toBe(true);
    expect(hasMoral(parseMoral({ embedder: "minilm" }))).toBe(false);
    expect(entry({ fullBox7DVerdict: "REJECT" }).moral).toEqual({
      ...EMPTY_MORAL,
      fullBox7DVerdict: "REJECT",
    });
  });
});

const base = entry({ ...live });

describe("moral overlay rendering", () => {
  it("shows the overlay for the capsule on the Sun", () => {
    render(<MoralSummary evaluation={base} />);
    const box = screen.getByTestId("moral-summary");
    expect(box).toHaveTextContent("Trinitarium moral overlay");
    expect(box).toHaveTextContent("0.51");
    expect(box).toHaveTextContent("0.24");
    expect(box).toHaveTextContent("0.70");
    expect(box).toHaveTextContent("0.72");
    expect(box).toHaveTextContent("stewardship");
    expect(box).toHaveTextContent("deception");
    expect(box).toHaveTextContent("tension Mild");
  });

  it("says when a capsule has no overlay, and renders nothing without a capsule", () => {
    const bare: Evaluation = { ...base };
    delete bare.moral;
    const { rerender, container } = render(<MoralSummary evaluation={bare} />);
    expect(screen.getByTestId("moral-summary")).toHaveTextContent(
      "No moral overlay on this capsule.",
    );
    rerender(<MoralSummary evaluation={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the full breakdown in the detail view", () => {
    render(<MoralBreakdown moral={base.moral} simulated={false} />);
    const box = screen.getByTestId("moral-breakdown");
    for (const label of [
      "Moral score",
      "Virtue alignment",
      "Harm potential",
      "Intent alignment",
      "Gematria fusion",
      "Fusion sealed",
      "Moral-numerological tension",
      "7D verdict",
      "Score spec",
      "Embedder",
    ]) {
      expect(box).toHaveTextContent(label);
    }
    expect(box).toHaveTextContent("sun-gematria-tdf-v1");
    expect(box).toHaveTextContent("minilm");
    expect(box).toHaveTextContent("72203441087");
  });
});

describe("proof badges and links", () => {
  it("links Lean 4, Riemann bridge, Docs, and Repo to verified URLs in a new tab", () => {
    render(<ProofBadges />);
    const expected: [string, string, string][] = [
      ["badge-lean", "Lean 4 Verified", "https://dynamo-docs.vercel.app/docs/formal-proofs"],
      [
        "badge-riemann",
        "Riemann Overlay Bridged Proof",
        "https://dynamo-docs.vercel.app/docs/riemann-bridge",
      ],
      ["link-docs", "Docs", "https://dynamo-docs.vercel.app/"],
      ["link-repo", "Repo", "https://github.com/0xRayAI/light-capsule"],
    ];
    for (const [id, text, href] of expected) {
      const a = screen.getByTestId(id);
      expect(a).toHaveTextContent(text);
      expect(a).toHaveAttribute("href", href);
      expect(a).toHaveAttribute("target", "_blank");
      expect(a).toHaveAttribute("rel", "noopener noreferrer");
    }
    expect(LINKS.moralOverlay).toContain("Trinitarium-Moral-Overlay.md");
  });
});
