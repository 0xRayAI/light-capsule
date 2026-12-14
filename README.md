# Dynamo Light Capsule

A single-page, real-time visualization of Dynamo's solar proofs. Particles of sunlight stream from the Sun toward the viewer; each Dynamo evaluation explodes out of the Sun as a packet of light (gold for PASS, amber for NEEDS_REVISION, red for REJECT), and vortex-aligned evaluations get a spiral burst. Between live evaluations the page replays the last ten real ones, marked "↻ replay" and not counted.

**Live:** https://light-capsule-production.up.railway.app (add `?demo` to simulate events)

No frameworks, no build step: one `index.html`, a tiny Node static server, and public read-only feeds called directly from the browser.

## Data sources

- **Dynamo MCP** `https://mcp-production-80e2.up.railway.app`: `GET /history` (newest evaluations, ~100 entries), polled every few seconds. Each entry carries the verdict (`fullBox7DVerdict`, falling back to `hybridVerdict` / `recommendation`), `vortexAlignment` (0..1) and `solarProvenance` (observation/emission time, 499 s light time, X-ray, kp, spectral index).
- **NOAA SWPC**: GOES primary X-rays (0.1–0.8 nm and 0.05–0.4 nm) and the planetary K-index, polled every 60 s for live Sun readings.

All reads are public, GET-only and CORS-open. No proxy, no secrets, no writes. Details in [FEED.md](FEED.md).

## Proof and vortex rules

- The history has no `sealed` flag or id. A **proof** is a new evaluation (deduped by `evaluatedAtMs|timestamp` + proposal prefix) whose verdict is **PASS**.
- A **vortex** is a new evaluation with `vortexAlignment >= 0.75`.
- Counts start from the current history window and grow live.

## Run

```sh
node server.js        # serves on PORT (default 3000)
```

## License

MIT. Built by @Blaze0x1.
