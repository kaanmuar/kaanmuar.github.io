const test = require('node:test');
const assert = require('node:assert/strict');
const lease = require('../../functions/ops-lease');

/** Minimal in-memory Firestore: collection().doc().set/get + runTransaction. */
function memoryDb() {
	const docs = new Map();
	const db = {
		_docs: docs,
		collection(name) {
			return {
				doc(id) {
					const key = name + '/' + id;
					return {
						async set(data, opts) {
							const prev = docs.get(key) || {};
							docs.set(key, opts && opts.merge ? Object.assign({}, prev, data) : Object.assign({}, data));
						},
						async update(data) {
							const prev = docs.get(key) || {};
							docs.set(key, Object.assign({}, prev, data));
						},
						async get() {
							const data = docs.get(key);
							return { exists: !!data, data: () => (data ? Object.assign({}, data) : undefined) };
						},
					};
				},
			};
		},
		async runTransaction(fn) {
			const tx = {
				async get(ref) {
					return ref.get();
				},
				set(ref, data, opts) {
					return ref.set(data, opts);
				},
				update(ref, data) {
					return ref.update(data);
				},
			};
			return fn(tx);
		},
	};
	return db;
}

test('acquire increments fencingToken and clears endedAt', async () => {
	const db = memoryDb();
	const a = await lease.acquire(db, 'jarvisWatch', { now: 1_000_000, runId: 'run-a' });
	assert.equal(a.fencingToken, 1);
	assert.equal(a.runId, 'run-a');
	const snap = await db.collection('ops_runs').doc('jarvisWatch').get();
	assert.equal(snap.data().status, 'running');
	assert.equal(snap.data().endedAt, '');
});

test('LEASE_HELD while lease unexpired; takeover after expiry bumps fencing', async () => {
	const db = memoryDb();
	await lease.acquire(db, 'job', { now: 1_000_000, runId: 'r1', leaseMs: 1000 });
	await assert.rejects(
		() => lease.acquire(db, 'job', { now: 1_000_500, runId: 'r2', leaseMs: 1000 }),
		(err) => {
			assert.equal(err.code, 'LEASE_HELD');
			return true;
		}
	);
	const b = await lease.acquire(db, 'job', { now: 1_002_000, runId: 'r2', leaseMs: 1000 });
	assert.equal(b.fencingToken, 2);
	assert.equal(b.runId, 'r2');
});

test('stale release after takeover leaves new run untouched', async () => {
	const db = memoryDb();
	const a = await lease.acquire(db, 'job', { now: 1_000_000, runId: 'old', leaseMs: 1000 });
	const b = await lease.acquire(db, 'job', { now: 1_002_000, runId: 'new', leaseMs: 1000 });
	await lease.release(db, 'job', {
		runId: a.runId,
		fencingToken: a.fencingToken,
		status: 'completed',
		fields: { ok: true, note: 'stale' },
		now: 1_003_000,
	});
	const snap = await db.collection('ops_runs').doc('job').get();
	assert.equal(snap.data().runId, b.runId);
	assert.equal(snap.data().status, 'running');
	assert.notEqual(snap.data().note, 'stale');
});

test('heartbeat fencing mismatch rejects stale worker', async () => {
	const db = memoryDb();
	await lease.acquire(db, 'job', { now: 1_000_000, runId: 'r1' });
	await lease.acquire(db, 'job', { now: 1_200_000, runId: 'r2' });
	await assert.rejects(
		() => lease.heartbeat(db, 'job', { runId: 'r1', fencingToken: 1, now: 1_201_000 }),
		(err) => err.code === 'FENCING_MISMATCH'
	);
});

test('crashed status allows re-acquire (opsCrashWatch mark)', async () => {
	const db = memoryDb();
	await lease.acquire(db, 'job', { now: 1_000_000, runId: 'r1', leaseMs: 1000 });
	await db
		.collection('ops_runs')
		.doc('job')
		.set({ status: 'crashed', leaseExpiresAt: '1970-01-01T00:00:00.000Z' }, { merge: true });
	const next = await lease.acquire(db, 'job', { now: 1_010_000, runId: 'r2' });
	assert.equal(next.fencingToken, 2);
	assert.equal(next.runId, 'r2');
});
