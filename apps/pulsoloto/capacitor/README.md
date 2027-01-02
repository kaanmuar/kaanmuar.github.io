# PulsoLoto — Capacitor shell (W7)

Wrap the static PWA in `../web` for iOS/Android store builds. Commands only; run from `apps/pulsoloto` when you are ready to add native projects (network required for first-time CLI).

## Prerequisites

- Node.js 18+
- Xcode (iOS) / Android Studio (Android) for device builds
- Built web assets in `web/` (no bundler required for current static shell)

## One-time init (do not run in CI)

```bash
cd apps/pulsoloto
npx @capacitor/cli init PulsoLoto co.pulsoloto.app --web-dir=web
```

If you already have `capacitor.config.json` in this folder, skip `init` and sync:

```bash
npx @capacitor/cli add ios
npx @capacitor/cli add android
```

## Day-to-day

```bash
# after changing web/
npx @capacitor/cli sync

# open native IDEs
npx @capacitor/cli open ios
npx @capacitor/cli open android

# run on device / emulator
npx @capacitor/cli run ios
npx @capacitor/cli run android
```

## Config

- `capacitor.config.json` in this directory sets `"webDir": "../web"` (served shell + `sw.js`).
- Prefer **HTTPS** or Capacitor’s `androidScheme` / iOS ATS for production; local `cap serve` uses the bundled `webDir`.

## Store notes

- Age rating **18+**, entertainment-only copy (see `shared/launch-checklist.md` and `store/metadata-es.md`).
- No real-money wagering in the binary; Pro remains mock until Wompi is wired.

## Avoid

- Do **not** commit `node_modules`, `ios/Pods`, or signing keys.
- Do **not** run full `npm install @capacitor/*` in automated journey tests — journeys only assert config + PWA shell.