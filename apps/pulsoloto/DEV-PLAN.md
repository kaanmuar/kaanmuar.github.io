# #5254 PulsoLoto — ALL-WAVES development plan

**ALL_WAVES_COMPLETE: YES** (W0–W13 · unanimous 7/7 · `npm test` green incl. W13 · 2026-12-13)

**Brand:** PulsoLoto · Colombia only · +18 · entertainment / decision-support · **not** Coljuegos operator  
**Stack:** PWA (`apps/pulsoloto/web`) → Capacitor iOS/Android · Firebase Auth/Firestore/FCM/Functions · admin web  
**UI source:** hand-coded `media/pulsoloto/build-hifi-exact.js` (forest `#0a7073` / terracotta / cream · Fraunces+Figtree)  
**Story lock:** pulse (PPM) → crypto hash semilla → balls · thermal ticket `PulsoLoto.com.co`  
**Arsenal:** Waves 9f–9h on PR #5146 · Hallmark · slop-proof-ui · FixMySlop · Style Dictionary · AutoAnimate · Lottie · Capacitor · ntfy · GoAlert · age-gate  
**Mentors:** Gemini https://gemini.google.com/app/a3581a438e9dcac9 · product pack `.cursor/handoffs/5254-pulsoloto-product-pack.md`  
**Frames:** 189 in `media/pulsoloto/pulsoloto-all-frames.json`

## Gate (every wave — ALL 7 must APPROVE before deliver)

| # | Role | Checks |
|---|------|--------|
| 1 | Design Reviewer | Tokens, copy KIND, no AI-slop, motion purposeful |
| 2 | Developer | Implements wave scope only; FE/BE contracts |
| 3 | Dev Reviewer | Code quality, honesty (no edge claims), security basics |
| 4 | Approver | Scope complete vs wave exit criteria |
| 5 | Tester | Every listed journey green |
| 6 | Auditor | Legal +18 / Ley 1581 / no-wagering / audit logs |
| 7 | Deliverer | Artifacts tagged, handoff note, next-wave ready |

**Rule:** REJECT → fix → re-test journeys → re-vote. No partial deliver.

## Non-goals (global)
- Selling tickets / taking wagers / claiming statistical edge  
- “Autorizado por Coljuegos” marks  
- Parallel arsenal rewrite (#2969 — extend #5146 only)  
- Lawyer-signed contracts (stubs + counsel later)

---

## W0 — Foundation (NOW)

**Goal:** Repo scaffold, tokens, age gate, legal stubs, pulse engine stub, CI smoke.

**Ship:**
1. `apps/pulsoloto/` monorepo layout (web + shared + admin stub + tests)
2. Style Dictionary / CSS tokens from `DESIGN.md` (`#0A7073` accent lock)
3. Age gate +18 + entertainment disclaimer + Ley 1581 consent stub
4. Deterministic `pulse → hash → numbers` core (pure JS, unit-tested)
5. PWA shell routing: splash → age → home → gen → ticket
6. FixMySlop / Hallmark floor note + journey harness

**Journeys:**
- J0.1 Minor blocked at age gate (ES copy)
- J0.2 Adult accepts +18 + data consent → Home
- J0.3 Same pulse+params → same hash+balls
- J0.4 App builds / serves without console errors on critical path

**Exit:** Staging-ready web shell + green J0.* + 7/7 APPROVE

---

## W1 — Ritual UX (core product)

**Goal:** Production UI for Home / Generar semilla / Ticket térmico matching hi-fi.

**Ship:** Live pulse capture (or session entropy) · hash explain · balls motion · save ticket · serrated thermal · print/share · AutoAnimate feed · Lottie draw optional

**Journeys:** Generate → save → reopen; Generar otro; thermal print link; reduced-motion path

**Exit:** Pixel-KIND match to reference phones + green J1.*

---

## W2 — Onboarding / Auth / Geo

**Goal:** Full onboarding + Firebase Auth + Colombia geo gate.

**Ship:** Splash→explain→+18→DOB→OTP/social · guest vs registered · Colombia-only soft/hard gate · session restore

**Journeys:** Register/login/logout; guest limits; non-CO blocked; DOB under-18 rejected

---

## W3 — Lottery hub + tickets + OCR

**Goal:** PASADO|HOY|FUTURO hubs + Mis tickets + OCR Pro.

**Ship:** Catalog JSON · draw calendar · hot/cold descriptive only · ticket list/filter · OCR stub · match/near-miss

**Journeys:** Hub panes; save/filter tickets; OCR happy/fail; guest vs Pro OCR gate

---

## W4 — Plans / Payments / Responsible play

**Goal:** COP plans + Wompi/IAP path + responsible gaming.

**Ship:** $0 / Pro $12.900 · paywall receipt UI · cancel · spend limits · pause · RG alerts

**Journeys:** Buy Pro mock; reject payment; cancel; hit spend limit; RG pause

---

## W5 — Notifications + Alerts + Incidence

**Goal:** FCM categories + in-app alert center (32 frames) + ops ntfy/GoAlert.

**Ship:** Push prefs · deep links · alert taxonomy · kill switch · incidence runbooks

**Journeys:** Push→deep link; mute category; kill switch banner; ops page

---

## W6 — Admin + Legal + Marketing

**Goal:** Ops admin (22 frames) + legal pages + outreach stubs.

**Ship:** Catalog/SKU/scraper health · privacy queue Ley 1581 · copy versions · landing SEO · store metadata ES

**Journeys:** Non-admin 403; admin edit reflects; delete-account request; legal pages load

---

## W7 — Native shells + Harden + Launch

**Goal:** Capacitor iOS/Android + observability + store submit checklist.

**Ship:** Capacitor wrap · background resume · security headers · Sentry/alerts · load smoke · rollback drill

**Journeys:** iOS+Android open ritual; push on device; E2E critical path; rollback

---

## W8 — Firebase-shaped adapter + ticket sync (offline-first)

**Goal:** Interfaz lista para Auth/Firestore real sin dependencia npm; tickets offline-first con merge al iniciar sesión.

**Ship:** `PulsoFirebase` (local|emulator) · `PulsoSync` push/pull · `firebase-config.example.json` · reglas stub · README emuladores

**Journeys:** J8.1 register→save→emulator pull · J8.2 guest local only · J8.3 offline save→login pull (port 8824)

**Status:** shipped (`npm run test:wave8`)

---

## W9 — Wompi-shaped payments stub

**Goal:** Checkout Pro vía stub local sin Wompi prod.

**Ship:** `cloud/wompi-stub-server.js` · `PulsoPay` · ports 8825/8826

**Status:** shipped (`npm run test:wave9`)

---

## W10 — FCM-shaped push + Capacitor native prep

**Goal:** Push prefs/topic stub alineado con alertas; documentar add ios/android sin instalar Capacitor en CI.

**Ship:** `PulsoPush` (`pl.push.v1` queue) · perfil notificaciones · `capacitor/NATIVE-STEPS.md`

**Journeys:** J10.1 enable push category · J10.2 mock push deep links · J10.3 README/NATIVE-STEPS paths (port 8827)

**Status:** shipped (`npm run test:wave10`)

---

## W11 — Firebase emulators + SDK swap path

**Goal:** `firebase.json` + seed script + optional modular SDK against local emulators without npm `firebase`; CI stays green on structural tests + W8 mock provider.

**Ship:** `firebase/firebase.json` · `firebase/emulator-seed.js` · `web/js/firebase-loader.js` · adapter delegate · `scripts/test-emulators.sh` · `shared/firebase-config.example.json` emulator URLs

**Journeys:** J11.1 emulator provider sync (localStorage) · J11.2 firebase.json ports · J11.3 loader/seed parse · J11.4 `test-emulators.sh` (port **8828**)

**Status:** shipped (`npm run test:wave11`)

---

## W12 — Static hosting package + CI smoke

**Goal:** Reproducible `dist/` from `web/` for Pages/CDN; CI runs full `npm test` on `fix/**` pushes.

**Ship:**
1. `scripts/build-static.js` — copy `web/` → `dist/`, inject `<meta name="x-pulsoloto-build">`, fail on any `ref-shot` in dist paths/content
2. `scripts/verify-dist.js` — require `index.html`, `sw.js`, `css/app.css`, `js/pulse-engine.js` + build meta
3. `.github/workflows/pulsoloto-ci.yml` (repo root) — `working-directory: apps/pulsoloto`, checkout + setup-node + `npm test`

**Journeys:** J12.1 build-static exit 0 · J12.2 verify-dist · J12.3 workflow yaml paths (`apps/pulsoloto`, `fix/**`)

**Status:** shipped (`npm run test:wave12`)

---

## W13 — Cloud Functions-shaped Wompi webhook

**Goal:** Pure `handleWompiEvent(body)` for prod Firebase HTTPS + local stub; client applies `instruct` after webhook fetch.

**Ship:**

1. `functions/wompi-webhook.js` — validate Wompi event, `uid` from `pulsoloto-pro|uid:<authUid>` reference
2. `functions/README.md` — map to `functions.https.onRequest` + Firestore `users/{uid}`
3. `cloud/wompi-stub-server.js` — `POST /webhook/pulsoloto` delegates to same handler
4. `web/js/payments.js` — `proReferenceForUid`, `applyInstruct` reads `instruct.uid`
5. `tests/functions/wompi-webhook.test.js` · `tests/journeys/run-wave13.js` (8825 stub, web **8829**)

**Journeys:** J13.1 txn + webhook → `applyInstruct` Pro · J13.2 DECLINED stays Gratis

**Status:** shipped (`npm run test:wave13`)

---

## W14 — Maestro ritual flow + Capacitor scaffold

**Goal:** Document native UI smoke (`maestro test`) and idempotent Capacitor CLI hints without installing `@capacitor/cli` in CI.

**Ship:**

1. `maestro/flows/pulsoloto-ritual.yaml` — `appId: co.pulsoloto.app`, `openLink` **8810**, bootstrap `evalScript` or guest taps, assert **Tus pulsos** + **Generar mi semilla**, optional gen
2. `maestro/README.md` — run from `apps/pulsoloto`
3. `scripts/capacitor-scaffold.sh` — config exists, echo `npx @capacitor/cli` add/sync, exit 0

**Journeys:** J14.1 yaml + appId · J14.2 scaffold · J14.3 NATIVE-STEPS · J14.4 home copy (port **8830**)

**Status:** shipped (`npm run test:wave14`)

---

## W15 — Sentry client stub

**Goal:** `PulsoSentry` API in dev/CI without network; production doc path unchanged.

**Ship:** `web/js/sentry-stub.js` (after `app.js`) · `shared/observability.md` · `sw.js` shell cache includes stub

**Journeys:** J15.1 stub loads · J15.2 no DSN no throw (port **8831**)

**Status:** shipped (`npm run test:wave15`)

---

## Learn-apply loop (each wave)
1. Implement → 2. Run journeys → 3. 7-agent vote → 4. Log learnings in `apps/pulsoloto/LEARNINGS.md` → 5. Apply before next wave starts

## Directory map
```
apps/pulsoloto/
  DEV-PLAN.md          → symlink/copy of this plan
  LEARNINGS.md
  tokens/              → DTCG + built CSS
  shared/              → pulse-engine, age, legal constants, types
  web/                 → PWA (index, routes, screens, sw)
  admin/               → ops shell (from W6; stub W0)
  capacitor/           → from W7
  scripts/             → build-static, verify-dist (W12)
  dist/                → generated static host root (gitignored)
  functions/           → wompi-webhook (W13)
  cloud/               → wompi-stub-server
  tests/functions/     → unit handlers
  maestro/flows/       → pulsoloto-ritual.yaml (W14)
  tests/journeys/      → Jw.n scripts
  package.json
```

## Verification commands (quiet)
```bash
node apps/pulsoloto/shared/pulse-engine.test.js
node apps/pulsoloto/tests/journeys/run-wave0.js
# serve: python3 -m http.server 8810 -d apps/pulsoloto/web
```
