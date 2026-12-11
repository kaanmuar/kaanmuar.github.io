'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
	needsCardsOnly,
	needsSameDayCatchUp,
	sinceLagHours,
	SAME_DAY_CATCHUP_HOURS,
	indexAgeHours,
	diagnose,
	dispatchInputs,
	INDEX_STALE_HOURS,
} = require('../../functions/live-reports-batch');

test('needsCardsOnly matches scripts export (#4444 / #4723)', () => {
	assert.equal(needsCardsOnly([]), false);
	assert.equal(
		needsCardsOnly([
			{ status: 'completed', conclusion: 'cancelled' },
			{ status: 'completed', conclusion: 'timed_out' },
		]),
		true
	);
});

test('needsSameDayCatchUp when since is older than 2h (#4483 / #5153)', () => {
	const now = Date.parse('2026-11-27T18:00:00Z');
	assert.equal(SAME_DAY_CATCHUP_HOURS, 2);
	assert.equal(sinceLagHours({ since: '2026-11-27T01:22:00Z' }, now) > 2, true);
	assert.equal(needsSameDayCatchUp({ since: '2026-11-27T01:22:00Z' }, { now }), true);
	assert.equal(needsSameDayCatchUp({ since: '2026-11-27T15:00:00Z' }, { now }), true);
	assert.equal(needsSameDayCatchUp({ since: '2026-11-27T17:00:00Z' }, { now }), false);
});

test('indexAgeHours treats YYYY-MM-DD as noon UTC', () => {
	const now = Date.parse('2026-12-05T18:00:00Z');
	assert.ok(indexAgeHours({ generatedAt: '2026-12-04' }, now) > 24);
	assert.ok(indexAgeHours({ generatedAt: '2026-12-05' }, now) < 12);
});

test('diagnose waits when a run is underway', () => {
	const v = diagnose({
		hasCardsToday: false,
		underway: [{ id: 1, status: 'in_progress', html_url: 'https://example/run' }],
		runs: [],
		state: { since: '2026-12-04T12:00:00Z' },
		now: Date.parse('2026-12-05T18:00:00Z'),
	});
	assert.equal(v.action, 'wait');
	assert.equal(v.ok, true);
	assert.equal(dispatchInputs(v.action), null);
});

test('diagnose picks cards_only after two cancelled runs', () => {
	const v = diagnose({
		hasCardsToday: false,
		underway: [],
		runs: [
			{ status: 'completed', conclusion: 'cancelled' },
			{ status: 'completed', conclusion: 'timed_out' },
		],
		state: { since: '2026-12-01T12:00:00Z' },
		now: Date.parse('2026-12-05T18:00:00Z'),
	});
	assert.equal(v.action, 'cards_only');
	assert.equal(v.ok, false);
	assert.deepEqual(dispatchInputs(v.action), {
		backup: 'true',
		cards_only: 'true',
		social_only: 'false',
	});
});

test('diagnose social_only when cards landed and clips pending', () => {
	const v = diagnose({
		hasCardsToday: true,
		underway: [],
		runs: [],
		state: { since: '2026-12-05T12:00:00Z', socialPending: { count: 4 } },
		now: Date.parse('2026-12-05T18:00:00Z'),
	});
	assert.equal(v.action, 'social_only');
	assert.deepEqual(dispatchInputs(v.action), { social_only: 'true' });
});

test('diagnose flags a stale public index', () => {
	const now = Date.parse('2026-12-05T18:00:00Z');
	const v = diagnose({
		hasCardsToday: false,
		underway: [],
		runs: [{ status: 'completed', conclusion: 'success' }],
		state: { since: '2026-12-05T10:00:00Z' },
		index: { count: 5310, generatedAt: '2026-12-03' },
		now,
	});
	assert.equal(v.action, 'full');
	assert.equal(v.ok, false);
	assert.ok(v.problems.some((p) => /index/i.test(p)));
	assert.ok(INDEX_STALE_HOURS >= 24);
});
