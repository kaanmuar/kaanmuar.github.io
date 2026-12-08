#!/usr/bin/env bash
# Claude Code without Cursor's agent egress proxy (#4846).
#
# Cursor agent shells inject HTTP(S)_PROXY / ALL_PROXY → 127.0.0.1:<sandbox>.
# Claude Code then fails Hub/Anthropic MCP with ERR_PROXY_TUNNEL (doctor also
# cannot load org policy). Anthropic documents NO_PROXY="*" as a full bypass
# (https://code.claude.com/docs/en/network-config). We unset the Cursor proxy
# vars and set NO_PROXY=* so `claude` works the same in Terminal and in agent shells.
#
# Usage (repo):  scripts/claude.sh doctor | mcp list | …
# On PATH:       install via scripts/install-claude-noproxy.sh → ~/.local/bin/claude
set -euo pipefail

ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)

# Prefer a real Homebrew / npm binary — never re-enter this wrapper.
resolve_real() {
	local c p me
	me=$0
	# Homebrew / npm global first (Mach-O or short shim — not our wrapper text).
	for c in /opt/homebrew/bin/claude /usr/local/bin/claude; do
		[ -x "$c" ] || continue
		# Skip if someone replaced brew's path with our symlink.
		[ "$(basename "$(ls -l "$c" 2>/dev/null | awk '{print $NF}')")" = "claude.sh" ] && continue
		if head -c 200 "$c" 2>/dev/null | grep -q 'Claude Code without Cursor'; then
			continue
		fi
		echo "$c"
		return 0
	done
	# Fallback: first `claude` on PATH that is not this script / ~/.local/bin wrapper.
	while IFS= read -r p; do
		[ -x "$p" ] || continue
		case "$p" in
		"$me" | "$HOME/.local/bin/claude" | */scripts/claude.sh) continue ;;
		esac
		if head -c 200 "$p" 2>/dev/null | grep -q 'Claude Code without Cursor'; then
			continue
		fi
		echo "$p"
		return 0
	done < <(type -aP claude 2>/dev/null || true)
	return 1
}

REAL=$(resolve_real) || {
	echo "claude.sh: no Claude Code binary found (brew install claude-code / npm i -g @anthropic-ai/claude-code)" >&2
	exit 127
}

unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
unset GIT_HTTP_PROXY GIT_HTTPS_PROXY socks_proxy SOCKS_PROXY socks5_proxy SOCKS5_PROXY
export NO_PROXY='*'
export no_proxy='*'

exec "$REAL" "$@"
