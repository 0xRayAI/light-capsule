import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");
const capsule = readFileSync(path.resolve(__dirname, "../components/capsule/Capsule.tsx"), "utf8");

/** Declarations of `selector` inside the block that starts at `scope` (whole file when omitted). */
function rule(selector: string, scope?: string, after?: string): Record<string, string> {
  const from = scope ? css.indexOf(scope) : 0;
  expect(from).toBeGreaterThanOrEqual(0);
  const start = scope
    ? css.indexOf(selector + " {", from)
    : css.indexOf(selector + " {", after ? css.indexOf(after) : 0);
  expect(start).toBeGreaterThanOrEqual(0);
  const body = css.slice(start + selector.length + 2, css.indexOf("}", start));
  return Object.fromEntries(
    body
      .split(";")
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const i = d.indexOf(":");
        return [d.slice(0, i).trim(), d.slice(i + 1).trim()];
      }),
  );
}

describe("proof badges stay centred", () => {
  it("shows the badges from lg (1024px), including the 1024-1099px band", () => {
    expect(capsule).toContain('className="proof-badges absolute z-10 hidden lg:flex"');
  });

  it("centres the badges between the side panels at 1100px and wider", () => {
    const base = rule(
      ".proof-badges",
      undefined,
      "/* Proof badges and links sit under the observatory intro",
    );
    expect(base["justify-content"]).toBe("center");
    expect(rule(".observatory-intro")["left"]).toBe(base["left"]);
    expect(rule(".observatory-intro")["right"]).toBe(base["right"]);
  });

  it("declares the base rule before the breakpoint overrides, so they win the cascade", () => {
    const offsets = [...css.matchAll(/\.proof-badges \{/g)].map((m) => m.index);
    expect(offsets).toHaveLength(3);
    const [base, band, short] = offsets as [number, number, number];
    const bandMedia = css.indexOf("@media (max-width: 1099px)");
    // Base rule sits before the 1099px band override.
    expect(base).toBeLessThan(bandMedia);
    expect(bandMedia).toBeLessThan(band);
    // The short-viewport override only changes top, and follows the base rule.
    expect(short).toBeGreaterThan(base);
    expect(css.slice(short, css.indexOf("}", short))).not.toMatch(/left|right/);
    // No later rule re-declares left or right for the badges.
    for (const at of offsets.slice(1)) {
      if (at === short) continue;
      expect(at).toBe(band);
    }
  });

  it("matches the centred intro in the 1024-1099px band where the side panels are hidden", () => {
    const band = "@media (max-width: 1099px)";
    const badges = rule(".proof-badges", band);
    const intro = rule(".observatory-intro", band);
    expect(badges["left"]).toBe("24px");
    expect(badges["right"]).toBe("24px");
    expect(badges["left"]).toBe(intro["left"]);
    expect(badges["right"]).toBe(intro["right"]);
  });
});
