# PulsoLoto — native platform steps (W10)

Exact CLI for adding iOS/Android shells. Run from **`apps/pulsoloto`** with network. This repo’s `package.json` does **not** include `@capacitor/core` yet — **document only** until you deliberately install Capacitor in the app package.

## Prerequisites

- Node.js 18+
- Existing `capacitor/capacitor.config.json` (`webDir`: `../web`) — see `capacitor/README.md`
- Xcode (iOS) / Android Studio (Android) when you open native projects

## When `@capacitor/core` is not in package.json (current)

Do **not** run `npm install @capacitor/core` in CI or journey tests. When you are ready locally:

```bash
cd apps/pulsoloto
npm install @capacitor/core @capacitor/cli @capacitor/ios @capacitor/android
```

If `capacitor.config.json` is new to the tree, one-time init (skip if config already committed):

```bash
cd apps/pulsoloto
npx @capacitor/cli init PulsoLoto co.pulsoloto.app --web-dir=web
```

## Add platforms (exact commands)

From `apps/pulsoloto` (after Capacitor packages are installed):

```bash
cd apps/pulsoloto
npx @capacitor/cli add ios
npx @capacitor/cli add android
```

Sync web assets after PWA changes:

```bash
npx @capacitor/cli sync
```

Open IDEs:

```bash
npx @capacitor/cli open ios
npx @capacitor/cli open android
```

## Push on device (future)

- Wire FCM/APNs after native projects exist; category topics must match `PulsoAlerts` / `PulsoPush` (`draw_reminder`, `system`, `rg`, `marketing`).
- W10 web stub: `PulsoPush` + `pl.push.v1` queue — no real FCM in journeys.

## Do not commit

`ios/`, `android/`, `Pods/`, signing keys, or `node_modules` from Capacitor installs.