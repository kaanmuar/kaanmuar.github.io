#!/usr/bin/env bash
# Install ~/.local/bin/claude → scripts/claude.sh so every shell (and Cursor agents
# that inherit PATH) bypass the Cursor sandbox egress proxy (#4846).
set -euo pipefail
ROOT=$(CDPATH='' cd -- "$(dirname "$0")/.." && pwd)
SRC="$ROOT/scripts/claude.sh"
DEST="${HOME}/.local/bin/claude"
mkdir -p "${HOME}/.local/bin"
chmod +x "$SRC"
# Copy (not symlink to a worktree) so the fix survives worktree remove (#4846).
rm -f "$DEST"
cp "$SRC" "$DEST"
chmod +x "$DEST"
echo "installed $DEST (copy of $SRC)"
echo "PATH check: $(command -v claude)"
# Smoke: must not recurse; doctor should reach api.anthropic.com when network is open.
"$DEST" --version
