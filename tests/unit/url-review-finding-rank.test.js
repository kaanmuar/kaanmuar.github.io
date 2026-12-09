'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const rankMod = require('../../functions/url-review-finding-rank');

test('gateBand marks GEO llms fail as gate and SEO medium fail as warn', () => {
	assert.equal(rankMod.gateBand({ area: 'GEO', verdict: 'fail', severity: 'high', key: 'geo-llms' }), 'gate');
	assert.equal(
		rankMod.gateBand({ area: 'SEO', verdict: 'fail', severity: 'medium', key: 'seo-title-missing' }),
		'warn'
	);
	assert.equal(rankMod.gateBand({ area: 'Security', verdict: 'fail', severity: 'critical', key: 'x' }), 'info');
});

test('pageValue boosts start and sitemap pages and dampens depth', () => {
	const home = rankMod.pageValue({ path: '/', isStart: true, inSitemap: true, depth: 0, pageCount: 3 });
	const deep = rankMod.pageValue({ path: '/blog/x', depth: 4, inSitemap: false, pageCount: 1 });
	assert.ok(home > deep);
	assert.ok(home > 1.5);
});

test('rank orders non-cyber findings by impactScore × page value', () => {
	const findings = [
		{
			key: 'seo-title-missing',
			area: 'SEO',
			verdict: 'fail',
			severity: 'low',
			path: '/old',
			count: 1,
		},
		{
			key: 'geo-llms',
			area: 'GEO',
			verdict: 'fail',
			severity: 'high',
			path: '/',
			count: 2,
		},
		{
			key: 'csp-missing',
			area: 'Security',
			verdict: 'fail',
			severity: 'critical',
			path: '/',
		},
	];
	const ranked = rankMod.rank(findings, {
		pageByPath: {
			'/': { isStart: true, inSitemap: true, depth: 0 },
			'/old': { depth: 3, inSitemap: false },
		},
	});
	assert.equal(ranked.length, 2);
	assert.equal(ranked[0].key, 'geo-llms');
	assert.equal(ranked[0].gateBand, 'gate');
	assert.equal(ranked[0].rank, 1);
	assert.equal(ranked[1].key, 'seo-title-missing');
	assert.ok(ranked[0].impactScore > ranked[1].impactScore);
});

test('impactScore is zero for pass findings', () => {
	assert.equal(rankMod.impactScore({ area: 'SEO', verdict: 'pass', severity: 'info' }), 0);
});