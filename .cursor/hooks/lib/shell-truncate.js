// #5072 Wrap Shell commands so huge stdout is head+tail+error lines, full spill to disk.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const SPILL_ROOT = process.env.PREFLIGHT_SPILL_DIR || path.join(os.tmpdir(), 'cursor-tool-logs');
const MAX_CHARS = Number(process.env.PREFLIGHT_SHELL_MAX_CHARS) || 8000;

fs.mkdirSync(SPILL_ROOT, { recursive: true });

const WRAPPER = path.join(__dirname, 'run-capped.sh');

function ensureWrapper() {
	if (fs.existsSync(WRAPPER)) return WRAPPER;
	const sh = `#!/bin/bash
# #5072 capped shell runner — spill full output, print head/errors/tail.
set -o pipefail
MAX="\${PREFLIGHT_SHELL_MAX_CHARS:-8000}"
SPILL_DIR="\${PREFLIGHT_SPILL_DIR:-/tmp/cursor-tool-logs}"
mkdir -p "$SPILL_DIR"
SPILL="$SPILL_DIR/\$(date +%s)-$$\${RANDOM}.log"
export SPILL
# Run the user command, capture combined output.
set +e
bash -lc "$*" >"$SPILL" 2>&1
EC=$?
set -e
chmod 600 "$SPILL" 2>/dev/null || true
BYTES=\$(wc -c <"$SPILL" | tr -d ' ')
LINES=\$(wc -l <"$SPILL" | tr -d ' ')
if [ "\$BYTES" -le "\$MAX" ]; then
  cat "$SPILL"
  exit \$EC
fi
echo "[truncated #5072: \${LINES} lines / \${BYTES} bytes; full log: \$SPILL]"
# Prefer error-ish lines with context, then head and tail.
grep -n -i -E 'error|fail|panic|exception|traceback|✗|⨯|ELIFECYCLE|not found' "$SPILL" 2>/dev/null | head -n 40 || true
echo "--- head ---"
head -c 2500 "$SPILL"
echo ""
echo "--- tail ---"
tail -c 2500 "$SPILL"
echo ""
exit \$EC
`;
	fs.writeFileSync(WRAPPER, sh, { mode: 0o755 });
	try {
		fs.chmodSync(WRAPPER, 0o755);
	} catch {}
	return WRAPPER;
}

/** Return updated Shell tool_input, or null if no wrap needed. */
function maybeWrap(toolName, toolInput, conversationId) {
	if (toolName !== 'Shell' && toolName !== 'shell') return null;
	const cmd = toolInput?.command;
	if (!cmd || typeof cmd !== 'string') return null;
	// Already wrapped.
	if (cmd.includes('run-capped.sh') || cmd.includes('PREFLIGHT_SHELL_MAX')) return null;
	// Tiny commands skip wrap overhead.
	if (cmd.length < 40 && !/\b(npm|test|pytest|jest|playwright|lint|build|tsc|webpack)\b/i.test(cmd)) return null;
	const wrap = ensureWrapper();
	const id = String(conversationId || 'none')
		.replace(/[^\w-]/g, '')
		.slice(0, 40);
	const spill = path.join(SPILL_ROOT, id);
	fs.mkdirSync(spill, { recursive: true });
	const escaped = cmd.replace(/'/g, `'\\''`);
	return {
		...toolInput,
		command: `PREFLIGHT_SHELL_MAX_CHARS=${MAX_CHARS} PREFLIGHT_SPILL_DIR='${spill}' '${wrap}' '${escaped}'`,
	};
}

module.exports = { maybeWrap, ensureWrapper, MAX_CHARS, SPILL_ROOT };
