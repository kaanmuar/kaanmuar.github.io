'use strict';
/*
 * ops_runs lease + fencing (#5277). track() callers stay the same; this module owns
 * acquire / heartbeat / release so opsCrashWatch can tell a live long job from an OOM kill.
 *
 * Crash rule (lease path): status === 'running' && leaseExpiresAt < now && !endedAt (or endedAt stale).
 * Legacy path still uses startedAt without a fresh endedAt (ops-crash-watch.js).
 */

const crypto = require('node:crypto');

// leaseMs = 3 × heartbeat so one missed beat does not lose a healthy job (#5277 Design Reviewer).
const DEFAULT_LEASE_MS = 180000;
const HEARTBEAT_MS = 60000;

const iso = (ms) => new Date(ms).toISOString();

function newRunId() {
	return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
}

/** Pure: decide whether a doc may be taken over. */
function canAcquire(doc, now) {
	if (!doc || !doc.status || doc.status !== 'running') return true;
	const exp = Date.parse(doc.leaseExpiresAt || '') || 0;
	if (!exp) return true; // legacy running without lease → allow takeover after crash window handled elsewhere
	return exp <= now;
}

/**
 * Acquire a lease on ops_runs/{job}. Increments fencingToken.
 * Returns { runId, fencingToken, startedAt, leaseExpiresAt }.
 * Throws Error LEASE_HELD if another run still holds an unexpired lease.
 */
async function acquire(db, job, opts = {}) {
	const now = opts.now != null ? opts.now : Date.now();
	const leaseMs = opts.leaseMs || DEFAULT_LEASE_MS;
	const runId = opts.runId || newRunId();
	const ref = db.collection('ops_runs').doc(job);
	const startedAt = iso(now);
	const leaseExpiresAt = iso(now + leaseMs);

	if (typeof db.runTransaction !== 'function') {
		// Test / thin stub: direct set
		const fencingToken = 1;
		const row = {
			job,
			runId,
			fencingToken,
			status: 'running',
			startedAt,
			endedAt: '',
			lastHeartbeatAt: startedAt,
			leaseExpiresAt,
		};
		await ref.set(row, { merge: true });
		return { runId, fencingToken, startedAt, leaseExpiresAt };
	}

	return db.runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		const d = snap.exists ? snap.data() || {} : {};
		if (!canAcquire(d, now)) {
			const err = new Error('LEASE_HELD:' + job);
			err.code = 'LEASE_HELD';
			throw err;
		}
		const fencingToken = (Number(d.fencingToken) || 0) + 1;
		const row = {
			job,
			runId,
			fencingToken,
			status: 'running',
			startedAt,
			endedAt: '',
			lastHeartbeatAt: startedAt,
			leaseExpiresAt,
			ok: null,
			error: '',
		};
		tx.set(ref, row, { merge: true });
		return { runId, fencingToken, startedAt, leaseExpiresAt };
	});
}

async function heartbeat(db, job, { runId, fencingToken, now, leaseMs } = {}) {
	const t = now != null ? now : Date.now();
	const ms = leaseMs || DEFAULT_LEASE_MS;
	const ref = db.collection('ops_runs').doc(job);
	const patch = {
		lastHeartbeatAt: iso(t),
		leaseExpiresAt: iso(t + ms),
	};

	if (typeof db.runTransaction !== 'function') {
		await ref.set(patch, { merge: true });
		return true;
	}

	await db.runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		const d = snap.exists ? snap.data() || {} : {};
		if (d.runId !== runId || Number(d.fencingToken) !== Number(fencingToken) || d.status !== 'running') {
			const err = new Error('FENCING_MISMATCH:' + job);
			err.code = 'FENCING_MISMATCH';
			throw err;
		}
		tx.update(ref, patch);
	});
	return true;
}

async function release(db, job, { runId, fencingToken, status, endedAt, fields, now } = {}) {
	const t = now != null ? now : Date.now();
	const at = endedAt || iso(t);
	const finalStatus = status || 'completed';
	const ref = db.collection('ops_runs').doc(job);
	const patch = Object.assign(
		{
			status: finalStatus,
			endedAt: at,
			leaseExpiresAt: at,
			lastHeartbeatAt: at,
		},
		fields || {}
	);

	if (typeof db.runTransaction !== 'function') {
		await ref.set(patch, { merge: true });
		return true;
	}

	await db.runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		const d = snap.exists ? snap.data() || {} : {};
		// Only the holder may release; a stale worker with old fencing is a no-op.
		if (d.runId === runId && Number(d.fencingToken) === Number(fencingToken)) {
			tx.set(ref, patch, { merge: true });
		}
	});
	return true;
}

/** Start an interval heartbeat; returns clear fn. Failures are logged, not thrown. */
function startHeartbeat(db, job, lease, opts = {}) {
	const every = opts.everyMs || HEARTBEAT_MS;
	const log = opts.log || console.error;
	const id = setInterval(() => {
		heartbeat(db, job, {
			runId: lease.runId,
			fencingToken: lease.fencingToken,
			leaseMs: opts.leaseMs,
		}).catch((err) => log('ops-lease heartbeat ' + job + ':', err && err.message ? err.message : err));
	}, every);
	if (typeof id.unref === 'function') id.unref();
	return () => clearInterval(id);
}

module.exports = {
	DEFAULT_LEASE_MS,
	HEARTBEAT_MS,
	newRunId,
	canAcquire,
	acquire,
	heartbeat,
	release,
	startHeartbeat,
};
