# Dynamo Light Capsule

A live view of the Sun. A live stream, as in the original site: sunlight streams from the Sun toward the viewer as particles driven by NOAA GOES X-ray readings, and every Dynamo evaluation erupts from the Sun, coloured by its verdict (gold PASS, amber NEEDS_REVISION, red REJECT) with a labelled waypoint. Evaluations with `vortexAlignment >= 0.75` also fly out as a spinning vortex comet. Until a new evaluation arrives, only the most recent run replays one evaluation every three seconds (a gap over ten minutes separates runs); the full history stays visible. The original screen-wide flash is left out; "Still view" and reduced motion stop all movement.

Rebuilt from https://github.com/0xRayAI/light-capsule (MIT, by @Blaze0x1) as a TanStack Start app.

## Data

- **Dynamo** `GET https://mcp-production-80e2.up.railway.app/history` — checked every 15 s while the tab is visible.
- **NOAA SWPC** — GOES X-ray flux (6 hours) and planetary Kp, checked every 60 s.

Both are public, read-only and called directly from the browser.

## Rules

- A **proof** is an evaluation whose verdict is PASS.
- A **vortex** is an evaluation with `vortexAlignment >= 0.75`.
- A **green ring** means the stored NOAA snapshot hashes to `snapshotHash`. A row with no hash stays a hollow ring. A later NOAA change of that window is a note on the burst.
- New chain seals are the Base registry `0x1758b2DBf3D050B76FF2B115082bfAdBCA6662d4` and `registry.0xrayai.near`.
- Totals open on the history loaded before the current replay and add each replay or live evaluation once, as it plays. A repeated pass, a duplicate row, or a poll that drops old rows does not change a row already counted. Desktop stats, the phone dock, the phone sheet, and the filter chips share that total; Still view and reduced motion show it without the count-up animation. `?demo` bursts are never counted as real.

Add `?demo` to the address to simulate evaluations.

## Develop

```sh
bun install
bun run dev
bunx vitest run
```
