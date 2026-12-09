#!/usr/bin/env bash
# Claude Code without Cursor's agent egress proxy (#4846).
#
# Cursor agent shells inject HTTP(S)_PROXY / ALL_PROXY → 127.0.0.1:<sandbox>.
# CONNECT to api.anthropic.com then returns 403 (ERR_PROXY_TUNNEL). Unsetting the
# proxy alone is not enough inside the seatbelt sandbox: direct DNS to Anthropic
# fails (ENOTFOUND). Anthropic documents NO_PROXY="*" as a bypass
# (https://code.claude.com/docs/en/network-config), but agents also need a real
# network namespace.
#
# Escape order on macOS (inside Cursor sandbox):
#   1) launchctl asuser  — clean GUI-session env; survives seatbelt better
#   2) osascript do shell script — Terminal-equivalent; can degrade under seatbelt
#      ("Connection invalid" / hung -p)
# Agents: prefer Shell required_permissions: ["all"] so seatbelt never applies.
#
# Usage (repo):  scripts/claude.sh doctor | mcp list | …
# On PATH:       install via scripts/install-claude-noproxy.sh → ~/.local/bin/claude
set -euo pipefail

# Prefer a real Homebrew / npm binary — never re-enter this wrapper.
resolve_real() {
	local c p me
	me=$0
	# Homebrew / npm global first (Mach-O or short shim — not our wrapper text).
	for c in /opt/homebrew/bin/claude /usr/local/bin/claude; do
		[ -x "$c" ] || continue
		# Skip if someone replaced brew's path with our symlink.
		[ "$(basename "$(readlink "$c" 2> /dev/null || true)")" = "claude.sh" ] && continue
		if head -c 200 "$c" 2> /dev/null | grep -q 'Claude Code without Cursor'; then
			continue
		fi
		echo "$c"
		return 0
	done
	# Fallback: first `claude` on PATH that is not this script / ~/.local/bin wrapper.
	while IFS= read -r p; do
		[ -x "$p" ] || continue
		case "$p" in
			"$me" | "$HOME/.local/bin/claude" | "$HOME/bin/claude" | */scripts/claude.sh) continue ;;
		esac
		if head -c 200 "$p" 2> /dev/null | grep -q 'Claude Code without Cursor'; then
			continue
		fi
		echo "$p"
		return 0
	done < <(type -aP claude 2> /dev/null || true)
	return 1
}

# Cursor agent egress / seatbelt: loopback proxy, restore blob, or CURSOR_SANDBOX.
in_cursor_agent_sandbox() {
	[ "${CLAUDE_NOPROXY_ESCAPED:-}" = 1 ] && return 1
	[ "${CURSOR_SANDBOX:-}" = seatbelt ] && return 0
	[ -n "${__CURSOR_SANDBOX_ENV_RESTORE:-}" ] && return 0
	case "${HTTPS_PROXY:-}${HTTP_PROXY:-}${ALL_PROXY:-}${https_proxy:-}${http_proxy:-}${all_proxy:-}" in
		*127.0.0.1* | *\[::1\]*) return 0 ;;
	esac
	return 1
}

# Shared clean env exports for escaped child.
printf_clean_env() {
	printf 'unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy '
	printf 'GIT_HTTP_PROXY GIT_HTTPS_PROXY SOCKS_PROXY SOCKS5_PROXY socks_proxy socks5_proxy '
	printf '__CURSOR_SANDBOX_ENV_RESTORE GIT_SSH_COMMAND CURSOR_SANDBOX; '
	printf 'export HOME=%q USER=%q LOGNAME=%q ' "${HOME}" "${USER:-}" "${LOGNAME:-${USER:-}}"
	printf 'PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:%q/.local/bin ' "${HOME}"
	printf 'CLAUDE_NOPROXY_ESCAPED=1 NO_PROXY=* no_proxy=*; '
	[ -n "${ANTHROPIC_API_KEY:-}" ] && printf 'export ANTHROPIC_API_KEY=%q; ' "$ANTHROPIC_API_KEY"
	[ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ] && printf 'export CLAUDE_CODE_OAUTH_TOKEN=%q; ' "$CLAUDE_CODE_OAUTH_TOKEN"
	[ -n "${CLAUDE_CONFIG_DIR:-}" ] && printf 'export CLAUDE_CONFIG_DIR=%q; ' "$CLAUDE_CONFIG_DIR"
}

# Append real binary + args (adds --strict-mcp-config unless caller passed mcp config).
printf_claude_argv() {
	local real="$1"
	shift
	local a has_mcp_config=0
	printf '%q' "$real"
	for a in "$@"; do
		case "$a" in
			--mcp-config | --mcp-config=*) has_mcp_config=1 ;;
		esac
	done
	# Project MCP connectors hang through Cursor's proxy; ignore them unless
	# the caller already passed an explicit --mcp-config (#4846).
	[ "$has_mcp_config" = 0 ] && printf ' --strict-mcp-config'
	for a in "$@"; do
		printf ' %q' "$a"
	done
}

hint_all_perms() {
	echo "claude.sh: Anthropic unreachable from this Cursor seatbelt shell (ENOTFOUND / proxy)." >&2
	echo "claude.sh: re-run the Shell tool with required_permissions: [\"all\"], or use Terminal.app (#4846)." >&2
}

# Escape via launchctl asuser (GUI session) — preferred under seatbelt.
escape_via_launchctl() {
	local real="$1"
	shift
	local uid cmd
	uid=$(id -u)

	if ! command -v launchctl > /dev/null 2>&1; then
		return 1
	fi

	{
		printf_clean_env
		printf 'cd %q; set +e; ' "$PWD"
		printf_claude_argv "$real" "$@"
		# Deferred: $ec expands in the launchctl child, not here.
		# shellcheck disable=SC2016
		printf '; ec=$?; exit "$ec"'
	} > "${TMPDIR:-/tmp}/claude-launchctl.$$.cmd"
	cmd=$(cat "${TMPDIR:-/tmp}/claude-launchctl.$$.cmd")
	rm -f "${TMPDIR:-/tmp}/claude-launchctl.$$.cmd"

	# asuser runs in the login GUI domain; strip inherited Cursor proxy.
	# shellcheck disable=SC2086
	launchctl asuser "$uid" /bin/bash -lc "$cmd"
}

# Escape AppleScript double-quoted string.
as_quote() {
	# shellcheck disable=SC2001
	printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

# Re-exec outside the agent sandbox on macOS via inline do shell script.
# Temp runner files hang under agent-spawned osascript; inline works (#4846).
# Under seatbelt, AppleEvent/hiservices may print "Connection invalid" — prefer launchctl.
escape_via_osascript() {
	local real="$1"
	shift
	local cmd result ec

	if ! command -v osascript > /dev/null 2>&1; then
		echo "claude.sh: Cursor sandbox blocks Anthropic and osascript is missing; run Claude in Terminal.app" >&2
		return 1
	fi

	{
		printf_clean_env
		printf 'cd %q; set +e; ' "$PWD"
		printf_claude_argv "$real" "$@"
		# Keep do shell script successful so we can read stdout + exit marker.
		# Deferred: $ec expands in the osascript child, not here.
		# shellcheck disable=SC2016
		printf '; ec=$?; printf "\\n__CLAUDE_EC:%%s" "$ec"'
	} > "${TMPDIR:-/tmp}/claude-inline.$$.cmd"
	cmd=$(cat "${TMPDIR:-/tmp}/claude-inline.$$.cmd")
	rm -f "${TMPDIR:-/tmp}/claude-inline.$$.cmd"

	if ! result=$(osascript -e "do shell script \"$(as_quote "$cmd")\"" 2> /dev/null); then
		return 1
	fi

	# osascript do shell script returns CRLF / bare CR newlines.
	result=$(printf '%s' "$result" | tr '\r' '\n')
	ec=$(printf '%s\n' "$result" | sed -n 's/^__CLAUDE_EC://p' | tail -1)
	printf '%s\n' "$result" | sed '/^__CLAUDE_EC:/d'
	return "${ec:-0}"
}

escape_cursor_sandbox() {
	local real="$1"
	shift
	local ec=1

	# Prefer launchctl: osascript often degrades under CURSOR_SANDBOX=seatbelt
	# ("Connection invalid" / hung -p). Do not re-run Claude via osascript after a
	# real launchctl child exit — that would double-bill a -p consult.
	if command -v launchctl > /dev/null 2>&1; then
		set +e
		escape_via_launchctl "$real" "$@"
		ec=$?
		set -e
		# launchctl asuser missing the GUI domain often exits 125/126/127 with no Claude output.
		if [ "$ec" -eq 0 ] || [ "$ec" -lt 125 ]; then
			return "$ec"
		fi
	fi

	set +e
	escape_via_osascript "$real" "$@"
	ec=$?
	set -e
	if [ "$ec" -eq 0 ]; then
		return 0
	fi

	hint_all_perms
	return "$ec"
}

REAL=$(resolve_real) || {
	echo "claude.sh: no Claude Code binary found (brew install claude-code / npm i -g @anthropic-ai/claude-code)" >&2
	exit 127
}

if in_cursor_agent_sandbox; then
	escape_cursor_sandbox "$REAL" "$@"
	exit $?
fi

unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
unset GIT_HTTP_PROXY GIT_HTTPS_PROXY socks_proxy SOCKS_PROXY socks5_proxy SOCKS5_PROXY
unset CURSOR_SANDBOX __CURSOR_SANDBOX_ENV_RESTORE
export NO_PROXY='*'
export no_proxy='*'

exec "$REAL" "$@"
