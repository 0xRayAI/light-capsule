import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");
const capsule = readFileSync(path.resolve(__dirname, "../components/capsule/Capsule.tsx"), "utf8");

function block(selector: string, after: string): string {
  const from = css.indexOf(after);
  expect(from, after).toBeGreaterThanOrEqual(0);
  const start = css.indexOf(selector + " {", from);
  expect(start, selector + " after " + after).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start));
}

describe("proof badges follow the intro at every viewport", () => {
  it("renders the badges inside the click-through intro, under the h2, and only once", () => {
    const start = capsule.indexOf(
      '<div className="observatory-intro pointer-events-none absolute z-10">',
    );
    const body = capsule.slice(start, capsule.indexOf("</div>", start));
    expect(body).toContain("<ProofBadges");
    expect(body.indexOf("<ProofBadges")).toBeGreaterThan(body.indexOf("</h2>"));
    expect(capsule.match(/<ProofBadges/g)).toHaveLength(1);
    expect(capsule).toContain('className="observatory-intro pointer-events-none absolute z-10"');
  });

  it("keeps the badges visible on every viewport, including below 1024px", () => {
    expect(capsule).toContain('className="proof-badges mt-3 justify-center" />');
    expect(capsule).not.toMatch(/<ProofBadges[^>]*hidden/);
    expect(capsule).not.toMatch(/<ProofBadges[^>]*lg:/);
    expect(capsule).not.toMatch(/<ProofBadges[^>]*absolute/);
  });

  it("keeps the intro click-through while the badge links stay clickable", () => {
    const parent = capsule.slice(
      capsule.indexOf("observatory-intro"),
      capsule.indexOf(">", capsule.indexOf("observatory-intro")),
    );
    expect(parent).toContain("pointer-events-none");
    const badges = readFileSync(
      path.resolve(__dirname, "../components/capsule/ProofBadges.tsx"),
      "utf8",
    );
    expect(badges).toContain("pointer-events-auto");
  });

  it("places the badges in flow under the heading, not at a fixed top or left", () => {
    const badges = block(".proof-badges", "clear of the Sun, SOL / 01");
    expect(badges).not.toMatch(/(?:^|[;{\\s])(top|left|right)\\s*:/);
    expect(badges).toContain("justify-content: center");
    expect(badges).toContain("margin-top: clamp(");
    expect(
      css.indexOf(".proof-badges {", css.indexOf("clear of the Sun, SOL / 01")),
    ).toBeGreaterThan(css.indexOf(".observatory-intro {"));
  });

  it("keeps the guide anchor and the 1024-1099px centring unchanged", () => {
    const guide = block(".orbital-guide", ".orbital-guide { position");
    expect(guide).toContain("left: 48%");
    expect(guide).toContain("top: 49%");
    const band = "@media (max-width: 1099px)";
    expect(block(".orbital-guide", band)).toContain("left: 50%");
    expect(block(".observatory-intro", band)).toContain("left: 24px");
    expect(block(".observatory-intro", band)).toContain("right: 24px");
  });

  it("keeps the intro below the header and the guide position unmoved on short screens", () => {
    const short = "@media (max-height: 700px)";
    expect(block(".observatory-intro", short)).toContain("top: 94px");
    expect(block(".observatory-intro", ".observatory-grid")).toContain("top: 98px");
    expect(block(".observatory-intro", "@media (max-width: 639px)")).toContain("top: 88px");
    expect([...css.matchAll(/\.proof-badges \{/g)]).toHaveLength(2);
    expect(css).not.toMatch(/\.proof-badges \{[^}]*(?<![-a-z])(?:top|left|right)\s*:/);
  });
});
