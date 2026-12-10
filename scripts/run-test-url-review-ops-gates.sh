#!/usr/bin/env bash
# Focused reviewUrl ops + capture SSRF gate (#5097). Mirrors run-test-review.sh NODE_PATH for fflate (#3841).
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
cache="${RUNNER_TEMP:-$root/.tmp}/critical-css-unit"
mkdir -p "$cache"
if ! node -e 'require("fflate")' 2>/dev/null; then
	fflate_v=$(node -p "require('./functions/package.json').dependencies.fflate")
	echo "ops-gates: installing fflate@$fflate_v into $cache for NODE_PATH (#5097)" >&2
	npm install -s --no-save --prefix "$cache" "fflate@$fflate_v"
	export NODE_PATH="$cache/node_modules${NODE_PATH:+:$NODE_PATH}"
fi
exec node --disable-warning=ExperimentalWarning --test \
	tests/unit/url-review-capture-bundle.test.js \
	tests/unit/url-review-ops-flag-matrix.test.js \
	tests/unit/url-review-ops-gates.test.js
