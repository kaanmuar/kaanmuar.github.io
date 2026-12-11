'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const guard = require('../../functions/url-review-run-guard');

test('disabled only when BLINDAR_REVIEW_RATE_LIMIT is explicitly off', () => {
	assert.equal(guard.disabled({}), false);
	assert.equal(guard.disabled({ BLINDAR_REVIEW_RATE_LIMIT: '' }), false);
	assert.equal(guard.disabled({ BLINDAR_REVIEW_RATE_LIMIT: '1' }), false);
	assert.equal(guard.disabled({ BLINDAR_REVIEW_RATE_LIMIT: '0' }), true);
	assert.equal(guard.disabled({ BLINDAR_REVIEW_RATE_LIMIT: 'false' }), true);
});

test('memoryStore enforces burst then recovers after window', async () => {
	const store = guard.memoryStore();
	const env = { BLINDAR_REVIEW_BURST: '3', BLINDAR_REVIEW_BURST_MS: '60000', BLINDAR_REVIEW_HOUR: '100' };
	const now = Date.parse('2026-12-09T12:00:00.000Z');
	for (let i = 0; i < 3; i++) {
		const ok = await store.take('1.2.3.4', { now, env });
		assert.equal(ok.ok, true, 'burst ' + i);
	}
	const limited = await store.take('1.2.3.4', { now: now + 1000, env });
	assert.equal(limited.ok, false);
	assert.equal(limited.code, 'review-burst');
	const later = await store.take('1.2.3.4', { now: now + 61000, env });
	assert.equal(later.ok, true);
});

test('memoryStore enforces hourly cap', async () => {
	const store = guard.memoryStore();
	const env = { BLINDAR_REVIEW_BURST: '100', BLINDAR_REVIEW_HOUR: '2' };
	const now = Date.parse('2026-12-09T15:00:00.000Z');
	assert.equal((await store.take('9.9.9.9', { now, env })).ok, true);
	assert.equal((await store.take('9.9.9.9', { now: now + 1000, env })).ok, true);
	const limited = await store.take('9.9.9.9', { now: now + 2000, env });
	assert.equal(limited.ok, false);
	assert.equal(limited.code, 'review-hour');
});

test('skip and disabled short-circuit', async () => {
	const store = guard.memoryStore();
	assert.equal((await store.take('1.1.1.1', { skip: true })).skipped, true);
	assert.equal((await store.take('1.1.1.1', { env: { BLINDAR_REVIEW_RATE_LIMIT: '0' } })).skipped, true);
});

test('throttleMessage names a wait', () => {
	assert.match(guard.throttleMessage(12), /12 seconds/);
});
