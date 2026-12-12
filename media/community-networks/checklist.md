# Community networks setup (#5184)

Not the same as Reddit / LinkedIn / Meta / Telegram: those like, repost, and reply in the engagement loop.
These six stay **trends-only for engagement** (#1988). Posting is article drafts or human submit.

Daily ops: see [DAILY.md](./DAILY.md) (four-agent Scout → Composer → Studio → Publisher).

| Network | Mode | Code | Status |
|---|---|---|---|
| DEV | API articles | `scripts/devto-queue.js` + `devto.yml` | `DEVTO_API_KEY` set (EN). `_ES` still optional |
| Qiita | API private drafts | `scripts/qiita-queue.js` + `qiita.yml` | **`QIITA_TOKEN_ES` set** (@qaurlreview). EN token still open |
| Zenn | GitHub-sync drafts | `community-drafts.js` → `assets/social/zenn-drafts/` | Account + content repo |
| Hacker News | Human submit | `community-drafts.json` (`hn`) | Personal aged account |
| Lobsters | Human submit | `community-drafts.json` (`lobsters`) | Invite |
| Stack Exchange | Human answers | `community-drafts.json` (`stackexchange`) | Personal SE + disclosure |

## Secrets

```bash
# DEV
pbpaste | gh secret set DEVTO_API_KEY -R kaanmuar/kaanmuar.github.io
pbpaste | gh secret set DEVTO_API_KEY_ES -R kaanmuar/kaanmuar.github.io

# Qiita
pbpaste | gh secret set QIITA_TOKEN -R kaanmuar/kaanmuar.github.io
pbpaste | gh secret set QIITA_TOKEN_ES -R kaanmuar/kaanmuar.github.io
```

## Daily commands

```bash
node scripts/community-daily.js --dry-run
node scripts/community-compose.js --json
node scripts/devto-queue.js --dry-run
node scripts/qiita-queue.js --dry-run
node scripts/community-drafts.js --dry-run
```

Machine-readable steps: `scripts/brand-kit/faces.js` → `COMMUNITY_NETWORKS`.
Media slots: `media/community-networks/{en,es}/{branding,icons,avatars,banners,graphs,infographs,analytics,clips}/`.
