# Blow-push impact pack (#4879)

Follow-up after launch (#4862 / #4864). Improve conversion and reply quality without changing the offer.

## Deliverables

| Item | Path |
| --- | --- |
| Stronger hooks (LI / X / Reels) | `scripts/social-hooks.js` kinds `freeLinkedIn`, `freeX`, `freeReels` (+ A/B lines on `free`) |
| Tip title A/B | `scripts/tips-studio/blow-push-free-first.js` (free-01, free-04, free-08) |
| Reply bank EN+ES | [reply-bank.json](./reply-bank.json) · `node scripts/blow-push-reply-bank.js` |
| Funnel audit | [funnel-audit.md](./funnel-audit.md) |
| Soft-path clarity | `offerFreeSoftHint` — soft ≠ free unlock |
| Week-1 scorecard | [week1-scorecard.csv](./week1-scorecard.csv) · `node scripts/blow-push-scorecard.js` |
| Day-3 retarget | `functions/blow-push-mail.js` `DAY3` · `node scripts/blow-push-recontact.js --wave day3` |

Pack root: `scripts/blow-push/` (media batch stays under `media/social-posts/…` for captions/clips).

## Jarvis / scout

- Engagement comments asking “is it free?” → reply bank.
- Monitor `blow_push_free_claim`, Marketing UTM `blow-push-free-first-2026-12`, social-metrics for this batch.
- Day-3 send only after ~72h from wave1 (dry run first). Do **not** auto-send.

## Rebuild captions (optional)

Queued posts already use prior titles. To refresh unsent studio captions after merge:

```bash
node scripts/tips-studio/build.js --source blow-push-free-first --batch blow-push-free-first-2026-12 --schedule-only --start 2026-12-09 --per-day 3
```

Only re-queue slots that are still open.
