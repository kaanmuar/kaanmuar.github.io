'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const retry = require('../../functions/jarvis-retry');

test('isQuota spots gRPC 8 and rate-limit wording', () => {
	assert.equal(retry.isQuota({ code: 8, message: 'Quota exceeded' }), true);
	assert.equal(retry.isQuota({ code: 'resource-exhausted' }), true);
	assert.equal(retry.isQuota({ status: 429 }), true);
	assert.equal(retry.isQuota(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded for metric')), true);
	assert.equal(retry.isQuota(new Error('permission denied')), false);
});

test('friendly replaces quota errors with a plain sentence', () => {
	assert.match(retry.friendly(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded')), /rate limit/);
	assert.equal(retry.friendly(new Error('Unknown job.')), 'Unknown job.');
});

test('retryQuota runs again after a quota failure', async () => {
	let n = 0;
	const out = await retry.retryQuota(
		async () => {
			n += 1;
			if (n < 3) throw new Error('RESOURCE_EXHAUSTED: quota');
			return 'ok';
		},
		{ waits: [1, 1], sleep: () => Promise.resolve() }
	);
	assert.equal(out, 'ok');
	assert.equal(n, 3);
});

test('retryQuota does not retry a non-quota error', async () => {
	let n = 0;
	await assert.rejects(
		retry.retryQuota(
			async () => {
				n += 1;
				throw new Error('bad input');
			},
			{ waits: [1], sleep: () => Promise.resolve() }
		),
		/bad input/
	);
	assert.equal(n, 1);
});