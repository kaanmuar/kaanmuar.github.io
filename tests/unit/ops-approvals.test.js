const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../../functions/ops-approvals');

const NOW = Date.parse('2026-12-14T16:00:00Z');

test('contentHash ignores volatile fields and is stable', () => {
	const a = A.contentHash({ kind: 'proposal', actionType: 'run', target: 'x', at: 't1', id: '1' });
	const b = A.contentHash({ kind: 'proposal', actionType: 'run', target: 'x', at: 't2', id: '2' });
	const c = A.contentHash({ kind: 'proposal', actionType: 'run', target: 'y' });
	assert.equal(a, b);
	assert.notEqual(a, c);
});

test('staleSweep marks open rows past 48h without deleting', () => {
	const rows = [
		{ key: 'a', status: 'waiting', at: '2026-12-10T00:00:00.000Z', title: 'old' },
		{ key: 'b', status: 'waiting', at: '2026-12-14T15:00:00.000Z', title: 'fresh' },
		{ key: 'c', status: 'done', at: '2026-12-01T00:00:00.000Z', title: 'done' },
	];
	const changed = A.staleSweep(rows, NOW);
	assert.equal(changed.length, 1);
	assert.equal(changed[0].key, 'a');
	assert.equal(changed[0].status, 'stale');
	assert.ok(changed[0].markedStaleAt);
	assert.equal(rows.length, 3);
});

test('planBatch requires reason; stale needs reconfirm; hash mismatch errors', () => {
	const existing = {
		p1: { status: 'waiting', contentHash: 'abc' },
		p2: { status: 'stale', contentHash: 'def' },
		p4: { status: 'waiting', contentHash: 'abc' },
	};
	const plan = A.planBatch(
		[
			{ id: 'p1', action: 'approve', reason: 'ok', contentHash: 'abc' },
			{ id: 'p2', action: 'approve', reason: 'ok' },
			{ id: 'p4', action: 'approve', reason: 'ok', contentHash: 'zzz' },
			{ id: 'p3', action: 'approve', reason: '' },
		],
		{ existing, clientTxId: 'tx1', now: NOW }
	);
	assert.equal(plan.results.length, 1);
	assert.equal(plan.results[0].id, 'p1');
	assert.ok(plan.errors.some((e) => e.error === 'stale_needs_reconfirm'));
	assert.ok(plan.errors.some((e) => e.error === 'hash_mismatch'));
	assert.ok(plan.errors.some((e) => e.error === 'reason_required' || e.id === 'p3'));
});

test('applyBatch writes decisionReason and batchId', async () => {
	const store = A.memoryStore({ p1: { status: 'waiting', contentHash: 'abc' } });
	const plan = A.planBatch([{ id: 'p1', action: 'dismiss', reason: 'noise', contentHash: 'abc' }], {
		existing: { p1: store.rows.get('p1') },
		now: NOW,
	});
	const out = await A.applyBatch(store, plan, { by: 'Carlos', now: NOW });
	assert.equal(out[0].status, 'dismissed');
	assert.equal(store.rows.get('p1').decisionReason, 'noise');
	assert.ok(store.rows.get('p1').batchId);
});

test('planBatch rejects duplicate ids; batchId stable for clientTxId', () => {
	const existing = { p1: { status: 'waiting' }, p2: { status: 'waiting' } };
	const a = A.planBatch(
		[
			{ id: 'p1', action: 'approve', reason: 'a' },
			{ id: 'p1', action: 'dismiss', reason: 'b' },
		],
		{ existing, clientTxId: 'same-tx', now: NOW }
	);
	assert.equal(a.results.length, 1);
	assert.ok(a.errors.some((e) => e.error === 'duplicate_id'));
	const b = A.planBatch([{ id: 'p2', action: 'done', reason: 'c' }], {
		existing,
		clientTxId: 'same-tx',
		now: NOW + 999,
	});
	assert.equal(a.batchId, b.batchId);
});
