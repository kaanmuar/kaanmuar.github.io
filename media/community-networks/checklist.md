# Community networks setup (#5184)

Not the same as Reddit / LinkedIn / Meta / Telegram: those like, repost, and reply in the engagement loop.
These six stay **trends-only for engagement** (#1988). Posting is article drafts or human submit.

| Network | Mode | Code | Waiting on Carlos |
|---|---|---|---|
| DEV | API articles | `scripts/devto-queue.js` + `devto.yml` | `DEVTO_API_KEY` (+ `_ES`) — **missing today, so nothing posts** |
| Qiita | API private drafts | `scripts/qiita-queue.js` + `qiita.yml` | Account + `QIITA_TOKEN` (+ `_ES`); JP review before publish |
| Zenn | GitHub-sync drafts | `community-drafts.js` → `assets/social/zenn-drafts/` | Zenn account + linked content repo; JP review |
| Hacker News | Human submit | `community-drafts.json` (`hn`) | Personal aged account; paste Show HN by hand |
| Lobsters | Human submit | `community-drafts.json` (`lobsters`) | Invite to personal account |
| Stack Exchange | Human answers | `community-drafts.json` (`stackexchange`) | Personal SE account; keep disclosure |

## Secrets

```bash
# DEV (faces already exist)
pbpaste | gh secret set DEVTO_API_KEY -R kaanmuar/kaanmuar.github.io
pbpaste | gh secret set DEVTO_API_KEY_ES -R kaanmuar/kaanmuar.github.io

# Qiita (after account + write_qiita token)
pbpaste | gh secret set QIITA_TOKEN -R kaanmuar/kaanmuar.github.io
# optional ES face:
pbpaste | gh secret set QIITA_TOKEN_ES -R kaanmuar/kaanmuar.github.io
```

## Dry-runs

```bash
node scripts/devto-queue.js --dry-run
node scripts/qiita-queue.js --dry-run
node scripts/community-drafts.js --dry-run
```

Machine-readable steps also live in `scripts/brand-kit/faces.js` → `COMMUNITY_NETWORKS`.
