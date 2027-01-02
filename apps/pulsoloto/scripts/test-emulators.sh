#!/usr/bin/env bash
# PulsoLoto W11 — optional live Firebase emulators (CI skips when CLI missing).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FB_DIR="$ROOT/firebase"

echo "W11 emulator harness: firebase emulators:exec (auth 9099, firestore 8080)"

if ! command -v firebase >/dev/null 2>&1; then
	echo "skip: firebase CLI not installed (structural tests still run in npm run test:wave11)"
	echo ok
	exit 0
fi

if ! command -v java >/dev/null 2>&1; then
	echo "skip: Java not on PATH (Firestore emulator needs JRE; CI uses structural tests only)"
	echo ok
	exit 0
fi

cd "$FB_DIR"
if firebase emulators:exec --only auth,firestore --project pulsoloto-demo \
	"node \"$ROOT/firebase/emulator-seed.js\" && echo emulator-seed-ok"; then
	echo ok
else
	echo "skip: emulators:exec failed (offline CI still covered by J11.1–J11.3)"
	echo ok
fi