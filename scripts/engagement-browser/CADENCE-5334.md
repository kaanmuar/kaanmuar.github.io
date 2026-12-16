# Dual daily windows (#5334 / #5136)

Engagement caps, throttle, and per-network limits are owned by **#5136** (`fix/5136-engagement-revive`):
`functions/engagement.js`, `functions/engagement-act.js`, `functions/engagement-throttle.js`.

#5334 does **not** raise caps. If surface area is still low after #5136 lands, split **when** work runs:

| Window | Runner | Suggested launchd (Bogotá) |
|--------|--------|----------------------------|
| **API scout** | `functions/engagement-act.js` / scheduled scout | Morning block (~08:00–11:00) |
| **Mac browser** | `scripts/engagement-browser/agent.js` (X, LI, FB, IG, Threads, TT, TG stories) | Afternoon/evening (~14:00–20:00) |

Keep inter-action gaps from `agent.js` and Jarvis approve on replies unchanged. Tune hours in launchd only after #5136 merge and metrics review.

Gate reference: `scripts/engagement-browser/GATE-5326.md`.