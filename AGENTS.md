<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.

<!-- LOVABLE:END -->

## Project rules

- Feed parsing and the proof/vortex rules live in `src/lib/capsule/feed.ts` as pure functions with tests in `src/test/capsule-feed.test.ts`. Why: the upstream feeds change shape (NOAA's Kp did) and the rules must stay testable without a browser.
- The canvas animation lives in `src/lib/capsule/engine.ts` as a class with no React; components only call `burst`, `setSolar`, `start`, `stop`. Why: keeps the 60 fps loop out of React renders.
- Panel totals come from `streamPanelTotals()`. A quiet replay pass starts at the history outside the current slice and adds the prefix that pass has played; a later quiet pass starts over. Once a live evaluation has arrived, `stablePanelTotals()` keeps the previous totals when the next total would fall (a pulse still waiting, or a replay pass restarting) and accepts the next totals when the feed shrank or the next total holds. A fixed 100-row window can therefore change verdicts and vortexes without freezing the old buckets. Every numbers panel reads `panelReadout()` of that one total. Why: the panels move with the stream, a replay loop must not inflate the count, and a live poll must not jump the numbers back to the replay prefix.
- `useCountUpTotals()` shares presentation-only animated totals across desktop stats, the phone dock, the phone sheet, and the filter chips; Still view and reduced motion skip animation. Why: those surfaces must show one count.
- Feeds are fetched from the browser through TanStack Query hooks in `src/hooks/use-capsule-feeds.ts`, polling only while the tab is visible. Why: both feeds are public and CORS-open, and the history payload is large.
- Canvas colours in `engine.ts` mirror the `--xray-*`, `--spectral` and verdict tokens in `src/styles.css`; change both together. Why: canvas cannot read Tailwind tokens.
- Observatory layout and decorative orbital guides use scoped classes in `src/styles.css`; instruments share the existing feed components. Why: presentation changes must not alter feed or replay logic.
- The canvas is the original first-person view: sunlight particles streaming from the Sun toward the viewer, a verdict burst with a labelled waypoint for every evaluation, and a separate spinning vortex comet when alignment is 0.75 or more. Never a screen-wide fill or flash. Motion and the automatic replay stop with the Still view control and do not start under prefers-reduced-motion; Still view shows a label beside the Sun instead of a burst. Why: the owner prefers the original streaming view, found slower versions boring, and reported nausea from the original with its flashes.

- The player replays `replaySinceLast()` (the latest evaluations, oldest first) until a newer row arrives. `mostRecentRun()` is the newest close-together cluster, split by a gap over ten minutes. The list keeps the full history. New feed rows interrupt replay with sequential live bursts: `mergeLiveQueue()` appends them to anything still unplayed, and the running pass does not restart when the latest ten change, so a poll does not flash "Live · waiting" or jump back to "Last capsule". `liveHoldAfterPoll()` keeps that live card up until a completed poll (`dataUpdatedAt`, even when structural sharing returns the same `data` array) arrives with nothing new and nothing left to play. While a replayed capsule is on the Sun, `solarOnStream()` shows the bands that capsule stored, the 3D Sun follows the same snapshot, and the light-departure clock shows that capsule's `emittedAt`. Live and waiting ticks return to live NOAA. The GOES 6-hour series stays live; its marker moves to the capsule's observation. Why: replay must cover the latest stretch without hiding feed data, dropping a pulse that has not played, or inventing a reading the event did not store.

- Continuous canvas beams represent available solar readings; never substitute invented values for missing bands. Only evaluation data emits bursts or spinning funnels; no decorative pinwheels. Qualified vortex funnels carry their verdict, with dim red-edged REJECT funnels and bright blue PASS funnels. Why: solar measurements must remain distinct from verdict-bearing evaluations and decorative motion.
