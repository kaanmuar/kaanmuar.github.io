# Design: three additional Live Arena skins (#4839)

Parent gap: #4788 / PR #4789 (IndexNow, grounded AI, Chrome cert → FACTS).
Related open: #3746 (Lab/Jarvis skins), #3861 (Threat phase).

**Status:** proposals for Carlos to approve or reject. No product code yet.

## Advice sources

1. **Gemini** ([chat](https://gemini.google.com/app/8b55124d3610dc26)) — improvements to Lab/Console; proposed Signal Bench, Packet Metro, Print Proof; rollout order; hard no’s (fake timers, 3D, baked raster labels, hacker-green, default audio).
2. **Sonnet second opinion** (subagent) — keep Metro; tweak Signal Bench into event-only strip chart or Console view; drop Print Proof as a full skin (reuse as final seal at `sign`/`save`); propose **Departure Board** instead; flag skin-registry hard-coding and #3746/#3861 conflicts.
3. **Industry refs** (not adopted): Bezel honest step loaders (BlockRun / Encounter / FlapGate), SiteNexis hex Mission Control, Scanverra 3D city (rejected: no WebGL).

## Shared improvements (before or with any new skin)

- Promote grounded AI citation to a dedicated `geo` stage (today it rides `cases`).
- IndexNow / GSC as micro-badges on `save` / crawl parents, not new chrome.
- Elapsed-since-last-log-line text only (never a creeping bar).
- Lab: DOM/SVG HUD over canvas; cluster ~21 stages into ~6 benches; mobile auto-pan to active station.
- Console: 4 swimlanes + mobile card stack; plain-English anomaly copy.
- Skin registry: replace hard-coded `lab|console` 50/50 with a named registry + remembered preference (do not silently absorb #3746 Jarvis).

## The three skins to review

| # | Name | Verdict | Metaphor | Build cost | Notes |
|---|------|---------|----------|------------|-------|
| 1 | **Packet Metro** | **Ship first** | Transit line; train only advances on real FACTS | Low | Zones map to Threat phase (#3861). Best mobile vertical strip. |
| 2 | **Departure Board** | **Ship second** | Airport split-flap rows; flip only on log lines | Low | Replaces Gemini’s Print Proof as a skin. Light cool panel, not cream/terracotta. |
| 3 | **Signal Bench** | **Pilot / maybe Console view** | Logic-analyzer strip chart; one sample per event | Med | No continuous sine/sweep. Differentiate from Console or fold into it. |

**Reserve (not a skin):** Print Proof seal animation at `sign`/`save` shared by all skins.

## Hard no’s

1. No motion that implies progress without a log line.
2. No % / ETA invented from wall-clock.
3. No baked AI art with hardcoded stage labels.
4. No 3D / WebGL arena.
5. No shipping a registry that ignores #3746 or hard-codes Threat order ahead of #3861.

## Approval checklist (before implement)

- [ ] Skin choice UX: toggle vs remembered vs weighted random (cap ≤3 defaults).
- [ ] Metro desktop + mobile mocks (below).
- [ ] Board desktop + mobile mocks (below).
- [ ] Signal Bench desktop mock (below) — keep as skin or Console view?
- [ ] Mid-run / cert-fail / complete state frames for the chosen #1.
- [ ] `geo` + IndexNow placement on Metro/Board.
- [ ] Reduced-motion frame (static states only).
- [ ] Decide #3746 Jarvis: ship, drop, or count as one of the three.

## Artifacts

- `packet-metro-desktop.jpg` / `packet-metro-mobile.jpg`
- `departure-board-desktop.jpg` / `departure-board-mobile.jpg`
- `signal-bench-desktop.jpg`
- `index.html` — side-by-side review page
