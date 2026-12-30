'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const scout = require('../../functions/marketing-health-scout');
const Learn = require('../../functions/scout-learn');

test('marketing-health is registered in scout-learn (#5352)', () => {
	assert.ok(Learn.SCOUTS.includes('marketing-health'));
	assert.equal(Learn.normalizeScout('marketing'), 'marketing-health');
	assert.equal(Learn.normalizeScout('linkedin-health'), 'marketing-health');
});

test('marketing health scout diagnoses pool exhaustion (#5352)', () => {
	const v = scout.diagnose(
		{
			date: '2026-12-16',
			items: [],
			emptyStreak: 21,
			left: 0,
			companyUrls: 104,
			lastNonEmpty: '2026-11-17',
			why: 'pool-exhausted-company-urls-104',
		},
		null,
		Date.parse('2026-12-16T18:00:00Z')
	);
	assert.equal(v.ok, false);
	assert.equal(v.level, 'exhausted');
	assert.match(v.why, /104 company/);
	assert.match(v.playbook, /linkedin_people/);
	assert.equal(v.facts.emptyStreak, 21);
});

test('marketing health scout treats settle when left > 0', () => {
	const v = scout.diagnose(
		{ date: '2026-12-16', items: [], emptyStreak: 1, left: 14, companyUrls: 0 },
		null,
		Date.now()
	);
	assert.equal(v.ok, false);
	assert.equal(v.level, 'settle');
	assert.match(v.why, /14 personal/);
});

test('marketing health scout flags live-report 0% coverage', () => {
	const v = scout.diagnose(
		{ date: '2026-12-16', items: [{ name: 'A', sent: false }], emptyStreak: 0, left: 0, companyUrls: 0 },
		{ queued: 40, withLiveReport: 0 },
		Date.now()
	);
	assert.equal(v.ok, false);
	assert.equal(v.level, 'reports');
	assert.equal(v.facts.livePct, 0);
});

test('a list with under two days of people behind it warns before it runs dry (#3572)', () => {
	const li = (left) => ({ date: '2026-12-30', items: [{ name: 'A' }], emptyStreak: 0, left, companyUrls: 0 });
	const low = scout.diagnose(li(12), null, Date.now());
	assert.equal(low.ok, false);
	assert.equal(low.level, 'low');
	assert.match(low.why, /12 people left/);
	assert.match(low.playbook, /linkedin_people\.py/);
	assert.equal(scout.diagnose(li(45), null, Date.now()).ok, true);
});

test('marketing health scout is ok when the day has people and reports exist', () => {
	const v = scout.diagnose(
		{
			date: '2026-12-16',
			items: [
				{ name: 'A', sent: true },
				{ name: 'B', sent: false },
			],
			emptyStreak: 0,
			left: 45,
			companyUrls: 10,
		},
		{ queued: 10, withLiveReport: 4 },
		Date.now()
	);
	assert.equal(v.ok, true);
	assert.equal(v.level, 'ok');
	assert.equal(v.facts.items, 2);
	assert.equal(v.facts.sent, 1);
	assert.equal(v.facts.livePct, 40);
});

test('REPORTS 0% only when the queue has prospects (#5352)', () => {
	const idle = scout.diagnose(
		{ date: '2026-12-16', items: [{ name: 'A' }], emptyStreak: 0, left: 45, companyUrls: 0 },
		{ queued: 0, withLiveReport: 0 },
		Date.now()
	);
	assert.equal(idle.ok, true);
	assert.equal(idle.facts.livePct, null);
	const held = scout.diagnose(
		{ date: '2026-12-16', items: [{ name: 'A' }], emptyStreak: 0, left: 45, companyUrls: 0 },
		{ queued: 12, withLiveReport: 0 },
		Date.now()
	);
	assert.equal(held.ok, false);
	assert.equal(held.level, 'reports');
});
