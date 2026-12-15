# Markeleo learnings — Waves 0–2 (#5209)

Fold into `BRIEF.md` and gate plans before the next wave. Source votes: `GATE-LOG.md`, `SEVEN-AGENT-GATE.md`.

## Wave 0 — face + brand lock

- **Canon is non-negotiable:** checkbox mark from `designs/markeleo/canon/logo-original.png`; hero from `canon/hero-original.png` — no redraw/recolor “improvements.”
- **Copy:** H1 *Keep the keys. Run the market.* — commercial operator positioning, not AI-first.
- **Locales early:** EN / ES / PT landings + shared legal; localized how/pricing came in Wave 1.
- **Public mail on the face:** always `@markeleo.com` on CTAs and legal — never expose `@carlosandmunoz.com` to visitors.

## Wave 1 — depth + runbooks

- **How/pricing + desk stub** belong in the same static face as the hero landing.
- **DNS runbook before register:** `DNS-CUTOVER.md`, `EMAIL-ALIASES.md`, `SOCIAL-CHECKLIST.md` so cutover is execution, not discovery.
- **Holding forwards are ops-only** until MX exists; the brand address users see stays `@markeleo.com`.

## Wave 2 — billing, apex, mail (2026-12-15)

### Billing blocked registration (Wave 0 → until 12-15)

- **GCP Cloud Domains:** `Billing Account must be in good standing` — only `carlosandmunoz.com` on GCP until fixed.
- **Cloudflare Registrar:** `billing_auth_failed` until payment method updated in [CF Domains](https://dash.cloudflare.com/87f5134bc5f1df712e4e3de0880e37c0/domains/registrations).
- **Lesson:** domain pack purchase is the hard gate; empty GCP Cloud DNS zones were premature — CF Registrar + CF DNS is the path of record once billing clears.

### `@markeleo.com` on the face — always

- Site `mailto:` and social checklist targets use Markeleo addresses even when MX was pending; holding ImprovMX on `carlosandmunoz.com` was never for public CTAs.
- After MX went live, only verification and ops cleanup changed — not visitor-facing URLs.

### CF Pages for apex — not GitHub Pages

- **Apex `https://markeleo.com/`** is Cloudflare Pages (static upload `markeleo-pages/`), custom domain on project `markeleo`.
- GitHub Pages remains optional **mirror** of face files on `carlosandmunoz.com` paths — not the production host for `markeleo.com` (faster TLS/DNS alignment with Registrar + Email Routing in one account).

### Email Routing is receive-only

- Inbound: CF Email Routing → verified Gmail destination; six aliases (hello, sales, legal, approvals, carlos, support).
- Outbound **≠** Email Routing — no SMTP from Routing; Wave 3 is Workspace or Gmail “Send mail as” with proper DKIM (`OUTBOUND-SENDAS.md`).
- Primary DMARC `p=none` until outbound path is aligned; alt TLDs: SPF `-all`, DMARC reject, no MX.

### Sibling and alt TLD strategy

- Vanity `.com` siblings + `.net/.org/.io/.app/.dev` → 301 to apex (or campaign UTMs on secondaries only).
- Cold outreach domains (`get` / `try`) stay off primary SPF burn until DMARC tightens.

### 7-agent gate — `AGREE_WITH_FIX` is OK

- Unanimous **AGREE** or **AGREE_WITH_FIX** with **named fixes folded into the plan** is sufficient to execute (Wave 2 vote 2026-12-15 in `GATE-LOG.md`).
- Fixes we actually folded: Pages deploy dir, all six aliases before MX traps, ES/PT nav to localized pages, canonical flip after HTTPS smoke, DMARC posture on primary vs alts, document outbound as Wave 3.

## What Wave 3 should not repeat

- Do not flip social bios back to `carlosandmunoz.com` — use `https://markeleo.com/` + UTMs (`SOCIAL-CHECKLIST.md`).
- Do not send bulk cold mail from primary `markeleo.com` before outbound DKIM/DMARC story exists.
- Do not commit `markeleo-pages/` — generated upload bundle only.
- Do not drive social profile traffic until live mobile/mailto audit is green (Mentor Wave 3 order tweak).

## Wave 3 prep notes (2026-12-15)

- **`www` TLS cleared:** cert CN=`www.markeleo.com` valid; 301→apex lands HTTP 200 — not a blocker.
- **Pretty URLs:** Pages serves `/markeleo-how` etc.; `.html` links 308→extensionless then 200 — keep both working.
- **Operator Wave 2 EXEC_ORDER** fully satisfied before Wave 3 vote opened.

## Wave 3 execute (2026-12-15)

- **`markeleo-pages/` must be wiped before rsync** — partial `rsync assets/ css/` into an old bundle left ~9k repo files publicly deployable; use `scripts/build-markeleo-pages.sh` only.
- **Decouple DONE from social/send-as OAuth** — `INTERIM-COMMS-POLICY.md`; Mentor blocks DONE until merge + inbound proof + re-vote.
- **Prod deploy ≠ PR merge** — apex can ship from worktree bundle while [#5325](https://github.com/kaanmuar/kaanmuar.github.io/pull/5325) packages repo sources for `main`.