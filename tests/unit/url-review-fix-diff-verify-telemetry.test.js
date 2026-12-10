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
});

test('eventNames lists four verify IndexNow product events', () => {
	assert.deepEqual(telemetry.eventNames().sort(), [
		'fix_diff_verify_indexnow_rejected',
		'fix_diff_verify_indexnow_skipped_unchanged',
		'fix_diff_verify_indexnow_submitted',
		'fix_diff_verify_indexnow_throttled',
	]);
});