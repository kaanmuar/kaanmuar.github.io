'use strict';
/*
 * Approvals lifecycle (#5278): content-hash dedupe, stale@48h (never delete),
 * batch decide + reason. Used by jarvis_proposals marks, jarvis_actions waiting,
 * and jarvis_countdowns waiting. Design: Gemini + Claude AGREE (Wave 2).
 */

const crypto = require('node:crypto');

const STALE_MS = 48 * 60 * 60 * 1000;
const DECISIONS = new Set(['approve', 'reject', 'dismiss', 'done', 'cancel']);

function canonical(value) {
	if (value === null || value === undefined) return null;
	if (Array.isArray(value)) return value.map(canonical);
	if (typeof value === 'object') {
		const out = {};
		for (const k of Object.keys(value).sort()) {
			if (
				[
					'id',
					'at',
					'createdAt',
					'updatedAt',
					'expiresAt',
					'staleAt',
					'markedStaleAt',
					'traceId',
					'requestId',
					'score',
					'confidence',
				].includes(k)
			)
				continue;
			out[k] = canonical(value[k]);
		}
		return out;
	}
	if (typeof value === 'string') return value.replace(/\s+/g, ' ').trim();
	return value;
}

function contentHash(parts) {
	const body = JSON.stringify(canonical(parts));
	return crypto.createHash('sha256').update(body).digest('hex').slice(0, 40);
}

function isStale(row, now, staleMs = STALE_MS) {
	if (!row) return false;
	if (row.status === 'stale') return true;
	if (['done', 'dismissed', 'approved', 'rejected', 'cancelled', 'failed'].includes(row.status)) return false;
	const start = Date.parse(row.at || row.createdAt || row.startedAt || '') || 0;
	if (!start) return false;
	return now - start >= staleMs;
}

/** Pure: mark row stale fields; never deletes. */
function markStaleFields(row, now) {
	const at = new Date(now).toISOString();
	return Object.assign({}, row, {
		status: 'stale',
		markedStaleAt: at,
		staleAt: row.staleAt || at,
	});
}

/**
 * Batch decide validation + per-item plan.
 * items: [{ id, action, reason, contentHash?, reconfirm? }]
 * Returns { batchId, results, errors } without writing.
 */
function planBatch(items, { existing = {}, clientTxId, now } = {}) {
	const tx = String(clientTxId || '').trim() || 'anon:' + String(now || 0);
	const batchId = 'batch_' + crypto.createHash('sha256').update(tx).digest('hex').slice(0, 16);
	const results = [];
	const errors = [];
	const seen = new Set();
	const list = Array.isArray(items) ? items.slice(0, 50) : [];
	for (const raw of list) {
		const id = String((raw && raw.id) || (raw && raw.key) || '').slice(0, 140);
		const action = String((raw && raw.action) || '').toLowerCase();
		const reason = String((raw && raw.reason) || '')
			.replace(/\s+/g, ' ')
			.trim()
			.slice(0, 400);
		if (!id) {
			errors.push({ id: '', error: 'missing_id' });
			continue;
		}
		if (seen.has(id)) {
			errors.push({ id, error: 'duplicate_id' });
			continue;
		}
		seen.add(id);
		if (!DECISIONS.has(action)) {
			errors.push({ id, error: 'bad_action' });
			continue;
		}
		if (!reason) {
			errors.push({ id, error: 'reason_required' });
			continue;
		}
		const row = existing[id];
		if (!row) {
			errors.push({ id, error: 'not_found' });
			continue;
		}
		if (raw.contentHash && row.contentHash && raw.contentHash !== row.contentHash) {
			errors.push({ id, error: 'hash_mismatch' });
			continue;
		}
		if (row.status === 'stale' && !raw.reconfirm) {
			errors.push({ id, error: 'stale_needs_reconfirm' });
			continue;
		}
		if (['done', 'dismissed', 'approved', 'rejected', 'cancelled'].includes(row.status) && row.status !== 'stale') {
			errors.push({ id, error: 'already_decided' });
			continue;
		}
		results.push({
			id,
			action,
			reason,
			batchId,
			status:
				action === 'approve' || action === 'done'
					? action === 'approve'
						? 'approved'
						: 'done'
					: action === 'reject'
						? 'rejected'
						: action === 'cancel'
							? 'cancelled'
							: 'dismissed',
		});
	}
	return { batchId, results, errors, clientTxId: clientTxId || null };
}

/** Apply plan results onto a memory/Firestore-like store.set(id, patch). */
async function applyBatch(store, plan, { by, now } = {}) {
	const at = new Date(now != null ? now : Date.now()).toISOString();
	const out = [];
	for (const r of plan.results || []) {
		const patch = {
			status: r.status,
			decision: r.action,
			decisionReason: r.reason,
			decidedBy: String(by || 'Carlos').slice(0, 120),
			decidedAt: at,
			batchId: r.batchId,
		};
		await store.set(r.id, patch);
		out.push(Object.assign({ id: r.id, updatedAt: at }, patch));
	}
	return out;
}

function memoryStore(seed) {
	const rows = new Map(Object.entries(seed || {}));
	return {
		rows,
		async get(id) {
			return rows.has(id) ? Object.assign({}, rows.get(id)) : null;
		},
		async set(id, patch) {
			rows.set(id, Object.assign({}, rows.get(id) || {}, patch));
		},
	};
}

/** Sweep: rows still open past staleMs → mark stale (no delete). */
function staleSweep(rows, now, staleMs = STALE_MS) {
	const changed = [];
	for (const row of rows || []) {
		if (!row || !isStale(row, now, staleMs)) continue;
		if (row.status === 'stale') continue;
		if (['done', 'dismissed', 'approved', 'rejected', 'cancelled', 'failed'].includes(row.status)) continue;
		changed.push(markStaleFields(row, now));
	}
	return changed;
}

module.exports = {
	STALE_MS,
	DECISIONS,
	canonical,
	contentHash,
	isStale,
	markStaleFields,
	planBatch,
	applyBatch,
	memoryStore,
	staleSweep,
};
