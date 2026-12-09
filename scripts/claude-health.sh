#!/usr/bin/env bash
# Claude Code health probe for Cursor agents (#4846).
#
# Checks: wrapper on PATH → binary resolve → DNS/API via escape → short -p round-trip.
# Exit 0 only when print returns a non-empty reply. JSON lines go to stdout for monitors.
#
# Usage:
#   scripts/claude-health.sh              # human + JSON summary line
#   scripts/claude-health.sh --json       # one JSON object only
#   scripts/claude-health.sh --quick      # skip -p (version + DNS/API only)
set -euo pipefail

ROOT=$(CDPATH='' cd -- "$(dirname "$0")/.." && pwd)
JSON_ONLY=0
QUICK=0
for a in "$@"; do
	case "$a" in
		--json) JSON_ONLY=1 ;;
		--quick) QUICK=1 ;;
		-h | --help)
			sed -n '2,12p' "$0"
			exit 0
			;;
	esac
done

WRAPPER="${HOME}/.local/bin/claude"
[ -x "$WRAPPER" ] || WRAPPER="${HOME}/bin/claude"
[ -x "$WRAPPER" ] || WRAPPER="$ROOT/scripts/claude.sh"

ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
ok=0
stage=start
detail=
version=
print_out=

log() {
	[ "$JSON_ONLY" = 1 ] && return 0
	printf '%s\n' "$*"
}

fail() {
	stage=$1
	detail=$2
	ok=0
	emit
	exit 1
}

emit() {
	local line
	line=$(printf '{"ok":%s,"at":"%s","stage":"%s","wrapper":"%s","version":%s,"detail":%s,"print":%s}\n' \
		"$([ "$ok" = 1 ] && echo true || echo false)" \
		"$ts" \
		"$stage" \
		"$WRAPPER" \
		"$(printf '%s' "${version:-}" | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read().strip()))' 2> /dev/null || printf '""')" \
		"$(printf '%s' "${detail:-}" | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read().strip()))' 2> /dev/null || printf '""')" \
		"$(printf '%s' "${print_out:-}" | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read().strip()[:200]))' 2> /dev/null || printf '""')")
	if [ "$JSON_ONLY" = 1 ]; then
		printf '%s\n' "$line"
	else
		log "claude-health: ok=$ok stage=$stage wrapper=$WRAPPER version=${version:-?} detail=${detail:-}"
		[ -n "${print_out:-}" ] && log "claude-health: print=${print_out}"
		printf '%s\n' "$line"
	fi
}

[ -x "$WRAPPER" ] || fail missing-wrapper "no ~/.local/bin/claude or scripts/claude.sh"

stage=version
if ! version=$("$WRAPPER" --version 2>&1); then
	fail version "wrapper --version failed: $version"
fi
log "claude-health: version $version"

stage=dns
# Prefer escaped DNS: node lookup fails under seatbelt even when Claude works via launchctl.
dns_out=
if dns_out=$(launchctl asuser "$(id -u)" /bin/bash -lc 'unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy; export NO_PROXY=*; dig +short api.anthropic.com | head -1' 2> /dev/null); then
	:
elif dns_out=$(osascript -e 'do shell script "unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy; export NO_PROXY=*; dig +short api.anthropic.com | head -1"' 2> /dev/null); then
	:
else
	# Last resort: direct (works when Shell already has required_permissions all).
	dns_out=$(dig +short api.anthropic.com 2> /dev/null | head -1 || true)
fi
case "$dns_out" in
	'' | *"timed out"* | *"not found"*)
		fail dns "api.anthropic.com did not resolve (ENOTFOUND). Re-run with Shell required_permissions:[\"all\"] (#4846)."
		;;
esac
detail="dns=$dns_out"
log "claude-health: dns $dns_out"

stage=api
api_code=
api_code=$(launchctl asuser "$(id -u)" /bin/bash -lc 'unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy; export NO_PROXY=*; curl -sS -o /dev/null -w "%{http_code}" --max-time 15 https://api.anthropic.com/' 2> /dev/null || true)
[ -n "$api_code" ] || api_code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 https://api.anthropic.com/ 2> /dev/null || echo 000)
case "$api_code" in
	200 | 404 | 401 | 403) detail="$detail api_http=$api_code" ;;
	*)
		fail api "api.anthropic.com HTTP $api_code (want 200/404/401). Proxy/seatbelt still blocking?"
		;;
esac
log "claude-health: api HTTP $api_code"

if [ "$QUICK" = 1 ]; then
	ok=1
	stage=quick-ok
	emit
	exit 0
fi

stage=print
# Short consult; 90s cap — hangs usually mean seatbelt swallowed the escape.
print_out=
set +e
print_out=$(/usr/bin/perl -e 'alarm 90; exec @ARGV' "$WRAPPER" -p 'reply with exactly OK' --output-format text 2>&1)
ec=$?
set -e
case "$print_out" in
	*OK*)
		ok=1
		stage=ok
		detail="$detail print_ec=$ec"
		emit
		exit 0
		;;
esac
fail print "print failed ec=$ec out=${print_out:0:240}. If ENOTFOUND/proxy: Shell required_permissions:[\"all\"] (#4846)."
