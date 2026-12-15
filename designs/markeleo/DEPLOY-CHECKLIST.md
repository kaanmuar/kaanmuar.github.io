# Markeleo deploy checklist (#5209)

Wave 2 is **live** on Cloudflare. Use this list before merging `fix/5209-markeleo-face` to `main` and for Wave 3 ops.

## Live apex

| Item | Value |
|------|--------|
| **Primary URL** | https://markeleo.com/ |
| **EN home** | https://markeleo.com/ (`markeleo.html` uploaded as `/` on Pages) |
| **Locales** | `/markeleo-es.html`, `/markeleo-pt.html` |
| **How / pricing** | `markeleo-how*.html`, `markeleo-pricing*.html`, `markeleo-queue.html` |
| **Legal** | `markeleo-privacy.html`, `markeleo-terms.html` |
| **Hosting** | Cloudflare Pages project `markeleo` (upload dir `markeleo-pages/` — gitignored) |
| **www** | 301 → apex |

**Smoke (repeat after any deploy):**

- [x] https://markeleo.com/ → 200, TLS valid, hero + canon assets load
- [x] Apex TLS CN=`markeleo.com` + HSTS `max-age=15552000; includeSubDomains`
- [x] Canonical / `og:url` / `og:image` use `https://markeleo.com/…`
- [x] `mailto:` CF email obfuscation accepted; addresses `@markeleo.com` only (no `@carlosandmunoz.com`)
- [x] `www.markeleo.com` 301 → apex 200; TLS CN=`www.markeleo.com` valid
- [x] IA links GET 200: home, how, pricing, ES/PT, queue, privacy, terms

**Visual audit = PR merge blocker (Designer Wave 3):**

- [x] Checkbox logo lockup (header + icons)
- [x] Accent `#5eb19f` / dark-teal tokens; hero phone + approve-queue
- [x] Critical assets HTTP 200 on apex
- [ ] Re-smoke same rubric on `https://markeleo.com/` immediately after merge to `main`
- Mirror (optional): `carlosandmunoz.com` path prefixes only — never apex DNS; same `assets/markeleo/social/*`

**Evaluator SMOKE_MUST (Wave 3 DONE gate — PR is packaging, not exit):**

- [x] Apex 200 + TLS + HSTS; www/siblings 301 → apex
- [x] Locale + how/pricing/legal link matrix 200
- [x] 320px: primary CTAs no horizontal overflow (nav CTA hidden ≤480px; verified on Pages preview `bcde3a3d`); keyboard focus outline present on nav/CTA
- [x] Promote CSS fix to **production** apex (`build-markeleo-pages.sh` + Pages `production` branch 2026-12-15)
- [ ] Inbound: ≥2 non-Gmail providers → `hello@markeleo.com` inbox (not spam-only) + headers archived
- [ ] Social matrix: each claimed URL live → `https://markeleo.com/` + UTMs
- [ ] a11y: no critical axe on home + pricing
- [ ] DONE sign-off: curl/TLS/redirect traces + checklist ticked in PR/#5209

## Email aliases (inbound)

MX is live via **Cloudflare Email Routing** on `markeleo.com` → verified Gmail destination.

| Address | Role |
|---------|------|
| hello@markeleo.com | Public / CTAs / social sign-up |
| sales@markeleo.com | Pilots / commercial |
| legal@markeleo.com | Privacy / DPA |
| approvals@markeleo.com | Client digests |
| carlos@markeleo.com | Founder |
| support@markeleo.com | Optional ops |

Details: `designs/markeleo/EMAIL-ALIASES.md` · inbound smoke: `designs/markeleo/OUTBOUND-SENDAS.md`.

- [ ] Non-Gmail → `hello@markeleo.com`: ≥2 providers (e.g. M365 + Yahoo/Proton/iCloud), inbox not spam-only
- [x] DMARC on primary at `p=none` (tighten later when outbound sending is aligned)
- [ ] After inbound smoke: remove ImprovMX holding forwards on `carlosandmunoz.com` (avoid dual ingress; ops only — never on public face)
- [x] PR hygiene: no `markeleo-pages/` / secrets in [#5325](https://github.com/kaanmuar/kaanmuar.github.io/pull/5325); personal routing destination redacted from gate docs

## Sibling 301s

All park to apex unless a campaign needs UTMs on a vanity host.

| Host | Target |
|------|--------|
| www.markeleo.com | https://markeleo.com/ |
| getmarkeleo.com | https://markeleo.com/ |
| trymarkeleo.com | https://markeleo.com/ |
| gomarkeleo.com | https://markeleo.com/ |
| hqmarkeleo.com | https://markeleo.com/ |
| markeleo.net / .org / .io / .app / .dev | https://markeleo.com/ (SPF `-all`, DMARC reject, no MX on alts) |

Runbook history: `designs/markeleo/DNS-CUTOVER.md`.

- [x] Spot-check 301 from `getmarkeleo.com` and one alt TLD (all 9 siblings + www green 2026-12-15)

## Wave 3 (remaining before “done” on #5209)

| Task | Doc / notes |
|------|----------------|
| **Outbound send-as `@markeleo.com`** | `OUTBOUND-SENDAS.md` — Email Routing is receive-only; Gmail “Send mail as” or Workspace |
| **Social handle claims** | `SOCIAL-CHECKLIST.md` — profiles point to `https://markeleo.com/` + UTMs |
| **PR to `main`** | Merge `fix/5209-markeleo-face`; face sources live in repo; apex stays on CF Pages upload |
| **Optional GH Pages mirror** | Serve same static files on `carlosandmunoz.com/markeleo*.html` for staging/bookmarks only — **not** apex; do not repoint `markeleo.com` CNAME to GH |
| **Buffer / automation** | Separate ticket when handles exist |

**Creator COPY_GUARD (Wave 3 — no hero rewrite):**

- EN H1 *Keep the keys. Run the market.* · ES/PT hero H1s unchanged · no AI-first lead
- Social bios: paste `SOCIAL-CHECKLIST.md` verbatim (English H1 on profiles)
- After merge: regenerate/upload `markeleo-pages/` so apex matches repo (incl. `markeleo-how-es/pt.html`)
- Locale landings must keep how targets `markeleo-how-es.html` / `markeleo-how-pt.html`

**7-agent gate:** Wave 3 plan unanimous **AGREE_WITH_FIX** — see `GATE-LOG.md`.

## Worktree / ticket

- Issue **#5209** · branch `fix/5209-markeleo-face`
- Run `scripts/build-markeleo-pages.sh` before Pages deploy (wipes + copies face-only); never commit `markeleo-pages/`.