import { describe, expect, it } from "vitest";

import { canonicalJson, revisedNote, sealSnapshot } from "@/lib/capsule/seal";

describe("snapshot seal", () => {
  it("sorts object keys the way the Dynamo hash does", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });

  it("leaves a row with no hash hollow", async () => {
    expect(await sealSnapshot(null, { observationTimes: {}, values: {} })).toBe("open");
  });

  it("matches a hash of the pinned reading", async () => {
    const pin = { observationTimes: { kp: "2026-12-15T18:33:00" }, values: { kp: 2, xrayLong: 1e-6 } };
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalJson(pin)));
    const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    expect(await sealSnapshot(hash, pin)).toBe("match");
    expect(await sealSnapshot(`${hash.slice(0, -1)}0`, pin)).toBe("diff");
  });

  it("treats a later NOAA flux as a note", () => {
    expect(revisedNote(1e-6, 1.2e-6)).toBe("NOAA revised this window");
    expect(revisedNote(1e-6, 1.01e-6)).toBe("");
  });
});
