#!/bin/bash
# #5072 capped shell runner — spill full output, print head/errors/tail.
set -o pipefail
MAX="${PREFLIGHT_SHELL_MAX_CHARS:-8000}"
SPILL_DIR="${PREFLIGHT_SPILL_DIR:-/tmp/cursor-tool-logs}"
mkdir -p "$SPILL_DIR"
SPILL="$SPILL_DIR/$(date +%s)-$$${RANDOM}.log"
export SPILL
# Run the user command, capture combined output.
set +e
bash -lc "$*" >"$SPILL" 2>&1
EC=$?
set -e
chmod 600 "$SPILL" 2>/dev/null || true
BYTES=$(wc -c <"$SPILL" | tr -d ' ')
LINES=$(wc -l <"$SPILL" | tr -d ' ')
if [ "$BYTES" -le "$MAX" ]; then
  cat "$SPILL"
  exit $EC
fi
echo "[truncated #5072: ${LINES} lines / ${BYTES} bytes; full log: $SPILL]"
# Prefer error-ish lines with context, then head and tail.
grep -n -i -E 'error|fail|panic|exception|traceback|✗|⨯|ELIFECYCLE|not found' "$SPILL" 2>/dev/null | head -n 40 || true
echo "--- head ---"
head -c 2500 "$SPILL"
echo ""
echo "--- tail ---"
tail -c 2500 "$SPILL"
echo ""
exit $EC
