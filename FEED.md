# Feeds

All reads are public, GET-only, and CORS-open (`access-control-allow-origin: *`), so the browser calls them directly. No proxy, no secrets, no writes.

- **Dynamo MCP** `https://mcp-production-80e2.up.railway.app`
  - `GET /history` -> `{success, entries[], count}`, newest first, ~100 items. Entry: `{proposal, timestamp, response}`.
  - `response.solarProvenance`: `observationTime, emissionTime, lightTimeSeconds (499), dataAgeSeconds, snapshotHash, values{xrayLong, xrayShort, kp, spectralIndex, activityLevel}`.
  - `response.solarContext`: `solarReferenceTdf` (13-digit), `xrayLong`, `kpIndex`, `solarActivityLevel`.
  - Verdict: `response.fullBox7DVerdict` (fallback `hybridVerdict`, `recommendation`): PASS / NEEDS_REVISION / REJECT.
  - `response.vortexAlignment` (0..1).
  - `/sse` is the MCP transport (only emits `endpoint`), not an evaluation stream, so the page polls `/history` every 15 s.
  - `GET /health` -> status JSON.
- **NOAA SWPC**: `json/goes/primary/xrays-6-hour.json` (rows with `energy` "0.1-0.8nm" / "0.05-0.4nm", `flux`, `time_tag`) and `products/noaa-planetary-k-index.json` (last row's Kp). Polled every 60 s, used when history lacks a value. Spectral index only comes from Dynamo.

# Proof rule

The history has no `sealed` or id field. A **proof** is a NEW evaluation (deduped by `evaluatedAtMs|timestamp` + proposal prefix, since `snapshotHash` repeats across evaluations and is often absent) whose verdict is **PASS**. The burst fires on that. A **vortex** is a new evaluation with `vortexAlignment >= 0.75`. Counts start from the current history window and grow live. `?demo` simulates a proof every 4 s.
