'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const insights = require('../../functions/url-review-insights');
const findingRank = require('../../functions/url-review-finding-rank');

const HOME = {
	url: 'https://rank-wire.test/',
	path: '/',
	status: 200,
	ms: 400,
	depth: 0,
	inspect: {
		title: 'Rank wire',
		description: 'Home',
		h1: 'Rank wire',
		links: ['https://rank-wire.test/deep'],
		bytes: 8000,
		scripts: 1,
		styles: 1,
		seo: { robots: '' },
		schema: { items: [] },
		social: {},
		analytics: { tags: [] },
	},
};

const DEEP = {
	url: 'https://rank-wire.test/deep',
	path: '/deep',
	status: 200,
	ms: 2200,
	depth: 1,
	from: '/',
	inspect: Object.assign({}, HOME.inspect, {
		title: '',
		description: '',
		h1: '',
		links: [],
	}),
};

test('pageByPathFromCrawl flags start path depth and sitemap membership', () => {
	const sitemap = new Set(['https://rank-wire.test/']);
	const map = insights.pageByPathFromCrawl(
		HOME,
		[
			{ path: '/', depth: 0 },
			{ path: '/deep', depth: 1 },
		],
		sitemap,
		'https://rank-wire.test'
	);
	assert.equal(map['/'].isStart, true);
	assert.equal(map['/'].depth, 0);
	assert.equal(map['/deep'].depth, 1);
	assert.equal(map['/deep'].inSitemap, false);
});

test('analyze ranks non-cyber findings by impact before cyber lanes', () => {
	const out = insights.analyze({
		pages: [HOME, DEEP],
		extras: {
			sitemap: {
				partial: false,
				urls: ['https://rank-wire.test/'],
			},
		},
	});
	const actionable = out.findings
		.filter((item) => item.verdict === 'fail' || item.verdict === 'risk')
		.sort((a, b) => (a.rank || 99) - (b.rank || 99));
	assert.ok(actionable.length >= 2, 'expected multiple actionable findings');
	const firstNonCyber = actionable.find((item) => findingRank.isNonCyberLane(item.area));
	const firstCyber = actionable.find((item) => !findingRank.isNonCyberLane(item.area));
	if (firstNonCyber && firstCyber) {
		assert.ok(firstNonCyber.rank < firstCyber.rank, 'non-cyber block precedes cyber');
	}
	for (const item of actionable) {
		if (findingRank.isNonCyberLane(item.area)) {
			assert.ok(Number.isFinite(item.impactScore), item.key + ' has impactScore');
			assert.equal(item.priority, item.impactScore);
		}
	}
});