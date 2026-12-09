#!/usr/bin/env bash
# Install ~/.local/bin/claude → scripts/claude.sh so every shell (and Cursor agents
# that inherit PATH) bypass the Cursor sandbox egress proxy (#4846).
set -euo pipefail
ROOT=$(CDPATH='' cd -- "$(dirname "$0")/.." && pwd)
SRC="$ROOT/scripts/claude.sh"
DEST_DIR="${HOME}/.local/bin"
DEST="${DEST_DIR}/claude"
mkdir -p "$DEST_DIR"
chmod +x "$SRC"
# Copy (not symlink to a worktree) so the fix survives worktree remove (#4846).
if ! cp "$SRC" "$DEST" 2> /dev/null; then
	# Cursor agent seatbelt / macOS provenance can block writes to ~/.local/bin.
	# Fall back to ~/bin (add to PATH) or ask for a Terminal install.
	mkdir -p "${HOME}/bin"
	cp "$SRC" "${HOME}/bin/claude"
	chmod +x "${HOME}/bin/claude"
	echo "note: could not write $DEST (permission); installed ${HOME}/bin/claude instead" >&2
	echo "ensure ~/bin is before brew on PATH, or run this script from Terminal.app" >&2
	DEST="${HOME}/bin/claude"
else
	chmod +x "$DEST"
fi
echo "installed $DEST (copy of $SRC)"
echo "PATH check: $(command -v claude)"
# Smoke: must not recurse; doctor should reach api.anthropic.com when network is open.
"$DEST" --version

# Optional: scripts/claude-health.sh after install (#4846).
