const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../../functions/ops-idempotency');

test('key: stable docId per scope+key; rejects bad scope', () => {
	const a = I.key('gha', 'worker-report:task1:done');
	const b = I.key('gha', 'worker-report:task1:done');
	const c = I.key('task', 'worker-report:task1:done');
	assert.equal(a.docId, b.docId);
	assert.notEqual(a.docId, c.docId);
	assert.equal(I.key('paypal', 'x'), null);
	assert.equal(I.key('gha', ''), null);
});

test('key: worker-report OIDC run+attempt differs across re-runs', () => {
	const a = I.key('gha', ['worker-report', 'task1', 'done', '111', '1'].join(':'));
	const b = I.key('gha', ['worker-report', 'task1', 'done', '111', '2'].join(':'));
	const c = I.key('gha', ['worker-report', 'task1', 'done', '222', '1'].join(':'));
	assert.notEqual(a.docId, b.docId);
	assert.notEqual(a.docId, c.docId);
});

test('runOnce: apply once; duplicate is no-op; throw can retry', async () => {
	const store = I.memoryStore();
	const k = I.key('ask', 'approve:abc');
	let n = 0;
	assert.equal((await I.runOnce(store, k, async () => ++n)).state, 'new');
	assert.equal((await I.runOnce(store, k, async () => ++n)).state, 'duplicate');
	assert.equal(n, 1);

	const k2 = I.key('task', 'fanout:1');
	await assert.rejects(() =>
		I.runOnce(store, k2, async () => {
			throw new Error('boom');
		})
	);
	assert.equal((await I.runOnce(store, k2, async () => ++n)).state, 'retry');
	assert.equal(n, 2);
});
