# Community networks setup (#5184)

Not the same as Reddit / LinkedIn / Meta / Telegram: those like, repost, and reply in the engagement loop.
These six stay **trends-only for engagement** (#1988). Posting is article drafts or human submit.

Daily ops: see [DAILY.md](./DAILY.md) (four-agent Scout → Composer → Studio → Publisher).

| Network | Mode | Code | Status |
|---|---|---|---|
| DEV | API articles | `scripts/devto-queue.js` + `devto.yml` | **`DEVTO_API_KEY` + `DEVTO_API_KEY_ES` set** (@qalaburlreview / @qaurlreview) |
| Qiita | API private drafts | `scripts/qiita-queue.js` + `qiita.yml` | **`QIITA_TOKEN_ES` set** (@qaurlreview). EN `@qalaburlreview` still needs signup + `QIITA_TOKEN` (CAPTCHA) |
| Zenn | GitHub-sync drafts | `zenn-sync.js` → [kaanmuar/qaurlreview-zenn](https://github.com/kaanmuar/qaurlreview-zenn) | Repo seeded; link in Zenn UI + JP review before `published: true` |
| Hacker News | Human submit | `community-drafts.json` (`hn`) | Personal aged account (brand bots hellbanned) |
| Lobsters | Human submit | `community-drafts.json` (`lobsters`) | Invite to personal account |
| Stack Exchange | Human answers | `community-drafts.json` (`stackexchange`) | Personal SE + disclosure |

## Secrets (done vs open)

```bash
# DONE
# DEVTO_API_KEY, DEVTO_API_KEY_ES, QIITA_TOKEN_ES, GEMINI_API_KEY

# OPEN — Qiita EN after @qalaburlreview exists:
pbpaste | gh secret set QIITA_TOKEN -R kaanmuar/kaanmuar.github.io
```

Passwords for new faces (local only): `~/Library/Application Support/QALab/community-ops/`

## Daily commands

```bash
node scripts/community-daily.js --dry-run
node scripts/community-compose.js --json
node scripts/devto-queue.js --dry-run
node scripts/qiita-queue.js --dry-run
node scripts/community-drafts.js --dry-run
ZENN_CONTENT_REPO=~/Documents/GitHub/qaurlreview-zenn node scripts/zenn-sync.js --dry-run
```

Machine-readable steps: `scripts/brand-kit/faces.js` → `COMMUNITY_NETWORKS`.
Media slots: `media/community-networks/{en,es}/{branding,icons,avatars,banners,graphs,infographs,analytics,clips}/`.
