# Blow-push funnel audit (#4879)

Campaign: `blow-push-free-first-2026-12`  
Offer: soft preview may start with no account; **full unlock** = sign in / create account when the report is ready → one free view/download/export/share per email.

## Path

1. Social / email → `qa-review.html?utm_campaign=blow-push-free-first-2026-12`
2. Soft preview (optional) → frost; **not** the free unlock
3. Full run completes → `campaignFree` offer
4. Sign-in / create account → `POST /review/open` claim → `blow_push_free_claim` event
5. Download / export / share

## Friction cuts shipped

- Soft path no longer implies “sign in unlocks this soft preview.” Secondary copy is `offerFreeSoftHint` (#4879).
- Free path stays primary when `campaignFree` is set (unchanged).
- Soft unlock $29 remains for soft-only buyers (Playwright soft-gate).

## Watch (week 1)

| Step | Source | Red flag |
| --- | --- | --- |
| Visits | Marketing / UTM campaign | clicks with near-zero starts |
| Soft starts | review sources | soft ≫ full ready |
| Ready → sign-in | auth + offer views | ready high, claim 0 |
| Claims | `url_review_campaign_claims` + `blow_push_free_claim` | claims ≪ ready+signed-in |
| Social replies | Engagement scout + reply bank in this folder | “is it free?” unanswered |

## Honest copy checklist

- [x] No forever-free
- [x] Soft ≠ full unlock
- [x] Sign-in when ready
- [x] Once per email

## Ops

- Scorecard: `node scripts/blow-push-scorecard.js` → `scripts/blow-push/week1-scorecard.csv`
- Reply bank: `node scripts/blow-push-reply-bank.js` → [reply-bank.json](./reply-bank.json)
- Day-3 dry run: `node scripts/blow-push-recontact.js --wave day3` (send only with `--send --confirm …` after ~72h)
- Hooks A/B: `scripts/social-hooks.js` kinds `freeLinkedIn` / `freeX` / `freeReels`
