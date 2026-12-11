'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const triage = require('../../functions/url-review-fix-diff-verify-triage');

test('scrubLine removes URLs, query secrets, and key-like tokens', () => {
	const raw =
		'fail https://evil.com/path?token=abc123 desk key ghp_abcdefghijklmnopqrstuvwxyz host';
	const out = triage.scrubLine(raw);
	assert.match(out, /\[redacted\]/);
	assert.doesNotMatch(out, /https:\/\/evil\.com/);
	assert.doesNotMatch(out, /ghp_/);
	assert.doesNotMatch(out, /token=abc123/);
});

test('aggregateFromSiteEvents counts only fix_diff_verify product events', () => {
	const rows = [
		{ site: 'review', source: 'fix_diff_verify', product_event: 'fix_diff_verify_indexnow_throttled', label: 'desk:approve:throttled_429:lt_1s' },
		{ site: 'review', source: 'fix_diff_verify', product_event: 'fix_diff_verify_indexnow_throttled', label: 'desk:enqueue:throttled_429:lt_250ms' },
		{ site: 'review', source: 'fix_diff_verify', product_event: 'fix_diff_verify_indexnow_rejected', label: 'desk:approve:client_4xx:lt_1s' },
		{ site: 'review', source: 'other', product_event: 'fix_diff_verify_indexnow_rejected' },
		{ site: 'cv', source: 'fix_diff_verify', product_event: 'fix_diff_verify_indexnow_throttled' },
	];
	assert.deepEqual(triage.aggregateFromSiteEvents(rows), { rejected: 1, throttled: 2, backoff_exhausted: 0 });
});

test('evaluate alerts when an outcome reaches the threshold', () => {
	const below = triage.evaluate({ rejected: 2, throttled: 1, backoff_exhausted: 0 }, { threshold: 3 });
	assert.equal(below.alert, false);

	const at = triage.evaluate({ rejected: 3, throttled: 0, backoff_exhausted: 0 }, { threshold: 3 });
	assert.equal(at.alert, true);
	assert.equal(at.level, 'alert');
	assert.match(at.summary, /rejected/);
	assert.doesNotMatch(at.summary, /https?:\/\//);

	const mix = triage.fromSiteEvents(
		[
			{ site: 'review', source: 'fix_diff_verify', product_event: 'fix_diff_verify_indexnow_throttled' },
			{ site: 'review', source: 'fix_diff_verify', product_event: 'fix_diff_verify_indexnow_throttled' },
			{ site: 'review', source: 'fix_diff_verify', product_event: 'fix_diff_verify_indexnow_backoff_exhausted' },
		],
		{ threshold: 2 }
	);
	assert.equal(mix.alert, true);
	assert.equal(mix.counters.throttled, 2);
	assert.equal(mix.counters.backoff_exhausted, 1);
});

test('aggregateFromPacks sums verifyLoop.telemetry counters', () => {
	const packs = [
		{ verifyLoop: { telemetry: { counters: { throttled: 1, rejected: 0, backoff_exhausted: 1 } } } },
		{ verifyLoop: { telemetry: { counters: { throttled: 2, rejected: 1, skipped_unchanged: 4 } } } },
	];
	assert.deepEqual(triage.aggregateFromPacks(packs), { rejected: 1, throttled: 3, backoff_exhausted: 1 });
});

test('packTelemetrySummary is scrubbed and flags hot counters', () => {
	const summary = triage.packTelemetrySummary({
		at: '2026-12-01T00:00:00.000Z',
		telemetry: { counters: { throttled: 2, rejected: 0, backoff_exhausted: 0 } },
	});
	assert.equal(summary.hot, true);
	assert.match(summary.summary, /throttled 2/);
	assert.doesNotMatch(summary.summary, /http/i);
});

test('jarvis briefing surfaces verify IndexNow alert from health slice', () => {
	const core = require('../../functions/jarvis-core');
	const lines = core.briefing({
		products: {},
		external: {
			health: {
				ok: true,
				verifyIndexNow: {
					alert: true,
					level: 'alert',
					summary: 'Fix-diff VERIFY IndexNow: throttled 3 at or above 3 in the window.',
					key: 'review:verify-indexnow:throttled',
				},
			},
		},
		thresholds: {},
	});
	const row = lines.find((line) => line.key === 'review:verify-indexnow:throttled');
	assert.ok(row);
	assert.equal(row.level, 'alert');
	assert.match(row.text, /IndexNow/);
});