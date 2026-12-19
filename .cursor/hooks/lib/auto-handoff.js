// #5072 Auto handoff: rich note → CursorQuota bridge new chat → sticky block on old chat.
// Only sticky-blocks after a confirmed successor id. Fail-open if the bridge is down.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const http = require('http');

const HOME = os.homedir();
const STATE = process.env.PREFLIGHT_STATE || path.join(HOME, '.cursor', 'preflight');
const HANDOFF_DIR = path.join(STATE, 'handoffs');
const BRIDGE_JSON = path.join(HOME, 'Library/Application Support/CursorQuota/bridge.json');
const MAP_FILE = path.join(STATE, 'handoff-map.json');
const THRESHOLD = Number(process.env.PREFLIGHT_HANDOFF_BYTES) || 180000;
const FORCE_RE = /^\s*force:\s*/i;
/** True if prompt is/contains a force: escape (slash commands put a description line above it). */
function hasForce(prompt) {
	const lines = String(prompt || '')
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean);
	return lines.some((l) => FORCE_RE.test(l) || /^force:$/i.test(l));
}
function stripForce(prompt) {
	return String(prompt || '')
		.split(/\r?\n/)
		.filter((l) => !FORCE_RE.test(l.trim()) && !/^force:$/i.test(l.trim()))
		.join('\n')
		.replace(/^\s*Stay in this chat despite sticky handoff[^\n]*\n?/i, '')
		.trim();
}
const SECRET_RE = /(?:api[_-]?key|token|secret|password|authorization|bearer)\s*[:=]\s*['"]?[^\s'"]{8,}/gi;

fs.mkdirSync(HANDOFF_DIR, { recursive: true });

function readJson(p, fallback) {
	try {
		return JSON.parse(fs.readFileSync(p, 'utf8'));
	} catch {
		return fallback;
	}
}

function writeJson(p, v) {
	fs.writeFileSync(p, JSON.stringify(v, null, 0));
}

function redact(text) {
	return String(text || '')
		.replace(SECRET_RE, '[redacted]')
		.replace(/cursor-safe-storage:[^\s]+/gi, '[redacted-storage]')
		.replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[redacted-google]')
		.replace(/\bghp_[0-9A-Za-z]{20,}\b/g, '[redacted-gh]')
		.replace(/\bsk-[0-9A-Za-z]{20,}\b/g, '[redacted-sk]');
}

function bridgeConfig() {
	const cfg = readJson(BRIDGE_JSON, null);
	if (!cfg?.token) return null;
	return { token: cfg.token, port: cfg.port || 8787, host: '127.0.0.1' };
}

function bridgeRequest(method, urlPath, body, timeoutMs = 4000) {
	const cfg = bridgeConfig();
	if (!cfg) return Promise.reject(new Error('bridge_unconfigured'));
	const payload = body == null ? null : JSON.stringify(body);
	return new Promise((resolve, reject) => {
		const req = http.request(
			{
				host: cfg.host,
				port: cfg.port,
				path: urlPath,
				method,
				headers: {
					Authorization: `Bearer ${cfg.token}`,
					'Content-Type': 'application/json',
					...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
				},
				timeout: timeoutMs,
			},
			(res) => {
				const chunks = [];
				res.on('data', (c) => chunks.push(c));
				res.on('end', () => {
					const raw = Buffer.concat(chunks).toString('utf8');
					let data = null;
					try {
						data = raw ? JSON.parse(raw) : null;
					} catch {
						data = { raw };
					}
					if (res.statusCode >= 400) {
						const err = new Error(data?.error || `bridge_${res.statusCode}`);
						err.status = res.statusCode;
						err.data = data;
						return reject(err);
					}
					resolve(data);
				});
			}
		);
		req.on('timeout', () => {
			req.destroy();
			reject(new Error('bridge_timeout'));
		});
		req.on('error', reject);
		if (payload) req.write(payload);
		req.end();
	});
}

function mapGet(sourceId) {
	const map = readJson(MAP_FILE, {});
	return map[sourceId] || null;
}

function mapSet(sourceId, row) {
	const map = readJson(MAP_FILE, {});
	map[sourceId] = { ...map[sourceId], ...row, at: Date.now() };
	writeJson(MAP_FILE, map);
}

function extractMeta(transcriptPath, cwd) {
	let text = '';
	try {
		const st = fs.statSync(transcriptPath);
		const fd = fs.openSync(transcriptPath, 'r');
		const size = Math.min(st.size, 120000);
		const buf = Buffer.alloc(size);
		fs.readSync(fd, buf, 0, size, Math.max(0, st.size - size));
		fs.closeSync(fd);
		text = buf.toString('utf8');
	} catch {
		text = '';
	}
	const count = (re) => {
		const m = {};
		for (const x of text.matchAll(re)) m[x[1]] = (m[x[1]] || 0) + 1;
		return Object.entries(m)
			.sort((a, b) => b[1] - a[1])
			.map((e) => e[0]);
	};
	const branch =
		count(/\b((?:feat|fix|chore|design)\/\d+[\w.-]*)/g)[0] ||
		(() => {
			try {
				return require('child_process')
					.execFileSync('git', ['branch', '--show-current'], { cwd, encoding: 'utf8', timeout: 2000 })
					.trim();
			} catch {
				return '';
			}
		})();
	const colour = /^(\d)\1\1$|^(\d)\2\2\2\2\2$/;
	const tickets = [
		...new Set(
			[branch.match(/\/(\d+)/)?.[1], ...count(/(?:^|[\s(\[])#(\d{3,5})\b/gm).filter((n) => !colour.test(n))].filter(
				Boolean
			)
		),
	].slice(0, 5);
	const prs = count(/kaanmuar\.github\.io\/pull\/(\d+)/g).slice(0, 3);
	const files = count(
		/(?:^|[\s`"'(])((?:[\w.-]+\/)+[\w.-]+\.(?:js|ts|tsx|mjs|css|html|mdc|kt|py|sh|yml))(?:\b|$)/gm
	).slice(0, 12);
	let dirty = '';
	try {
		dirty = require('child_process')
			.execFileSync('git', ['status', '-sb', '--untracked-files=no'], { cwd, encoding: 'utf8', timeout: 3000 })
			.trim()
			.split('\n')
			.slice(0, 20)
			.join('\n');
	} catch {}
	return { branch, tickets, prs, files, dirty: redact(dirty) };
}

function writeHandoffFile(sourceId, input, meta) {
	const cwd = (input.workspace_roots && input.workspace_roots[0]) || process.cwd();
	const bytes = (() => {
		try {
			return fs.statSync(input.transcript_path).size;
		} catch {
			return 0;
		}
	})();
	const ticket = meta.tickets[0] || '?';
	const body = [
		`# Handoff from chat \`${sourceId}\` (#5072)`,
		'',
		`Continue ticket #${ticket} in this new chat. Do not re-explore the whole repo; use the pack and paths below.`,
		'',
		`## Context`,
		`- Source chat: \`${sourceId}\``,
		`- Cwd / worktree: \`${cwd}\``,
		meta.branch && `- Branch: \`${meta.branch}\``,
		meta.prs.length && `- PRs: ${meta.prs.map((n) => `#${n}`).join(', ')}`,
		meta.tickets.length > 1 &&
			`- Also: ${meta.tickets
				.slice(1)
				.map((n) => `#${n}`)
				.join(', ')}`,
		`- Transcript size at handoff: ${Math.round(bytes / 1000)} KB`,
		'',
		`## Likely files`,
		...(meta.files.length ? meta.files.map((f) => `- \`${f}\``) : ['- (none extracted)']),
		'',
		`## Git status (redacted)`,
		'```',
		meta.dirty || '(clean or unavailable)',
		'```',
		'',
		`## Next`,
		`1. Confirm branch with \`git branch --show-current\`.`,
		`2. Read the named files only; use an explore subagent if you must search.`,
		`3. Finish the ticket, then PR / \`scripts/ticket.sh log end ${ticket}\`.`,
		`4. Do not reopen the archived source chat unless Carlos says \`force:\`.`,
		'',
	]
		.filter((line) => line !== false && line != null && line !== '')
		.join('\n');
	const filePath = path.join(HANDOFF_DIR, `${sourceId}.md`);
	fs.writeFileSync(filePath, body, { mode: 0o600 });
	try {
		fs.chmodSync(filePath, 0o600);
	} catch {}
	// Optional gitignored mirror for @-mentions inside the worktree.
	try {
		const mirrorDir = path.join(cwd, '.cursor', 'handoffs');
		fs.mkdirSync(mirrorDir, { recursive: true });
		fs.writeFileSync(path.join(mirrorDir, `${sourceId}.md`), body, { mode: 0o600 });
	} catch {}
	return { filePath, body, ticket, cwd };
}

function continuePrompt(handoff) {
	return [
		`Auto-handoff (#5072): continue ticket #${handoff.ticket} from a fresh chat.`,
		`Worktree: ${handoff.cwd}`,
		`Handoff file: ${handoff.filePath}`,
		'',
		handoff.body,
		'',
		'Start by confirming the branch and picking up the next unfinished step. Keep tool output small.',
	].join('\n');
}

async function focusAndForward(successorId, pendingPrompt) {
	const notes = [];
	try {
		await bridgeRequest('POST', `/api/chats/${successorId}/open`, {});
		notes.push('Focused the successor chat on this Mac.');
	} catch (e) {
		notes.push(`Could not auto-focus (${e.message}). Open chat \`${successorId}\` in the Agents sidebar.`);
	}
	const pending = String(pendingPrompt || '').trim();
	if (pending && !/^(force:|cb:once|handoff)\b/i.test(pending) && pending.length > 2) {
		try {
			await bridgeRequest('POST', `/api/chats/${successorId}/send`, {
				text: `Pending request forwarded from the handed-off chat:\n\n${pending}`,
			});
			notes.push('Forwarded your pending request into that chat (it will run there).');
		} catch (e) {
			notes.push(`Could not forward your request (${e.message}). Paste it into the new chat.`);
		}
	}
	return notes;
}

function openHints(successorId, handoffPath) {
	const cfg = bridgeConfig();
	const lines = [
		`Successor chat id: \`${successorId}\``,
		handoffPath && `Handoff note: \`${handoffPath}\``,
		'Open it: Agents sidebar (newest chat), or CursorQuota phone → that chat, or:',
	];
	if (cfg) {
		lines.push(
			`\`curl -sS -X POST -H "Authorization: Bearer $CURSORQUOTA_TOKEN" http://127.0.0.1:${cfg.port}/api/chats/${successorId}/open\``
		);
	}
	return lines.filter(Boolean).join('\n');
}

/**
 * @returns {{ action: 'allow'|'block'|'handoff', message?: string, successorId?: string, force?: boolean }}
 */
async function maybeHandoff(input, convState, saveConv) {
	const id = input.conversation_id || 'none';
	const prompt = String(input.prompt || '');
	const force = hasForce(prompt);
	const stripped = force ? stripForce(prompt) : prompt;

	const existing =
		mapGet(id) ||
		(convState.successorId ? { successorId: convState.successorId, handoffPath: convState.handoffPath } : null);

	if (existing?.successorId && !force) {
		const notes = await focusAndForward(existing.successorId, stripped);
		return {
			action: 'block',
			successorId: existing.successorId,
			message:
				`This chat already handed off (#5072).\n` +
				openHints(existing.successorId, existing.handoffPath) +
				`\n` +
				notes.join('\n') +
				`\n\`force:\` keeps working here instead.`,
		};
	}

	// Explicit override: stay in this chat; never spawn another successor on force.
	if (force) return { action: 'allow', force: true, stripped };

	let bytes = 0;
	try {
		bytes = fs.statSync(input.transcript_path).size;
	} catch {}
	if (bytes <= THRESHOLD) {
		return { action: 'allow', force: false, stripped };
	}

	const cwd = (input.workspace_roots && input.workspace_roots[0]) || process.cwd();
	const meta = extractMeta(input.transcript_path, cwd);
	const handoff = writeHandoffFile(id, input, meta);
	convState.handoff = handoff.body.slice(0, 2000);
	convState.handoffPath = handoff.filePath;
	convState.handoffShown = true;
	saveConv(id, convState);

	try {
		const mapped = mapGet(id);
		if (mapped?.successorId) {
			const notes = await focusAndForward(mapped.successorId, stripped);
			return {
				action: 'block',
				successorId: mapped.successorId,
				message:
					`Handoff already open.\n` +
					openHints(mapped.successorId, mapped.handoffPath || handoff.filePath) +
					`\n` +
					notes.join('\n'),
			};
		}
		// Seed successor with handoff; forward the user's actual request as a second turn when present.
		const seed =
			stripped.trim().length > 2
				? `${continuePrompt(handoff)}\n\n---\nUser's request that triggered this handoff:\n${stripped}`
				: continuePrompt(handoff);
		const created = await bridgeRequest('POST', '/api/handoff', {
			sourceChatId: id,
			project: cwd,
			text: seed,
			mode: 'Agent',
			archiveSourceAfterMs: 45000,
		});
		const successorId = created?.id || created?.successorId;
		if (!successorId) throw new Error('bridge_no_id');
		mapSet(id, { successorId, handoffPath: handoff.filePath, ticket: handoff.ticket, cwd });
		convState.successorId = successorId;
		saveConv(id, convState);
		try {
			await bridgeRequest('POST', `/api/chats/${successorId}/open`, {});
		} catch {}
		return {
			action: 'handoff',
			successorId,
			message:
				`Past half-context (~${Math.round(bytes / 2000)}k tokens). Opened a new chat with the handoff` +
				(stripped.trim().length > 2 ? ' and your request' : '') +
				`.\n` +
				openHints(successorId, handoff.filePath) +
				`\nThis chat will archive shortly. \`force:\` keeps working here.`,
		};
	} catch (err) {
		// Fail-open: do not sticky-block without a successor.
		return {
			action: 'allow',
			force,
			stripped,
			message: `Auto-handoff could not reach CursorQuota bridge (${err.message}). Continuing here; handoff saved at ${handoff.filePath}`,
		};
	}
}

module.exports = {
	THRESHOLD,
	FORCE_RE,
	maybeHandoff,
	hasForce,
	stripForce,
	redact,
	writeHandoffFile,
	mapGet,
	mapSet,
	bridgeRequest,
	bridgeConfig,
	HANDOFF_DIR,
};
