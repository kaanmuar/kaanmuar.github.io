'use strict';
/*
 * Alert fingerprint + cooldown (#5284). Fingerprint dedupes one crashed execution;
 * jobCooldownKey ("crash:"+job) caps push storms when a job keeps dying.
 */

const crypto = require('node:crypto');

const DEFAULT_COOLDOWN_MS = 60 * 60000;

function fingerprint(parts) {
	const basis = (Array.isArray(parts) ? parts : [parts]).map((p) => String(p == null ? '' : p)).join(':');
	return crypto.createHash('sha256').update(basis).digest('hex').slice(0, 32);
}

function crashFingerprint(job, runId, fencingToken) {
	return fingerprint(['crash', job, runId || '', fencingToken == null ? '' : fencingToken]);
}

function jobCooldownKey(kind, job) {
	return String(kind || 'crash') + ':' + String(job || '');
}

/**
 * Pure decision: given stored rows for fingerprint and job cooldown, should we push?
 * store rows: { lastSentAt: ISO, occurrenceCount?: number }
 */
function decide(fpRow, jobRow, now, cooldownMs = DEFAULT_COOLDOWN_MS) {
	const lastJob = Date.parse((jobRow && jobRow.lastSentAt) || '') || 0;
	const lastFp = Date.parse((fpRow && fpRow.lastSentAt) || '') || 0;
	const jobBlocked = lastJob && now - lastJob < cooldownMs;
	const fpBlocked = lastFp && now - lastFp < cooldownMs;
	const send = !jobBlocked && !fpBlocked;
	const occurrenceCount = (Number((fpRow && fpRow.occurrenceCount) || 0) || 0) + 1;
	return {
		send,
		occurrenceCount,
		reason: send ? 'send' : jobBlocked ? 'job_cooldown' : 'fingerprint_cooldown',
	};
}

/** Apply decide + write updates via store.get/set (tests) or Firestore collection ops_alerts. */
async function gate(store, { fingerprint: fp, jobKey, kind, job, runId, fencingToken, why, now, cooldownMs }) {
	const t = now != null ? now : Date.now();
	const ms = cooldownMs || DEFAULT_COOLDOWN_MS;
	const fpRow = await store.get(fp);
	const jobRow = await store.get(jobKey);
	const out = decide(fpRow, jobRow, t, ms);
	const at = new Date(t).toISOString();
	await store.set(fp, {
		fingerprint: fp,
		kind: kind || 'crash',
		job: job || '',
		runId: runId || '',
		fencingToken: fencingToken == null ? null : fencingToken,
		why: String(why || '').slice(0, 200),
		lastSeenAt: at,
		occurrenceCount: out.occurrenceCount,
		lastSentAt: out.send ? at : (fpRow && fpRow.lastSentAt) || '',
		firstSeenAt: (fpRow && fpRow.firstSeenAt) || at,
	});
	if (out.send) {
		await store.set(jobKey, {
			key: jobKey,
			kind: kind || 'crash',
			job: job || '',
			lastSentAt: at,
			occurrenceCount: (Number((jobRow && jobRow.occurrenceCount) || 0) || 0) + 1,
		});
	} else {
		await store.set(
			jobKey,
			Object.assign({}, jobRow || { key: jobKey, job: job || '' }, {
				lastSeenAt: at,
				suppressed: (Number((jobRow && jobRow.suppressed) || 0) || 0) + 1,
			})
		);
	}
	return out;
}

function memoryStore() {
	const rows = new Map();
	return {
		rows,
		async get(id) {
			return rows.has(id) ? Object.assign({}, rows.get(id)) : null;
		},
		async set(id, row) {
			rows.set(id, Object.assign({}, row));
		},
	};
}

function firestoreStore(db, collection) {
	const name = collection || 'ops_alerts';
	return {
		async get(id) {
			const snap = await db.collection(name).doc(id).get();
			return snap.exists ? snap.data() : null;
		},
		async set(id, row) {
			await db.collection(name).doc(id).set(row, { merge: true });
		},
	};
}

module.exports = {
	DEFAULT_COOLDOWN_MS,
	fingerprint,
	crashFingerprint,
	jobCooldownKey,
	decide,
	gate,
	memoryStore,
	firestoreStore,
};
