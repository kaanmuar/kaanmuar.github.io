# Community networks setup (#5184)

Not the same as Reddit / LinkedIn / Meta / Telegram: those like, repost, and reply in the engagement loop.
These six stay **trends-only for engagement** (#1988). Posting is article drafts or human submit.

**Marketing use:** live day clock in [DAILY.md](./DAILY.md) — API faces (DEV/Qiita) + Zenn sync + human queue (HN/Lobsters/SE) are the technical-SEO / developer-community arm of outreach. Jarvis Engagement surfaces the JSON packs; Jarvis Marketing stays Instantly/email.

Daily ops: see [DAILY.md](./DAILY.md) (four-agent Scout → Composer → Studio → Publisher).

| Network | Mode | Code | Status |
|---|---|---|---|
| DEV | API articles | `scripts/devto-queue.js` + `devto.yml` | **`DEVTO_API_KEY` + `DEVTO_API_KEY_ES` set** (@qalaburlreview / @qaurlreview) |
| Qiita | API private drafts | `scripts/qiita-queue.js` + `qiita.yml` | **`QIITA_TOKEN` + `QIITA_TOKEN_ES` set** ([@qalaburlreview](https://qiita.com/qalaburlreview) / [@qaurlreview](https://qiita.com/qaurlreview)). EN via `qalaburlreview@carlosandmunoz.com` (verified). |
| Zenn | GitHub-sync drafts | `zenn-sync.js` → [kaanmuar/qaurlreview-zenn](https://github.com/kaanmuar/qaurlreview-zenn) | **Done** [@qalaburlreview](https://zenn.dev/qalaburlreview) via Google `hello@`. Zenn Connect → `kaanmuar/qaurlreview-zenn` @ `main` ([repo settings](https://zenn.dev/dashboard/deploys?tab=repo_settings)). JP review before `published: true`. |
| Hacker News | Human submit | `community-drafts.json` (`hn`) | **Created 2026-12-12:** personal [`kaanmuar`](https://news.ycombinator.com/user?id=kaanmuar) (karma 1). Pass: `community-ops/hn-kaanmuar.pass`. Age before submit; never automate votes/comments. Pending `hn` drafts in pack. |
| Lobsters | Human submit | `community-drafts.json` (`lobsters`) | **In progress 2026-12-12:** Libera nick `kaanmuar` registered + email verified (NickServ cloak on); hanging in `#lobsters` (no invite ask yet). Pass: `community-ops/libera-kaanmuar.pass`. Share homepage when asked ([about#invitations](https://lobste.rs/about#invitations)). Personal only. Pending `lobsters` drafts in pack. |
| Stack Exchange | Human answers | `community-drafts.json` (`stackexchange`) | **Blocked 2026-12-12:** Meta SE → GitHub OAuth needs personal GH password/2FA (disk only has PAT). Google chooser only has brand `hello@` — skipped (personal required). Carlos: [SO login](https://stackoverflow.com/users/login) with personal GitHub/Google once, then answer with disclosure. Never auto-post/vote/comment. |

## Secrets (done vs open)

```bash
# DONE
# DEVTO_API_KEY, DEVTO_API_KEY_ES, QIITA_TOKEN, QIITA_TOKEN_ES, GEMINI_API_KEY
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

# Zenn 2026-12-12: Google `hello@` + @qalaburlreview + Zenn Connect → kaanmuar/qaurlreview-zenn@main. Email-login rejects *@carlosandmunoz.com. ImprovMX aliases: zenn, qiita, hn, lobsters, stackexchange, devto (+ hello).
# Qiita EN 2026-12-12: @qalaburlreview verified + QIITA_TOKEN set (write_qiita).
