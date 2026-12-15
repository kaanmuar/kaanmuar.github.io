# Community networks — daily structure (#5184)

Four agents, one Bogotá day. **Trends-only engagement** (#1988): no likes, votes, or auto-replies on these networks.

**Live outreach (2026-12-12):** faces + secrets are on. This day pack is the marketing/outreach spine for DEV, Qiita, Zenn, HN, Lobsters, and SE — scheduled CI posts API drafts; STAGE/Jarvis Engagement reads `community-daily.json` + `community-drafts.json` for human submits. Not Instantly/cold email (that stays Jarvis Marketing).

## Day clock (UTC)

| When | Who | What |
|---|---|---|
| `17 14 * * *` | **community-daily.yml** | Scout → Composer → Studio → Publisher → `assets/social/community-daily.json` |
| `27 15 * * *` | **devto.yml** | API articles (`DEVTO_API_KEY` / `_ES`) |
| `41 15 * * *` | **qiita.yml** | Private drafts (`QIITA_TOKEN` / `_ES`) |
| `12 16 * * *` | **community-drafts.yml** | HN / Lobsters / SE / Zenn human queue |

Hub-first: every piece already lives on the social hub (`scripts/hub-gate.js`) before any network sees it (#1037).

## The four agents

1. **Scout** — secrets on/off, eligible hub window, pending human drafts, face handles.
2. **Composer** — `scripts/community-compose.js` packs (titles, tags, bodies, JP review notes). Optional `--ai` + `GEMINI_API_KEY`.
3. **Studio** — cards from `media/social-posts/<batch>/feed/`, brand slots under `media/community-networks/{en,es}/`, clip policy (reuse Tips/Live Releases; `social-clips.mdc`).
4. **Publisher** — readiness for qiita/devto/community-drafts only. Never auto-publishes Qiita or submits HN/Lobsters/SE.

Local:

```bash
node scripts/community-daily.js --dry-run
node scripts/community-compose.js --json
QIITA_TOKEN_ES=… node scripts/qiita-queue.js --dry-run
node scripts/community-drafts.js --dry-run
```

## Media kit layout

```
media/community-networks/
  checklist.md          # account + secrets
  DAILY.md              # this file
  {en,es}/
    branding/           # contact sheets, kit stills
    icons/              # profile marks
    avatars/            # network avatars (devto, qiita, …)
    banners/            # headers when the network allows
    graphs/             # score charts for articles
    infographs/         # one-pagers
    analytics/          # weekly exports for Jarvis
    clips/              # pointers only — real MP4s on Releases
```

Pages stays light (#4639): bulk video never lands here for deploy.

## Arsenal + AIs (use, don’t reinvent)

| Need | Use |
|---|---|
| Voiced clips | Tips / skits / live studio + `studio-render.yml` (`social-clips.mdc`) |
| Title polish | Gemini Flash via `community-compose --ai` / `GEMINI_API_KEY` |
| Second opinion | Claude CLI wrapper (`scripts/claude.sh`, arsenal) — off CI |
| Scout learning | Existing scouts (`scout-learn`); community day pack is the ops digest |
| HF images | Hugging Face MCP for experiments only — not CI product path |
| Brand faces | `scripts/brand-kit/` + `media/faces-2026-11/` |

## Human gates

- **Qiita**: private draft → JP review → publish in UI. EN+ES tokens live (`@qalaburlreview` / `@qaurlreview`).
- **Zenn**: `assets/social/zenn-drafts/*.md` → `node scripts/zenn-sync.js` → [kaanmuar/qaurlreview-zenn](https://github.com/kaanmuar/qaurlreview-zenn) (Connect linked) → `published: true` after JP review.
- **HN / Lobsters / SE**: paste from `community-drafts.json`; personal accounts only. HN `kaanmuar` aging; Lobsters invite pending via `#lobsters`; SE needs one personal OAuth.

Mark submitted by editing draft `status` in that JSON (or a follow-up Jarvis action).
