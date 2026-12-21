# Dynamo Light Capsule

A live view of the Sun. A live stream, as in the original site: sunlight streams from the Sun toward the viewer as particles driven by NOAA GOES X-ray readings, and every Dynamo evaluation erupts from the Sun, coloured by its verdict (gold PASS, muted lavender NEEDS_REVISION, red REJECT) with a labelled waypoint. Evaluations with `vortexAlignment >= 0.75` also fly out as a spinning vortex comet. Until a new evaluation arrives, only the most recent run replays one evaluation every three seconds (a gap over ten minutes separates runs); the full history stays visible. The original screen-wide flash is left out; "Still view" and reduced motion stop all movement.

Rebuilt from https://github.com/0xRayAI/light-capsule (MIT, by @Blaze0x1) as a TanStack Start app.

## Data

- **Dynamo** `GET https://mcp-production-80e2.up.railway.app/history` — checked every 15 s while the tab is visible.
- **NOAA SWPC** — GOES X-ray flux (6 hours) and planetary Kp, checked every 60 s.

Both are public, read-only and called directly from the browser.

## Rules

- A **proof** is an evaluation whose verdict is PASS.
- A **vortex** is a PASS evaluation with `vortexAlignment >= 0.75`. REJECT and NEEDS_REVISION rows do not count, even when alignment is high. Signed witness rows are not vortexes.
- A **green ring** means the stored NOAA snapshot hashes to `snapshotHash`. A row with no hash stays a hollow ring. A later NOAA change of that window is a note on the burst.
- New chain seals are the Base registry `0x1758b2DBf3D050B76FF2B115082bfAdBCA6662d4` and `registry.0xrayai.near`.
- Totals follow the live stream on every pass. Each pass starts at the history before the current replay and counts up with each tick, then the next pass does it again without going past the loaded evaluations. A new live evaluation raises that total when it plays. A duplicate row or a poll that drops old rows does not inflate it. Desktop stats, the phone dock, the phone sheet, and the filter chips share that total. While a past capsule replays on the Sun, the telemetry numbers, the 3D Sun, and the light-departure clock follow that capsule's own snapshot and emission time; the six-hour GOES chart stays live, with its marker on the capsule's observation. Live and waiting ticks show the Sun now. The stream calls a replayed evaluation "Last capsule" and a fresh arrival "Live capsule". Next to Evaluations, "Last capsule <age> ago" is the time since the newest evaluation; the loaded history span sits under the verdict bar as "<span> window". Still view holds the numbers without the count-up animation. `?demo` bursts are never counted as real.

Add `?demo` to the address to simulate evaluations.

## Develop

```sh
bun install
bun run dev
bunx vitest run
```
