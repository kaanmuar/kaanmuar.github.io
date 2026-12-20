'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const scout = require('../../functions/holiday-scout');

test('boost grows once per day and stays put on a second run the same day', () => {
	const upcoming = [{ cc: 'CO', date: '2026-12-25', name: 'Christmas Day', daysAway: 6 }];
	const first = scout.grow(null, '2026-12-19', upcoming);
	assert.equal(first.extraProspects, scout.BASE);
	assert.equal(first.streak, 1);
	const again = scout.grow(first, '2026-12-19', upcoming);
	assert.equal(again.extraProspects, first.extraProspects);
	const next = scout.grow(first, '2026-12-20', upcoming);
	assert.equal(next.extraProspects, scout.BASE + scout.STEP);
	assert.equal(next.streak, 2);
	const capped = scout.grow({ day: '2026-12-20', streak: 40, extraProspects: scout.CAP }, '2026-12-21', upcoming);
	assert.equal(capped.extraProspects, scout.CAP);
	const quiet = scout.grow(next, '2026-12-26', []);
	assert.equal(quiet.extraProspects, 0);
	assert.equal(quiet.streak, 0);
	const held = scout.grow(next, '2026-12-21', upcoming, 'hold');
	assert.equal(held.extraProspects, next.extraProspects);
	const reset = scout.grow(next, '2026-12-21', upcoming, 'reset');
	assert.equal(reset.extraProspects, 0);
	assert.equal(scout.latestDecision({ asked: [{ option: 'hold' }] }), 'hold');
	assert.equal(
		scout.latestDecision({ asked: [{ option: 'reset', at: '2026-12-19T15:00:00.000Z' }] }, '2026-12-20'),
		''
	);
});

test('only dates after today and inside the lead window count', () => {
	const file = {
		CO: { '2026-12-19': 'Today', '2026-12-25': 'Christmas Day', '2027-01-20': 'Later' },
	};
	const rows = scout.upcomingFromFile(file, '2026-12-19');
	assert.deepEqual(
		rows.map((r) => r.date),
		['2026-12-25']
	);
	assert.match(scout.summary(scout.grow(null, '2026-12-19', rows)), /keep sending on the holiday/);
});
