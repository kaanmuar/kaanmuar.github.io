#!/usr/bin/env bash
# #5072 Install auto-handoff libs into ~/.cursor/hooks and patch live CursorQuota bridge.
# Carlos (macOS) and Juan (Windows): run from a checkout of this repo after pull.
#   bash scripts/install-token-hooks.sh
# Requires: node + python3 on PATH. Repo project hooks apply automatically in this workspace;
# this script installs the *global* sticky/circuit pieces + optional live bridge patch.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${CURSOR_HOOKS_DIR:-$HOME/.cursor/hooks}"
if [[ "$(uname -s)" == MINGW* || "$(uname -s)" == MSYS* || "$(uname -s)" == CYGWIN* || -n "${WINDIR:-}" ]]; then
  # Git-Bash / Windows: AgentStores path differs; bridge patch is best-effort.
  BRIDGE="${CURSORQUOTA_BRIDGE:-$HOME/AppData/Roaming/Cursor/AgentStores}"
  echo "Windows install: copying hooks to $DEST (bridge patch skipped unless CURSORQUOTA_BRIDGE points at bridge/)."
else
  BRIDGE="${CURSORQUOTA_BRIDGE:-$HOME/Library/Application Support/Cursor/AgentStores/cursor_agent_stores/u452212433/files/cursor-usage/quota-app/bridge}"
fi

mkdir -p "$DEST/lib" "$HOME/.cursor/commands"
cp -R "$ROOT/.cursor/hooks/lib/." "$DEST/lib/"
cp "$ROOT/.cursor/hooks/tool-guard.js" "$DEST/tool-guard.js"
chmod +x "$DEST/lib/run-capped.sh" 2>/dev/null || true
chmod +x "$ROOT/.cursor/hooks/lib/run-capped.sh" 2>/dev/null || true
# Slash-command pills above the composer (0-force, 1-cb-once, …) — closest to Push/Merge chips.
# Cursor shows the first body line as the menu description (YAML description is ignored).
if [[ -d "$ROOT/.cursor/commands" ]]; then
  mkdir -p "$HOME/.cursor/commands"
  rm -f "$HOME/.cursor/commands"/{force,cb-once,cb-reset,handoff-status}.md
  cp -R "$ROOT/.cursor/commands/." "$HOME/.cursor/commands/"
  echo "installed slash commands into ~/.cursor/commands (type / — 0-force / 1-cb-once sort first)"
fi

# Wire preToolUse into global hooks.json if missing.
python3 - <<'PY'
import json, os
from pathlib import Path
p = Path.home() / ".cursor" / "hooks.json"
data = json.loads(p.read_text()) if p.exists() else {"version": 1, "hooks": {}}
hooks = data.setdefault("hooks", {})
cmd = "node ./hooks/tool-guard.js"
entries = hooks.setdefault("preToolUse", [])
if not any(e.get("command") == cmd for e in entries):
    entries.append({"command": cmd, "timeout": 5})
    p.write_text(json.dumps(data, indent=2) + "\n")
    print("added preToolUse to ~/.cursor/hooks.json")
else:
    print("preToolUse already present")
PY

# Patch token-preflight to require auto-handoff when available.
TP="$DEST/token-preflight.js"
if [[ -f "$TP" ]] && ! grep -q 'auto-handoff' "$TP"; then
  echo "NOTE: manually sync token-preflight.js with repo preflight auto-handoff (#5072) if global sticky gate is needed."
fi

# Ensure bridge archiveSession exists (mac live AgentStores path; optional on Juan's PC)
AH="$BRIDGE/agent-host.mjs"
if [[ -f "$AH" ]] && ! grep -q 'archiveSession' "$AH"; then
  python3 - <<PY
from pathlib import Path
p = Path(r"""$AH""")
t = p.read_text()
needle = '''export async function setTitle(sessionId, title) {
  await unary("SetSessionTitle", encode([[1, "string", sessionId], [2, "string", title]]));
}'''
insert = needle + '''

/** Archive (or un-archive) a local Glass chat. Daemon RPC SetSessionArchived (#5072). */
export async function archiveSession(sessionId, archived = true) {
  await unary("SetSessionArchived", encode([[1, "string", sessionId], [2, "bool", !!archived]]));
  return { id: sessionId, archived: !!archived };
}
'''
if needle in t and 'archiveSession' not in t:
    p.write_text(t.replace(needle, insert))
    print('patched agent-host.mjs archiveSession')
else:
    print('agent-host.mjs already patched or unexpected shape')
PY
fi

# Ensure /api/handoff + /archive routes via sidecar patch file applied into server.mjs once
PATCH="$ROOT/scripts/patches/cursor-quota-handoff-route.mjs"
if [[ -f "$BRIDGE/server.mjs" && -f "$PATCH" ]]; then
  node "$PATCH" "$BRIDGE/server.mjs"
fi

echo "Installed #5072 token hooks into $DEST"
echo "Restart Cursor (and CursorQuota bridge on the Mac) to pick up hook/bridge changes."
echo "Escapes: force:  |  cb:once  |  cb reset  |  quota"
echo "Juan: pull this branch/main after merge, run this script once, open the repo so project hooks load (#2115)."
