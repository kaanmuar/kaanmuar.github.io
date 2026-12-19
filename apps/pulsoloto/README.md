# PulsoLoto (`apps/pulsoloto`)

Colombia-only entertainment / decision-support lottery advisor. **+18**. Not a Coljuegos operator. No wagers, no edge claims.

**Plan:** [DEV-PLAN.md](./DEV-PLAN.md) · Ticket #5254 · Worktree `fix/5254-lottery-product-pack`

## Quick start
```bash
npm run test:engine
npm run test:wave0
npm run serve   # http://127.0.0.1:8810
```

## Waves
| Wave | Status |
|------|--------|
| W0 Foundation | shipped (journeys 8810) |
| W1 Ritual UX | shipped (journeys 8811) |
| W2 Auth/Geo | shipped (journeys 8812) |
| W3 Hub/Tickets/OCR | shipped (journeys 8813) |
| W4 Plans/RG | shipped (mock paywall + pause, 8813) |
| W5 Alerts/Incidence | shipped (journeys 8815) |
| W6 Admin/Legal/Marketing | shipped (journeys 8816) |
| W7 Capacitor/Launch | shipped (journeys 8817) |
| W8 Firebase sync | shipped (journeys 8824) |
| W9 Wompi stub | shipped (8825 stub + 8826 web) |
| W10 Push + native prep | shipped (journeys 8827) |
| W11 Firebase emulators + SDK swap | shipped (journeys 8828) |
| W12 Static dist + CI | shipped (`test:wave12`) |
| W13 Wompi webhook handler | shipped (`test:wave13`) |
| W14 Maestro ritual + Capacitor scaffold | shipped (`test:wave14`) |
| W15 Sentry client stub | shipped (`test:wave15`) |

Maestro (device/local): `maestro test maestro/flows/pulsoloto-ritual.yaml` after `npm run serve` — see [`maestro/README.md`](./maestro/README.md).

Push demo: `PulsoPush` en perfil; native CLI en [`capacitor/NATIVE-STEPS.md`](./capacitor/NATIVE-STEPS.md).

Firebase emulators (optional): `bash scripts/test-emulators.sh` when `firebase` CLI + Java are installed; CI uses `npm run test:wave11` without live emulators.

## Gate
Design Reviewer · Developer · Dev Reviewer · Approver · Tester · Auditor · Deliverer — **all APPROVE** before wave deliver.
