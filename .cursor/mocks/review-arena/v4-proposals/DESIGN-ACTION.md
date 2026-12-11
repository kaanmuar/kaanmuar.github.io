# Design pivot: 2D action Live Arenas (#4839)

Carlos, Dec 8: new Arenas need **more info per process, action points, movements, motions**, with **very high 2D action videogame** quality — not quiet dashboards.

Earlier quiet proposals (Packet Metro / Departure Board / Signal Bench) stay archived as optional low-motion alternatives. **This doc is the active direction.**

## Consults (arsenal)

| Source | Role | Verdict for action direction |
|---|---|---|
| **Claude (Opus)** | Architecture + 3 skins | Shared **director + cut-out rig + FX** engine; ship **Title Bout** first, then **Wave Breaker**, **Gauntlet** last. Honesty rule: loops = “working”; only FACTS advance health/camera/loot. |
| **Gemini** | Action beats + Lab upgrade | Three action skins (Breach Runner / Packet Brawler / Orbital Interceptor). **Upgrade Lab Tries** with anticipation→strike→follow-through, hitstop, reactive apparatus — don’t abandon Lab. |
| **Hugging Face** | Offline art pipeline only | Sprite-sheet LoRAs for **offline** asset gen (hand-clean before commit). **Do not** ship NC models into customer runtime. |
| Prior Sonnet / Gemini | Quiet skins | Demoted to Comic/Still accessibility modes and optional low-motion skins. |

### Hugging Face — usable vs blocked for customer product

Commercial policy (`tool-arsenal.mdc`): customer code needs permissive licenses.

| Model | License | Use |
|---|---|---|
| [Onodofthenorth/SD_PixelArt_SpriteSheet_Generator](https://huggingface.co/Onodofthenorth/SD_PixelArt_SpriteSheet_Generator) | Apache-2.0 | Offline sheet drafts (pin commit; hand-clean). |
| [svntax-dev/pixel_spritesheet_4walk_*](https://huggingface.co/svntax-dev/pixel_spritesheet_4walk_combat_32x48_v1) | Apache-2.0 | Offline walk/combat sheet drafts. |
| [fal/flux-2-klein-4b-spritesheet-lora](https://huggingface.co/fal/flux-2-klein-4b-spritesheet-lora) | Apache-2.0 | Offline FLUX spritesheet LoRA (check base FLUX terms separately). |
| [thejagstudio/tessera-anim-small](https://huggingface.co/thejagstudio/tessera-anim-small) | **CC BY-NC 4.0** | **Blocked** for paid product art. Personal/research only. |
| [ihor-umanets/pixelsprite-animgpt-v3](https://huggingface.co/ihor-umanets/pixelsprite-animgpt-v3) | **Non-commercial** | **Blocked** for product. |
| AnimateDiff family (e.g. ByteDance Lightning) | CreativeML OpenRAIL-M / varies | Offline preview clips only after license read; never bundle weights in Pages. |

**Runtime stack (no HF in browser):** keep Canvas 2D + our atlas/rig JSON. Vendored `anime.js` for HUD only (#3826). Canvas-record pattern for golden MP4 replays of **real** logs (#3826). No Spine/Rive/Pixi until profiled need.

## Honesty contract (unchanged, stricter wording)

- **May loop forever:** idle breathing, parallax, rain, sustained “working” combat while `wip`.
- **Must wait for a FACTS line:** health chunks, camera advance, KO, loot, combo +1, enrage (also from real elapsed > p90), IndexNow/geo beats.
- **No fake % / ETA bars.** Elapsed-since-last-line and p50/p90 ticks are clocks, not progress invention.
- Burst of lines → compressed combo (cap ~600ms lag) + “LIVE +0.Xs” badge.

## Three action arenas (review these)

| # | Name | Genre | Why | Cost / risk |
|---|------|-------|-----|-------------|
| 1 | **Title Bout** | Fighting boss rush (SF-style HUD) | One process on screen = max detail + AAA juice; best marketing clips | Med / Low |
| 2 | **Wave Breaker** | Vertical shmup | Native portrait/mobile; procedural bullets = less art | Med / Med |
| 3 | **Gauntlet** | Side-scroll beat-’em-up | Most “AAA action”; parallel stages as squad lanes | High / High |

Gemini aliases (same slots): Packet Brawler ≈ Title Bout; Orbital Interceptor ≈ Wave Breaker; Breach Runner ≈ Gauntlet/side-scroller.

### Per-process detail / action points (all three)

- Tap/hover actor → focus camera, **fight does not pause**.
- Detail card / bottom sheet: stage, status, real elapsed vs p50/p90, tool verb, last 3 facts, sub-check hit list, FIXES link on fail.
- **Action points (AP):** earned only from verified milestones (e.g. clean HSTS, caught exposure) — ledger in the sheet.
- Diegetic floating callouts over impacts (`TLS LOCKED`, `CRIT: CERT`).
- Up to 2 pinned cards; kill feed; off-screen indicators.

### Reduced motion = “Comic mode”

Hard cuts + lettering stickers (BAM / K.O. / TIME!), no shake/parallax/slow-mo. Full / Comic / Still toggle; default from `prefers-reduced-motion`. Flash ≤3/s.

## Also: upgrade Lab Tries (Claude + Gemini agree)

Keep Lab as a skin. Replace sine wobbles with anticipation→strike→recover; reactive workbench; hitstop + AP callouts; multi-frame sheets for doctor + apparatus. Same FACTS driver.

## Build order (if approved)

0. Shared foundation: `arena-director` + cut-out rig + FX pool + detail cards + Comic mode (~2–3w).  
1. Title Bout proof (~1.5w + boss art).  
2. Wave Breaker mobile (~2w).  
3. Lab Tries motion upgrade (can parallel after foundation).  
4. Gauntlet only after golden replays prove the foundation.  

Separate child tickets when implementing: foundation, Title Bout, Wave Breaker, Lab upgrade, Comic mode, golden-replay recorder. Resolve #3746 Jarvis before skin registry expands.

## Artifacts

- `title-bout-action.jpg`
- `wave-breaker-action.jpg`
- `gauntlet-action.jpg`
- Quiet v1 mocks kept in this folder for comparison.
- Review page: `index-action.html`
