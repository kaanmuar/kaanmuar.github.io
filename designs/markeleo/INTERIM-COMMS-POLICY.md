# Markeleo interim comms policy (#5209)

**Status:** Active until Wave 3 DONE gate signs off social + outbound proof.

## Social handles (waivable for code deploy, not for marketing blast)

- Face HTML has **no** footer social icon strip to dead URLs (Twitter meta only).
- Claim handles per `SOCIAL-CHECKLIST.md` within **72h** of Wave 3 merge; Operator logs URLs in this file when live.
- Do not run paid social or bio traffic until checklist URLs return **200** with canon bio + UTMs.

## Outbound mail

- **Inbound:** CF Email Routing on `markeleo.com` → verified Gmail destination (`EMAIL-ALIASES.md`).
- **Outbound reply:** Prefer Gmail “Send mail as” for `hello@` / `sales@` when Carlos completes OAuth once (`OUTBOUND-SENDAS.md`).
- Until send-as is verified: public site shows **mailto** only; no promise of “reply-from @markeleo.com” in copy.
- **DMARC:** keep `p=none` on primary; no bulk cold from `@markeleo.com`.

## Wave 3 DONE hard blockers (Mentor 2026-12-15)

1. PR [#5325](https://github.com/kaanmuar/kaanmuar.github.io/pull/5325) merged to `main`.
2. ≥2 **non-Gmail** sends → `hello@markeleo.com` with archived headers (inbox, not spam-only).
3. Unanimous 7-agent **Wave 3 DONE** re-vote on production artifact.

## Evidence log

| Date | Item | Result |
|------|------|--------|
| 2026-12-15 | Policy adopted | Mentor DISAGREE on DONE until blockers cleared |
| 2026-12-15 | Lean Pages prod | 34 files via `build-markeleo-pages.sh`; fixed accidental 9k-file deploy |
| 2026-12-15 | Apex 320px CSS | Live on markeleo.com |
| | Inbound probe 1 (non-Gmail) | pending — send to hello@; archive headers in `designs/markeleo/inbound-proof/` |
| | Inbound probe 2 (non-Gmail) | pending |
| | Gmail send-as | pending — Chrome Gmail → Settings → Accounts → Send mail as |