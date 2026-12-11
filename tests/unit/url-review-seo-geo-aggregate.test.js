'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const aggregate = require('../../functions/url-review-seo-geo-aggregate');
const ask = require('../../functions/url-review-ask');
function sink() {
	const findings = [];
	const add = (area, verdict, severity, key, title, evidence, fix, extra) => {
		findings.push(Object.assign({ area, verdict, severity, key, title, evidence, fix }, extra || {}));
	};
	return { findings, add };
}

test('seo-extract rolls up open SEO extract keys without emitting when no extract checks ran (#4944)', () => {
	const { findings, add } = sink();
	const rows = [
		{ key: 'seo-thin', verdict: 'risk', severity: 'low', title: 'Thin' },
		{ key: 'seo-title-missing', verdict: 'fail', severity: 'medium', title: 'Missing title' },
		{ key: 'seo-sitemap', verdict: 'risk', severity: 'low', title: 'Sitemap gap' },
	];
	aggregate.findings(rows, add);
	const roll = findings.find((row) => row.key === 'seo-extract');
	assert.ok(roll);
	assert.equal(roll.verdict, 'fail');
	assert.deepEqual(roll.keys, ['seo-title-missing', 'seo-sitemap']);
	assert.equal(roll.rollup, true);
	assert.equal(roll.count, 2);
	assert.equal(findings.some((row) => row.key === 'geo-extract'), false);

	const empty = sink();
	aggregate.findings([{ key: 'seo-thin', verdict: 'risk', title: 'Thin' }], empty.add);
	assert.equal(empty.findings.length, 0);
});

test('geo-extract passes when every GEO extract check passes (#4944)', () => {
	const { findings, add } = sink();
	aggregate.findings(
		[
			{ key: 'geo-llms', verdict: 'pass', title: 'llms ok' },
			{ key: 'geo-citation', verdict: 'pass', title: 'cited' },
		],
		add
	);
	const roll = findings.find((row) => row.key === 'geo-extract');
	assert.ok(roll);
	assert.equal(roll.verdict, 'pass');
});

test('afterReportPrompts matches watch + open topic gates (#4944)', () => {
	const report = {
		watch: { cases: [{ kind: 'seo' }, { kind: 'geo' }] },
		insights: {
			findings: [
				{ key: 'seo-extract', verdict: 'fail', title: 'rollup' },
				{ key: 'seo-title-missing', verdict: 'fail', title: 'Title' },
				{ key: 'geo-extract', verdict: 'pass', title: 'geo rollup' },
			],
		},
	};
	assert.deepEqual(ask.afterReportPrompts(report), ['seo']);
	assert.equal(ask.openTopic(report, 'seo').length, 1);
	assert.equal(ask.openTopic(report, 'seo')[0].key, 'seo-title-missing');
});