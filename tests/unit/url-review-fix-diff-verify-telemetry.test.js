'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const telemetry = require('../../functions/url-review-fix-diff-verify-telemetry');

test('classifyOutcome maps desk guardrails and HTTP results', () => {
	assert.equal(telemetry.classifyOutcome({ reason: 'deduped', indexnow: 202 }), 'skipped_unchanged');
	assert.equal(telemetry.classifyOutcome({ reason: 'rate-limited' }), 'throttled');
	assert.equal(telemetry.classifyOutcome({ ok: true, indexnow: 202 }), 'submitted');
	assert.equal(telemetry.classifyOutcome({ ok: false, indexnow: 429 }), 'throttled');
	assert.equal(telemetry.classifyOutcome({ ok: false, indexnow: 422, reason: 'key-verification-failed' }), 'rejected');
	assert.equal(telemetry.classifyOutcome({ reason: 'disabled' }), null);
});

test('fromIndexNow builds counters and product-event labels', () => {
	const out = telemetry.fromIndexNow(
		{
			attempted: true,
			desk: { ok: true, indexnow: 202, submitted: 1 },
			contentGap: null,
			timings: { deskMs: 120 },
		},
		'approve',
		{ deskMs: 120 }
	);
	assert.equal(out.counters.submitted, 1);
	assert.equal(out.rows.length, 1);
	assert.equal(out.rows[0].event, 'fix_diff_verify_indexnow_submitted');
	assert.equal(out.rows[0].label, 'desk:approve:ok_2xx:lt_250ms');
});

test('latency and status buckets', () => {
	assert.equal(telemetry.latencyBucket(100), 'lt_250ms');
	assert.equal(telemetry.latencyBucket(4000), 'lt_5s');
	assert.equal(telemetry.statusBucket(202), 'ok_2xx');
	assert.equal(telemetry.statusBucket(503), 'server_5xx');
	assert.equal(telemetry.statusBucket(400), 'client_4xx');
	assert.equal(telemetry.statusBucket(422), 'client_422');
	assert.equal(telemetry.statusBucket(0), 'none');
});

test('desk HTTP 400 maps to client_4xx rejected row', () => {
	const out = telemetry.fromIndexNow(
		{ desk: { ok: false, indexnow: 400, submitted: 0 }, contentGap: null },
		'approve',
		{ deskMs: 50 }
	);
	assert.equal(out.counters.rejected, 1);
	assert.equal(out.rows[0].status_bucket, 'client_4xx');
	assert.equal(out.rows[0].label, 'desk:approve:client_4xx:lt_250ms');
});

test('desk HTTP 422 maps to client_422 rejected row', () => {
	const out = telemetry.fromIndexNow(
		{ desk: { ok: false, indexnow: 422, submitted: 0 }, contentGap: null },
		'approve',
		{ deskMs: 50 }
	);
	assert.equal(out.counters.rejected, 1);
	assert.equal(out.rows[0].status_bucket, 'client_422');
});

test('429 after retries is throttled with retry metadata', () => {
	const out = telemetry.fromIndexNow(
		{
			desk: { ok: false, indexnow: 429, submitted: 1, retry_count: 3, backoff_exhausted: true },
			contentGap: null,
		},
		'approve',
		{ deskMs: 900 }
	);
	assert.equal(out.counters.throttled, 1);
	assert.equal(out.rows[0].status_bucket, 'throttled_429');
	assert.equal(out.rows[0].retry_count, 3);
	assert.equal(out.rows[0].backoff_exhausted, true);
	assert.equal(out.rows[0].label, 'desk:approve:throttled_429:lt_1s');
});

test('timeout status 0 maps to none bucket', () => {
	const out = telemetry.fromIndexNow(
		{ desk: { ok: false, indexnow: 0, submitted: 0, error: 'timeout' }, contentGap: null },
		'approve',
		{ deskMs: 5000 }
	);
	assert.equal(out.rows[0].status_bucket, 'none');
});

test('key-verify 404 uses key.status not none', () => {
	const ping = {
		ok: false,
		reason: 'key-verification-failed',
		key: { ok: false, status: 404 },
		submitted: 0,
	};
	const out = telemetry.fromIndexNow({ desk: ping, contentGap: null }, 'approve', { deskMs: 200 });
	assert.equal(out.counters.rejected, 1);
	assert.equal(out.rows[0].status_bucket, 'client_4xx');
	assert.equal(telemetry.httpStatusForPing(ping), 404);
});

test('eventNames lists four verify IndexNow product events', () => {
	assert.deepEqual(telemetry.eventNames().sort(), [
		'fix_diff_verify_indexnow_rejected',
		'fix_diff_verify_indexnow_skipped_unchanged',
		'fix_diff_verify_indexnow_submitted',
		'fix_diff_verify_indexnow_throttled',
	]);
});