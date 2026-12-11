# Design pivot: intel/ops + glassy 3D arenas (#4839)

Carlos, Dec 8 (follow-up): **not** fighting/combat. Want **techy / webby / advanced / sharp / intelligent / strategist / CIA–FBI** arenas — **and** a separate set of **3D glassy / opaque / transparent / blurred / angled / crystal** styles.

Combat proposals (`DESIGN-ACTION.md`) are demoted. Quiet Metro/Board remain optional low-motion cousins.

## Consults

| Source | Take |
|---|---|
| **Claude (Opus)** | Set A: Situation Room, Signal Trace, Dossier. Set B: Prism, Liquid Lens, Crystal Lattice. Prototype **Situation Room + Prism** first (no WebGL). Crystal Lattice = offline/report video, not live mobile. |
| **Gemini** ([chat](https://gemini.google.com/app/5fc403d3489b6e91)) | Set A: SIGINT Wall, Glass Briefing Room, Caseboard. Set B: Prism Bench, Monolith Stack, Obsidian Louvre. Prototype Briefing → Louvre → SIGINT. Pure CSS/SVG; degrade `backdrop-filter` on mobile. |
| **HF** | No strong permissive “liquid glass UI” model hit for runtime. Glass look = CSS/`backdrop-filter` + arsenal #3826 (`paper-design/shaders`, `liquidGL`, `pmndrs/postprocessing`) **self-hosted only** if we go true WebGL later. |
| Arsenal #3826 / #1772 | Glass/shader libs are evaluated for design; 3D brand work existed (#1772). Live arena still must honor CSP `script-src 'self'`, mobile battery, reduced-motion. |

## Honesty (all six)

Confirmed steps only (e.g. “4 of 7 confirmed”) + real FACTS text. **No hardcoded % progress.** Fail/risk = telemetry interruption / flagged evidence / smoked facet — not explosions.

## Set A — Intelligence / ops (3)

| # | Name | Pitch | Motion | Cost |
|---|------|-------|--------|------|
| A1 | **Situation Room** (Glass Briefing) | Dossier on a tactical glass table; stamps light as facts arrive | CSS transforms, scanline, drawers | Low |
| A2 | **SIGINT Wall** | Hairline grid + spline traces between stage nodes | SVG stroke draw, counters | Low–Med |
| A3 | **Caseboard** | Evidence cards + dependency threads (redirect/check graph) | Spring card place + SVG lines | Med |

## Set B — Glassy / crystal 3D (3)

| # | Name | Pitch | Tech note | Cost / risk |
|---|------|-------|-----------|-------------|
| B1 | **Prism Bench** | Faceted crystals frost→clear per stage | CSS `clip-path` + rim light; no WebGL | Low–Med |
| B2 | **Monolith Stack** | Angled translucent panes (Network→DOM→Security→Visual→Sign) | CSS 3D + limited blur; flatten on mobile | Med |
| B3 | **Crystal Lattice** | Growing refractive lattice per verified check | True 3D/WebGL or **pre-rendered** clip; heavy on phones | High — prefer report/hero video first |

**Mobile glass rule:** >3–4 live `backdrop-filter` layers → swap to opaque translucent fills. Reduced-motion → instant state + color/border only.

## Prototype recommendation (before full implement)

1. **Situation Room** (A1) — proves FACTS→panels + detail drawer.  
2. **Prism Bench** (B1) — proves glassy language without WebGL.  
3. Then SIGINT or Caseboard; Monolith next; Crystal Lattice only as offline/report unless GPU budget is proven.

## Artifacts

- `intel-situation-room.jpg`, `intel-sigint-wall.jpg`, `intel-caseboard.jpg`
- `glass-prism-bench.jpg`, `glass-monolith-stack.jpg`, `glass-crystal-lattice.jpg`
- Review page: `index-intel-glass.html`
