# PulsoLoto — Firebase (W8 documentación)

La PWA usa **`PulsoFirebase`** (`web/js/firebase-adapter.js`) sin paquete `firebase` en npm. Sustituir el adaptador por el SDK real cuando exista proyecto GCP.

## Config de ejemplo

Copia `shared/firebase-config.example.json` y rellena claves reales (no commitear secretos). En runtime la app lee el proveedor desde `localStorage` (`pl.firebase.provider`: `local` | `emulator`).

## Emuladores

`firebase/firebase.json`: Auth **9099**, Firestore **8080**, hosting opcional `../web`.

```bash
cd apps/pulsoloto/firebase
firebase emulators:start --only auth,firestore
# o una sola pasada con seed:
cd apps/pulsoloto && bash scripts/test-emulators.sh
```

Seed de QA: `node firebase/emulator-seed.js` (REST al emulador; incluye curls en el archivo si no hay Java).

PWA con SDK modular + emuladores: en QA setea `window.__PL_FIREBASE_EMULATOR__ = 1` antes de cargar `firebase-adapter.js` → `firebase-loader.js` (CDN, sin npm `firebase`).

Puertos y URLs en `shared/firebase-config.example.json` → `emulator.*`.

## Reglas

`firebase/firestore.rules`: `users/{uid}/tickets/{ticketId}` — lectura/escritura solo si `request.auth.uid == uid`.

## QA local (mock)

Journeys W8 (`npm run test:wave8`, puerto **8824**) activan `pl.firebase.provider=emulator` y persisten documentos en `pl.firestore.v1` (localStorage), no requieren emulador Java.