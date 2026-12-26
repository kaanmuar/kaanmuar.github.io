# PulsoLoto — store launch checklist (W7)

Use before App Store / Play submission and before each production cut.

## Legal & positioning

- [ ] Store listing and in-app copy state **+18** / solo adultos (ES-CO).
- [ ] **No-wager** disclaimer visible: no operador Coljuegos, no venta de chances, no apuesta (`store/metadata-es.md`, landing, paywall).
- [ ] **Ley 1581**: política de privacidad linked from Perfil; admin privacy queue tested (W6); delete-account stub documented.
- [ ] Juego responsable page (`web/legal/juego-responsable.html`) linked where required.

## Technical

- [ ] `web/` + `sw.js` served over HTTPS; CSP per `shared/security-headers.md`.
- [ ] Capacitor `capacitor sync` from `capacitor/capacitor.config.json` (`webDir` → `../web`).
- [ ] Sentry DSN configured per `shared/observability.md` (staging smoke first).
- [ ] ntfy topic `pulsoloto-ops` subscribed by on-call.

## Store assets

- [ ] Icons / screenshots match hi-fi (no reference PNG embeds in UI).
- [ ] Age rating questionnaire: gambling = **no** (entertainment / utility); mature 18+.
- [ ] Pro subscription described as mock until Wompi live.

## QA gates

- [ ] `npm test` green (engine + waves 0–7).
- [ ] Critical path: age → home → gen → ticket on device (guest).
- [ ] Kill switch + incidence banner drill.

## Rollback drill (required quarterly)

1. Note current production git SHA / Pages deployment id.
2. Deploy previous known-good artifact (or revert PR).
3. Confirm `index.html` loads, age gate works, generation blocked if kill switch was left on in admin demo.
4. Post result to **`pulsoloto-ops`** ntfy: `ROLLBACK drill <fecha> OK|FAIL`.
5. Log entry in ops runbook (outside repo).

## Sign-off

Design · Developer · Dev Reviewer · Approver · Tester · Auditor · Deliverer — all **APPROVE** before flip to production store track.