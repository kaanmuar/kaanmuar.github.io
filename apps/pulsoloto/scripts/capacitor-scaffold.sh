#!/usr/bin/env bash
# PulsoLoto W14 — idempotent Capacitor CLI hints (no install in CI).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONFIG_JSON="$ROOT/capacitor/capacitor.config.json"

if [[ ! -f "$CONFIG_JSON" ]]; then
	echo "error: missing $CONFIG_JSON" >&2
	exit 1
fi

app_id="$(node -e "const c=require(process.argv[1]); console.log(c.appId||'');" "$CONFIG_JSON")"
web_dir="$(node -e "const c=require(process.argv[1]); console.log(c.webDir||'');" "$CONFIG_JSON")"

echo "PulsoLoto Capacitor scaffold (config OK: appId=${app_id}, webDir=${web_dir})"
echo ""
echo "From apps/pulsoloto (after adding @capacitor/core + @capacitor/cli to package.json locally):"
echo "  cd \"$ROOT\""
echo "  npx @capacitor/cli add ios"
echo "  npx @capacitor/cli add android"
echo "  npx @capacitor/cli sync"
echo ""
echo "See capacitor/NATIVE-STEPS.md for signing, push, and Sentry native wiring."

exit 0