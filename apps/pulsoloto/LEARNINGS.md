# PulsoLoto learnings (apply every wave)

## Pre-W0 (hi-fi)
- Never embed reference PNGs as UI — hand-code HTML/CSS/SVG.
- Accent measured `#0A7073`; story = pulse→hash→balls only.
- Nuevo ticket = text link; serration depth matters; leaf needs multi-path density.

## W0
- (fill after journeys)

## W13
- Handler compartido: `functions/wompi-webhook.js` **`handleWompiEvent(body)`** — forma Wompi (`event` + `data.transaction` id/status/reference); APPROVED → `instruct.activatePro` + **`uid`** parseado de `pulsoloto-pro|uid:<firebaseUid>`.
- Prod: `functions/README.md` muestra `functions.https.onRequest` + merge Firestore `users/{uid}` (firma Wompi TODO).
- Stub `POST /webhook/pulsoloto` usa el mismo handler (`normalizeWompiEventBody` + txn map para `transaction_id` corto).
- Cliente: `PulsoPay.proReferenceForUid` en checkout stub; **`applyInstruct`** aplica plan Pro + `setProMock` con `instruct.uid`.
- Journey port **8829** (`npm run test:wave13`): J13.1 fetch webhook + instruct → Pro · J13.2 DECLINED · unit `tests/functions/wompi-webhook.test.js`.

## W13 delivered (UNANIMOUS 7/7)
1. Design Reviewer — **YES** — checkout/reference copy sin cambiar paywall térmico; Pro vía `applyInstruct` igual que W9.
2. Developer — **YES** — `handleWompiEvent(body)` puro en `functions/wompi-webhook.js`; stub `POST /webhook/pulsoloto` mismo módulo.
3. Dev Reviewer — **YES** — `proReferenceForUid` / `uidFromReference` (`pulsoloto-pro|uid:<authUid>`); sin I/O en handler.
4. Approver — **YES** — salida W13: shared handler · `functions/README.md` HTTPS map · `test:functions` + J13.*.
5. Tester — **YES** — `npm run test:functions` + J13.1–J13.2 verdes (8829); `test:wave13` exit 0.
6. Auditor — **YES** — instruct lleva `uid` explícito; firma Wompi prod documentada TODO; sin secretos en CI.
7. Deliverer — **YES** — learnings W13 + plan W13 cerrados; `ALL_WAVES_COMPLETE` actualizado a W0–W13.

**UNANIMOUS**

## W12
- Static host: `node scripts/build-static.js` copies `web/` → `dist/` (gitignored); stamp via `<meta name="x-pulsoloto-build" content="…"/>` (`PL_BUILD_STAMP` override for tests).
- Guard: build fails if any dist path or text asset contains `ref-shot` — keeps reference PNG workflows out of shipping tree.
- `node scripts/verify-dist.js` after build: `index.html`, `sw.js`, `css/app.css`, `js/pulse-engine.js` + build meta present.
- CI: `.github/workflows/pulsoloto-ci.yml` at **worktree repo root** — `on.push.branches: fix/**`, `paths: apps/pulsoloto/**`, defaults `working-directory: apps/pulsoloto`, installs Playwright Chromium then `npm test`.
- Journey (`npm run test:wave12`): J12.1 build · J12.2 verify · J12.3 workflow path contract (no browser port).

## W12 delivered (UNANIMOUS 7/7)
1. Design Reviewer — **YES** — `dist/` mirrors `web/` shell; build stamp meta only, sin cambiar UI tokens.
2. Developer — **YES** — `build-static.js` copy + `ref-shot` guard; `verify-dist.js` artefactos mínimos.
3. Dev Reviewer — **YES** — workflow raíz con `working-directory: apps/pulsoloto`, `fix/**` + paths acotados.
4. Approver — **YES** — salida W12: build-static · verify-dist · `pulsoloto-ci.yml` + J12.*.
5. Tester — **YES** — J12.1–J12.3 verdes; `npm run test:wave12` exit 0.
6. Auditor — **YES** — dist falla si `ref-shot`; CI smoke `npm test` sin secretos.
7. Deliverer — **YES** — learnings W12 + plan W12 cerrados; `ALL_WAVES_COMPLETE` consistente.

**UNANIMOUS**

## W11
- `firebase/firebase.json`: emuladores Auth **9099**, Firestore **8080**, hosting opcional `../web`; sin `firebase` en npm.
- `firebase/emulator-seed.js`: REST (`identitytoolkit` + Firestore v1) + curls documentados; usuario `qa@pulsoloto.test` y doc `w11-seed-ticket`.
- SDK swap: `window.__PL_FIREBASE_EMULATOR__=1` → `firebase-adapter.js` importa **`firebase-loader.js`** (Firebase 10 ESM CDN) con `connectAuthEmulator` / `connectFirestoreEmulator`; misma superficie `PulsoFirebase`.
- W8 mock sigue con `pl.firebase.provider=emulator` (localStorage `pl.firestore.v1`) — CI no requiere `firebase-tools`; opcional `bash scripts/test-emulators.sh` (`emulators:exec`).
- Journey port **8828** (`npm run test:wave11`): J11.1 sync mock · J11.2 `firebase.json` · J11.3 loader/seed · J11.4 script emuladores.

## W11 delivered (UNANIMOUS 7/7)
1. Design Reviewer — **YES** — swap SDK bajo flag emulator; W8 mock UI/sync sin regresión visible.
2. Developer — **YES** — `firebase.json` 9099/8080; loader Firebase 10 ESM CDN + `connect*Emulator`; `emulator-seed.js` REST.
3. Dev Reviewer — **YES** — adapter delega a `firebase-loader.js`; sin dep npm `firebase`; CDN acota superficie.
4. Approver — **YES** — salida W11: firebase pack · loader · `test-emulators.sh` skip-safe + J11.*.
5. Tester — **YES** — J11.1–J11.4 verdes (8828); `test-emulators.sh` echo `ok` sin CLI/Java.
6. Auditor — **YES** — CI estructural only; emuladores live opcionales; +18/no-apuesta intactos.
7. Deliverer — **YES** — `shared/firebase-config.example.json`; learnings W11 cerrados.

**UNANIMOUS**

## W10
- Push FCM-shaped stub **`PulsoPush`** (`web/js/push.js`): `pl.push.v1` con cola mock, `requestPermission` siempre activa token demo (`browserPermission` aparte si hay `Notification`), topics por categoría en sync con `PulsoAlerts` mute.
- Perfil: `#btn-push-enable`, toggles `[data-alert-mute]` llaman `PulsoPush.setCategorySubscribed`; boot drena cola sin auto-nav; `processPushQueue(autoDeepLink)` expuesto para tests.
- Mock: `enqueueMock` → `processQueue` ingesta en `pl.alerts.v1` (`source: push`); deep link vía `PulsoAlerts.followDeepLink`.
- Capacitor prep: `capacitor/NATIVE-STEPS.md` documenta `npx @capacitor/cli add ios|android` sin `npm install` en CI (`package.json` sin `@capacitor/core`).
- Journey port **8827** (`npm run test:wave10`): J10.1 permiso+categoría · J10.2 cola→hub/ticket · J10.3 paths NATIVE-STEPS.
- Journeys W9–W10: `tests/journeys/bootstrap-home.js` (`openFresh` + `bootstrapToHome`) — age/geo/onboard/auth en localStorage, `#home`, sin taps frágiles de onboarding.

## W10 delivered (UNANIMOUS 7/7)
1. Design Reviewer — **YES** — perfil push demo + mute toggles alineados con centro de alertas.
2. Developer — **YES** — `PulsoPush` / `pl.push.v1` cola mock; prefs perfil → topics.
3. Dev Reviewer — **YES** — sin red FCM; `processQueue` honesto con categorías mute.
4. Approver — **YES** — salida W10: push stub + `capacitor/NATIVE-STEPS.md` + J10.*.
5. Tester — **YES** — J10.1–J10.3 verdes (8827); `npm test` exit 0.
6. Auditor — **YES** — +18 / no-apuesta intactos; copy push etiquetado demo.
7. Deliverer — **YES** — `bootstrap-home` compartido; learnings + plan W10 cerrados.

**UNANIMOUS**

## W9
- Pagos: `cloud/wompi-stub-server.js` en **8825** — forma Wompi (`POST /transactions`, `GET /transactions/:id`, `POST /webhook/pulsoloto` devuelve `instruct.activatePro`); COP **12.900** vía `amount_in_cents` 1_290_000.
- Cliente `web/js/payments.js` (`PulsoPay.checkoutPro`): con `window.__PL_WOMPI_STUB__=1` hace fetch al stub, simula webhook y aplica `PulsoPlans` + `PulsoAuth.setProMock`; sin flag → `PulsoPlans.activatePro` (W4).
- Paywall `#btn-paywall-confirm` usa `PulsoPay.checkoutPro`; rechazo → `#paywall-err` “Pago rechazado…” (`__PL_WOMPI_STUB_REJECT__=1` en tests).
- CSP: `shared/security-headers.md` `connect-src` incluye `http://127.0.0.1:8825` (prod: hosts Wompi reales).
- Journey **8826** web + **8825** stub (`npm run test:wave9`): J9.1 Pro + txn `wompi-stub-*` · J9.2 DECLINED queda Gratis.

## W8
- Adaptador **`PulsoFirebase`** (`web/js/firebase-adapter.js`): sin npm `firebase`; proveedores `local` (default) y `emulator` (`pl.firestore.v1` en localStorage). API: `ready()`, `signInEmail`, `getUid()`, `collection`/`doc` con `set`/`get`/`onSnapshot` stub.
- Sync **`PulsoSync`** (`web/js/sync.js`): `pushTicket` / `pullTickets`; fusiona `pl.tickets.v1` con documentos `users/{uid}/tickets/{hash}` solo si `provider===emulator` y sesión registrada/Pro.
- Override QA: `localStorage pl.firebase.provider = 'emulator'`. Config ejemplo en `shared/firebase-config.example.json`; reglas stub `firebase/firestore.rules`.
- `app.js`: guardar ticket llama `pushTicket`; login/registro llama `pullTickets` y refresca `state.tickets`.
- Journey port **8824** (`npm run test:wave8`): J8.1 registro+sync · J8.2 invitado solo local · J8.3 guardado offline+login conserva ticket.

## W7
- Capacitor stub en `capacitor/`: `capacitor.config.json` con `"webDir": "../web"`; README documenta `npx @capacitor/cli` (sin `npm install` pesado en CI).
- Hardening docs: `shared/security-headers.md` (CSP + `frame-ancestors`), `shared/observability.md` (Sentry DSN placeholder + hooks ntfy), `shared/launch-checklist.md` (+18, no-wager, Ley 1581, rollback drill).
- PWA shell: `web/sw.js` cache mínimo index+css+js; registro en `index.html` con `navigator.serviceWorker.register('sw.js')`.
- Journey port **8817** (`npm run test:wave7`): J7.1 config · J7.2 docs · J7.3 SW · J7.4 ritual crítico age→home→gen→ticket.

## W6
- Admin en `admin/`: sesión stub `pl.admin.v1` (`role: admin`), login en `login.html`; sin sesión admin → `403.html`.
- Dashboard: catálogo (`/data/catalog.json`), SKUs gratis/pro, kill switch en `pl.admin.v1.killSwitch`, cola Ley 1581 desde `pl.deleteRequest.v1`, bitácora append-only `pl.audit.v1` (`PulsoAdmin.appendAudit`).
- Marketing `web/marketing/landing.html`: hero forest/terra, badge **+18**, pills no-apuesta, CTA `/index.html`.
- Legal stubs: `juego-responsable.html`, `no-edge.html`; store copy borrador `store/metadata-es.md`.
- Journey harness sirve `web/` + `admin/` en puerto **8816** (`npm run test:wave6`).

## W15
- `PulsoSentry` en `web/js/sentry-stub.js` después de `app.js`; sin `window.__PL_SENTRY_DSN__` → noop sin red ni throw; con DSN → solo `console.debug` hasta SDK real en prod.
- `sw.js` cache `pl-shell-v2` incluye `sentry-stub.js`. Journey port **8831**.

## W14
- Flujo Maestro `maestro/flows/pulsoloto-ritual.yaml` (`appId: co.pulsoloto.app`); dev server **8810**; `PL_BOOTSTRAP=1` usa `evalScript` + reload, else tap invitado; `PL_MAESTRO_GEN=1` opcional.
- `scripts/capacitor-scaffold.sh` idempotente (sin npm install). CI structural port **8830** (no requiere CLI Maestro).

## W5
- Centro de alertas en `pl.alerts.v1` (`PulsoAlerts`): categorías `draw_reminder`, `system`, `rg`, `marketing`; `prefs.mute.*` oculta filas en `#alerts-list`; 5 alertas demo al primer uso.
- Pantalla `data-route="alerts"` (campana `#btn-open-alerts`, badge `#alerts-badge`); tocar fila = `markRead` + `deepLink.route` (`hub`, `ticket`+índice, `rg-tips`, `profile`).
- Perfil: tarjeta NOTIFICACIONES con `[data-alert-mute]` (silenciar categoría).
- Incidencia / kill switch en `pl.kill.v1` (`PulsoIncidence`): banner `#incidence-banner` en pantallas main; `blocksGenerate` → `incidence-down` (antes que RG pause).
- Runbook ops: `shared/ops-ntfy.md` (tópico `pulsoloto-ops`; sin red en CI). Journey port **8815**.

## W4
- Planes en `pl.plans.v1`: **Gratis $0** y **Pro $12.900 COP/mes**; `PulsoPlans.get/set`, `activatePro` (mock txn `MOCK-WOMPI-*`), `cancelPro` — sin Wompi real.
- Paywall = ticket térmico (`data-route="paywall"`); disclaimer debe citar **no apuesta / no venta de chances** (`#paywall-disclaimer`).
- RG en `pl.rg.v1`: `PulsoRG` límite gasto COP (perfil), `pause24h` / `isPaused` / `blocksGenerate` — pausa redirige a `rg-paused` en CTA generar y nav Generar.
- Perfil: tarjetas PLAN + JUEGO RESPONSABLE; pantalla `rg-tips`. Journey port **8813**.

## W3
- Catálogo canónico `shared/catalog.json` (Baloto, MiLoto, Revancha, ColorLoto placeholder); copia servida en `web/data/catalog.json` para `python3 -m http.server`.
- `PulsoHub`: segmentos PASADO|HOY|FUTURO; HOY muestra caliente/frío **solo** con etiqueta `descriptivo, sin predicción`; sorteos = `mockLastDraw` seeded, sin claims de edge.
- Mis tickets: `lotteryId` al guardar; filtro `<select>`; vacío con CTA a generar.
- OCR: `PulsoOcr` + gate `PulsoPlans.isPro()` (alias auth `tier==='pro'`); invitado → CTA paywall W4; Pro escanea SVG demo.
- Match: `PulsoMatch.compareToLastDraw` → exact|near|miss sobre mock; pantalla `#match` desde ticket guardado.
- Nav 5 columnas (Loterías); journey port **8813** (W0 8810, W1 8811, W2 8812).

## W2
- Mock auth en `pl.auth.v1` (`accounts` + `session`); `PulsoAuth.ready` imita Firebase sin dependencia npm.
- Flujo onboarding: splash → **explain** → age (DOB) → **geo-warn** si TZ ≠ `America/Bogota` y sin override `pl.geo.v1` → **onboard-auth** → home; invitado = `logout()` + `pl.onboard.v1.completed`.
- Register valida +18 otra vez (J2.3); geo confirm guarda `confirmedNonCo` — no bloqueo duro, copy “Continuar solo si estás en Colombia”.
- Perfil: tier/correo, legal locales, `pl.deleteRequest.v1` stub. Journey port **8812**.
- Al añadir pantallas gate, actualizar **W0/W1** harness (`#btn-explain-next`, guest en onboard).

## W1
- Stroke SVG icons (nav/steps/chrome) read KIND vs emoji; keep `currentColor` + forest/teal/terra tokens.
- `motions.css` owns screenFade, pulseDraw, ballPop stagger, ticketFeed — disable all under `prefers-reduced-motion`.
- **Verificar semilla** replays `generateCombo({ ppm, at, salt })` from stored combo; match copy must include “Coincide”.
- Journey port **8811** avoids clashing with W0 **8810**.

## W0 delivered (unanimous 7/7)
- Journeys J0.1–J0.4 green; age gate needs consent checkbox + DOB year.
- Shared Node engine ≠ browser digest-extend path exactly if digest short — keep payload+hash primary audit; balls via same mapDigest algorithm (browser uses dig+=dig.slice for extend — Node uses sha256 extend). **Align browser extend with Node in W1.**
- Emoji icons in web shell look AI-cheap → replace with SVG stroke icons in W1.
