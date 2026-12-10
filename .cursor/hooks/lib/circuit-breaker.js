// #5072 Tool-loop circuit breaker: identical tool+args (+ optional result) soft-nudge then deny.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const STATE = process.env.PREFLIGHT_STATE || path.join(os.homedir(), '.cursor', 'preflight');
const DIR = path.join(STATE, 'circuits');
const SOFT = Number(process.env.PREFLIGHT_CIRCUIT_SOFT) || 3;
const HARD = Number(process.env.PREFLIGHT_CIRCUIT_HARD) || 5;
const POLL_RE = /\b(gh run view|gh run watch|git status|git diff --stat|ps aux|sleep )\b/i;

fs.mkdirSync(DIR, { recursive: true });

function fileFor(id) {
	return path.join(
		DIR,
		`${String(id || 'none')
			.replace(/[^\w-]/g, '')
			.slice(0, 80)}.json`
	);
}

function load(id) {
	try {
		return JSON.parse(fs.readFileSync(fileFor(id), 'utf8'));
	} catch {
		return { sig: '', count: 0, nudged: false, at: 0 };
	}
}

function save(id, row) {
	fs.writeFileSync(fileFor(id), JSON.stringify(row));
}

function stable(obj) {
	if (obj == null) return '';
	if (typeof obj === 'string') return obj;
	try {
		return JSON.stringify(obj, Object.keys(obj).sort());
	} catch {
		return String(obj);
	}
}

function signature(toolName, toolInput) {
	const name = String(toolName || '');
	let key = '';
	if (name === 'Shell' || name === 'shell') {
		key = String(toolInput?.command || toolInput?.cmd || '')
			.replace(/\s+/g, ' ')
			.trim();
	} else if (name === 'Read' || name === 'read_file') {
		key = `${toolInput?.path || toolInput?.file_path || ''}:${toolInput?.offset || ''}:${toolInput?.limit || ''}`;
	} else {
		key = stable(toolInput);
	}
	return crypto.createHash('sha1').update(`${name}|${key}`).digest('hex').slice(0, 16);
}

function isPoll(toolName, toolInput) {
	const cmd = String(toolInput?.command || '');
	return (toolName === 'Shell' || toolName === 'shell') && POLL_RE.test(cmd);
}

/**
 * @returns {{ permission: 'allow'|'deny', agent_message?: string, user_message?: string, updated_input?: object } | null}
 * null means no intervention.
 */
function check(conversationId, toolName, toolInput) {
	if (isPoll(toolName, toolInput)) return null; // polling gets a higher free pass
	const id = conversationId || 'none';
	const sig = signature(toolName, toolInput);
	const row = load(id);
	if (sig === row.sig) row.count += 1;
	else {
		row.sig = sig;
		row.count = 1;
		row.nudged = false;
	}
	row.at = Date.now();
	save(id, row);

	if (row.count >= HARD) {
		return {
			permission: 'deny',
			user_message: `Tool-loop circuit breaker (#5072): ${toolName} repeated ${row.count}× with the same args.`,
			agent_message:
				`CIRCUIT_BREAKER: identical ${toolName} call repeated ${row.count} times. Stop looping. ` +
				`State a root-cause hypothesis, change the approach, or ask Carlos. Do not retry the same call.`,
		};
	}
	if (row.count >= SOFT && !row.nudged) {
		row.nudged = true;
		save(id, row);
		// Cannot inject additional_context from preToolUse; deny with guidance would be too harsh at soft.
		// Soft: allow but rewrite Shell to echo a warning first when possible.
		if ((toolName === 'Shell' || toolName === 'shell') && toolInput?.command) {
			return {
				permission: 'allow',
				updated_input: {
					...toolInput,
					command: `echo "CIRCUIT_NUDGE(#5072): same Shell args ${row.count}× — change approach if stuck" >&2; ${toolInput.command}`,
				},
			};
		}
		return {
			permission: 'allow',
			agent_message: `CIRCUIT_NUDGE(#5072): ${toolName} repeated ${row.count}× with identical args. Change strategy before hard deny at ${HARD}.`,
		};
	}
	return null;
}

function reset(conversationId) {
	try {
		fs.unlinkSync(fileFor(conversationId));
	} catch {}
}

module.exports = { check, reset, signature, SOFT, HARD };
