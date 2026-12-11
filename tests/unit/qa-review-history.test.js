// "Since your last review" card model (#3495) on top of compareRuns output (#3483).
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const kit = require('../../js/qa-review-history.js');
const core = require('../../functions/url-review-core.js');

const ROOT = path.join(__dirname, '../..');

function snapshot(overall, areas, findings) {
	return {
		id: 'r' + overall,
		fetchedAt: '2026-11-01T00:00:00Z',
		insights: {
			score: {
				overall,
				areas: Object.fromEntries(Object.entries(areas).map(([name, score]) => [name, { score }])),
			},
			findings: findings || [],
		},
	};
}

test('summarize returns overall, tone, counts and area rows in report order', () => {
	const model = kit.summarize({
		before: 60,
		now: 72,
		fixedCount: 3,
		freshCount: 1,
		still: 4,
		areas: { Security: { before: 50, now: 50 }, SEO: { before: 70, now: 85 }, Performance: { before: 80, now: 74 } },
	});
	assert.equal(model.delta, 12);
	assert.equal(model.tone, 'up');
	assert.deepEqual([model.fixed, model.fresh, model.still], [3, 1, 4]);
	assert.deepEqual(
		model.areas.map((row) => [row.name, row.delta, row.tone]),
		[
			['SEO', 15, 'up'],
			['Security', 0, 'flat'],
			['Performance', -6, 'down'],
		]
	);
});

test('summarize handles missing history, bad scores, and unknown areas', () => {
	assert.equal(kit.summarize(null), null);
	assert.equal(kit.summarize({ before: 'x', now: 5 }), null);
	const model = kit.summarize({
		before: 40,
		now: 40,
		areas: { Custom: { before: 1, now: 2 }, SEO: { before: null, now: 9 } },
	});
	assert.equal(model.tone, 'flat');
	assert.equal(model.fixed, 0);
	assert.deepEqual(
		model.areas.map((row) => row.name),
		['Custom']
	);
});

test('signed prefixes positive deltas only', () => {
	assert.equal(kit.signed(4), '+4');
	assert.equal(kit.signed(0), '0');
	assert.equal(kit.signed(-2), '-2');
});

test('summarize reads real compareRuns output', () => {
	const open = (key, title) => ({ key, title, verdict: 'fail' });
	const before = snapshot(55, { SEO: 50, GEO: 60 }, [open('a', 'Missing title'), open('b', 'No schema')]);
	const now = snapshot(68, { SEO: 70, GEO: 58 }, [open('b', 'No schema'), open('c', 'Slow LCP')]);
	const model = kit.summarize(core.compareRuns(before, now));
	assert.equal(model.delta, 13);
	assert.deepEqual([model.fixed, model.fresh, model.still], [1, 1, 1]);
	assert.deepEqual(
		model.areas.map((row) => row.delta),
		[20, -2]
	);
});

test('qa-review.js paints the card from the helper, gated, and every page loads it before qa-review.js', () => {
	const source = fs.readFileSync(path.join(ROOT, 'js/qa-review.js'), 'utf8');
	assert.ok(source.includes('historyKit.summarize(history)'), 'historyBlock must use the helper');
	assert.ok(source.includes("rc.t('historyAreas')"), 'area row needs localized label');
	assert.ok(source.includes('historyBlock(runHistory(report, paid))'), 'card must stay behind the paid gate');
	for (const page of ['qa-review', 'qa-review-es', 'qa-review-pt', 'qa-review-de', 'qa-review-fr', 'qa-review-it']) {
		const html = fs.readFileSync(path.join(ROOT, page + '.html'), 'utf8');
		const helper = html.indexOf('js/qa-review-history.js');
		assert.ok(helper > 0, page + ' does not load qa-review-history.js');
		assert.ok(helper < html.indexOf('js/qa-review.js?'), page + ' loads the helper after qa-review.js');
	}
});
