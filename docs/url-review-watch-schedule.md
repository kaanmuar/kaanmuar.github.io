# Scheduled watches (#1135, related #534)

Skeleton MVP: a signed-in owner asks for a daily or weekly re-review of one site and gets one mail only when the new run is worse than the last. Code: `functions/url-review-watch-schedule.js`; tick and account API in `functions/index.js` (`watchReviews`, `/account/watch`, `/account/watch/set`); mail `watchAlertMail` in `functions/url-review-customer-mail.js`.

## Data: `url_review_watches/<sha256(email:host)[0:32]>`

| field | meaning |
| --- | --- |
| `uid` | sign-in provider uid; `''` for email-link sessions |
| `email` | owner (the key the account export and delete use) |
| `host` | bare public host name |
| `cadence` | `daily` or `weekly` |
| `enabled` | owner switch; the tick also turns it off after 5 failed runs in a row (`disabledReason: failing`) |
| `alertEmail` | where the alert goes; the MVP forces it to the signed-in address |
| `lastRunAt`, `lastReportId` | the baseline the next run is compared with |
| `nextRunAt`, `retryAfter`, `leaseUntil`, `failCount` | scheduling, 6 h back-off after a failure, 20 min lease against overlapping ticks |
| `lastAlertAt`, `lastAlertReportId`, `heldAlertWhy` | last alert sent, or why one was held back |

Each run is stored as an ordinary `url_reviews` row (`source: 'watch'`, `watchOf: <previous report id>`, `watchSubId`), so it shows in the owner's account list and goes through the same export and delete.

## Tick

`watchReviews` runs every 30 minutes, 08:00-19:30 Bogota, Monday to Saturday (mail to people waits for daytime). It reads the enabled rows, picks the due ones (never-run first, then the longest wait; 1 h slack), takes at most 2 a tick under `WATCH_PER_DAY` (24).

- Dry run unless `WATCH_LIVE=1` and `SWEEP_LIVE=1`: it only lists what is due, with no crawl.
- Live: one passive review per watch with the same intake the past-report re-run uses (`reviewSiteOnce`), saved, then `compareRuns` against `lastReportId`.
- The first run is the baseline and mails nothing.
- Alert gate (`deltaGate`): overall score down 3 or more, any area down 10 or more, or any newly failing or risky finding. Nothing else mails.
- The mail reuses the watch-mail gate (`CONTINUOUS_WATCH_MAIL_SEND=on`, optional allowlist), the idempotent send log (one mail per watch and report) and the stop link; an address that stopped follow-up notes is not mailed.

## Account API (POST, session in the body like the other `/account/*` routes)

- `/account/watch`: `{ watches, plan, cadences }`.
- `/account/watch/set` with `{ host, cadence?, enabled?, lang? }`: creates, changes or switches off one watch. Switching on past the cap answers 402.

## Pricing: TBD

No Stripe, PayPal or pass check. `entitlement()` is the stub: free `mvp-free` plan, up to 3 enabled watches per owner (`WATCH_MAX_PER_OWNER`). Pass, credit and retention rules plug in there. Watch reports are saved `paid`/`free` so the owner can open them in full; that flag is the other place pricing will need to change.

## Account UI

Signed-in panel on `qa-review-account.html` (`js/qa-review-watch-account.js`): list watches, add a host with daily/weekly cadence, turn a watch on or off, change cadence. Uses the same `/account/watch` and `/account/watch/set` routes. Entitlement copy still reflects the free `mvp-free` stub.

## Not in the MVP

Downtime, TLS or domain expiry and robots/noindex alerts; a light (non-full) run; per-watch alert thresholds; a Firestore index for the due query (the tick reads up to 500 enabled rows and filters in memory); paid entitlement beyond the free cap of three.
