'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const scenarios = require('../../functions/url-review-scenarios');
const findingsEn = require('../../functions/url-review-findings-en');

const SEEDED_IDS = [
	'seo-broken-links',
	'a11y-labels',
	'an-consent',
	'an-reject',
	'sec-csp',
	'geo-llms',
	'pf-lcp',
	'pf-slow',
	'a11y-alt',
	'sec-dmarc',
	'geo-entity',
	'an-privacy',
];

test('seed rows use real finding ids from url-review-findings-en', () => {
	const keys = new Set(Object.keys(findingsEn.EN));
	for (const scenario of scenarios.SCENARIOS) {
		for (const id of scenario.findingIds) {
			const hasTitle = [...keys].some((key) => key === id + '.title' || key.startsWith(id + '.title_') || key === id + '.pass.title');
			assert.ok(hasTitle, id);
		}
	}
	assert.equal(scenarios.SCENARIOS.length, 24);
	for (const id of [
		'seo-broken-links',
		'a11y-labels',
		'sec-csp',
		'geo-llms',
		'pf-lcp',
		'pf-slow',
		'a11y-alt',
		'sec-dmarc',
		'geo-entity',
		'an-privacy',
	]) {
		assert.ok(scenarios.scenarioForFinding(id), id);
	}
	assert.ok(scenarios.scenarioForFinding('an-consent'));
	assert.equal(scenarios.scenarioForFinding('an-reject').scenarioId, 'warm-an-consent');
});

test('cold_safe copy never uses forbidden legal-threat language', () => {
	for (const row of scenarios.SCENARIOS.filter((item) => item.tier === 'cold_safe')) {
		const blob = [row.consequence, ...Object.values(row.copyHooks)].join(' ');
		assert.ok(!scenarios.FORBIDDEN_COLD.test(blob), row.scenarioId);
	}
});

test('scenarioForFinding returns the most specific row or null', () => {
	assert.equal(scenarios.scenarioForFinding('unknown-key'), null);
	assert.equal(scenarios.scenarioForFinding('seo-broken-links').scenarioId, 'cold-seo-broken-links');
	assert.equal(scenarios.scenarioForFinding('an-reject').tier, 'warm_only');
});

test('scenariosForOffer accepts string ids, filters channel and confidence', () => {
	const email = scenarios.scenariosForOffer(['seo-broken-links', 'sec-csp'], { channel: 'email' });
	assert.deepEqual(
		email.map((row) => row.scenarioId),
		['cold-seo-broken-links', 'warm-sec-csp']
	);
	const linkedinOnly = scenarios.scenariosForOffer([{ id: 'geo-llms', confidence: 0.9 }], { channel: 'email' });
	assert.equal(linkedinOnly.length, 0);
	const geoLinkedin = scenarios.scenariosForOffer([{ id: 'geo-llms', confidence: 0.9 }], { channel: 'linkedin' });
	assert.equal(geoLinkedin.length, 2);
	assert.deepEqual(
		geoLinkedin.map((row) => row.scenarioId).sort(),
		['social-geo-llms', 'social-saas-geo-llms']
	);
	assert.equal(
		scenarios.scenariosForOffer([{ id: 'a11y-labels', confidence: 0.2 }], { channel: 'email' }).length,
		0
	);
	const a11yEmail = scenarios.scenariosForOffer([{ id: 'a11y-labels', confidence: 0.6 }], { channel: 'email' });
	assert.equal(a11yEmail.length, 3);
	assert.ok(a11yEmail.some((row) => row.scenarioId === 'cold-a11y-labels'));
});

test('maxConfidenceMissing drops findings without confidence', () => {
	const withDefault = scenarios.scenariosForOffer([{ id: 'seo-broken-links' }], { channel: 'email' });
	assert.equal(withDefault.length, 1);
	const strict = scenarios.scenariosForOffer([{ id: 'seo-broken-links' }], {
		channel: 'email',
		maxConfidenceMissing: true,
	});
	assert.equal(strict.length, 0);
	const strictOk = scenarios.scenariosForOffer([{ id: 'seo-broken-links', confidence: 0.8 }], {
		channel: 'email',
		maxConfidenceMissing: true,
	});
	assert.equal(strictOk.length, 1);
});

test('pickColdScenario returns the first generic cold_safe email scenario', () => {
	const picked = scenarios.pickColdScenario(['seo-broken-links', 'sec-csp', 'a11y-labels']);
	assert.equal(picked.scenarioId, 'cold-seo-broken-links');
	assert.equal(picked.mediaKind, 'evidence_card');
	assert.equal(scenarios.pickColdScenario(['sec-csp']), null);
	assert.equal(
		scenarios.pickColdScenario([{ id: 'a11y-labels', confidence: 0.9 }]).scenarioId,
		'cold-a11y-labels'
	);
});

test('scenariosForOffer accepts review insight `key` the same as `id`', () => {
	const fromKey = scenarios.pickColdScenario([
		{ key: 'a11y-labels', confidence: 0.9, verdict: 'fail' },
	]);
	assert.equal(fromKey.scenarioId, 'cold-a11y-labels');
});

test('each scenario exposes the schema fields outreach expects', () => {
	const tiers = new Set(['cold_safe', 'warm_only', 'social_generic']);
	const media = new Set(['evidence_card', 'skit', 'static_post']);
	const channels = new Set(['email', 'linkedin', 'landing', 'leave_behind']);
	for (const row of scenarios.SCENARIOS) {
		assert.ok(tiers.has(row.tier), row.scenarioId);
		assert.ok(media.has(row.mediaKind), row.scenarioId);
		assert.ok(row.findingIds.length >= 1);
		assert.ok(typeof row.consequence === 'string' && row.consequence.length > 20);
		assert.ok(row.channelAllow.every((ch) => channels.has(ch)), row.scenarioId);
		assert.ok(row.copyHooks.subjectHint && row.copyHooks.bodyLine && row.copyHooks.cta);
		assert.ok(row.confidenceMin > 0 && row.confidenceMin <= 1);
	}
	assert.deepEqual(
		scenarios.SCENARIOS.map((row) => row.scenarioId).sort(),
		[
			'cold-a11y-alt',
			'cold-a11y-labels',
			'cold-b2b-a11y-labels',
			'cold-b2b-forms-submit',
			'cold-b2b-pf-cls',
			'cold-forms-label',
			'cold-forms-overflow',
			'cold-forms-submit',
			'cold-legal-a11y-labels',
			'cold-pf-lcp',
			'cold-pf-slow',
			'cold-saas-seo-title-missing',
			'cold-seo-broken-links',
			'social-geo-llms',
			'social-saas-geo-llms',
			'warm-an-consent',
			'warm-an-privacy',
			'warm-b2b-geo-entity',
			'warm-geo-entity',
			'warm-legal-an-privacy',
			'warm-legal-sec-hsts',
			'warm-saas-an-consent',
			'warm-sec-csp',
			'warm-sec-dmarc',
		]
	);
	for (const id of SEEDED_IDS) {
		assert.ok(scenarios.scenarioForFinding(id), id);
	}
});

test('vertical seeds cover saas, legal-professional, and b2b-lead-gen', () => {
	assert.deepEqual(scenarios.VERTICALS, ['saas', 'legal-professional', 'b2b-lead-gen']);
	for (const vertical of scenarios.VERTICALS) {
		const rows = scenarios.SCENARIOS.filter((row) => row.vertical === vertical);
		const want = vertical === 'b2b-lead-gen' ? 4 : 3;
		assert.equal(rows.length, want, vertical);
		const tiers = new Set(rows.map((row) => row.tier));
		assert.ok(tiers.has('cold_safe'), vertical);
	}
	const generic = scenarios.SCENARIOS.filter((row) => !row.vertical);
	assert.equal(generic.length, 14);
	for (const id of ['seo-title-missing', 'pf-cls', 'sec-hsts']) {
		assert.ok(scenarios.scenarioForFinding(id), id);
	}
});

test('scenariosForVertical filters by industry and channel', () => {
	const open = [{ id: 'a11y-labels', confidence: 0.8 }];
	assert.equal(
		scenarios.scenariosForVertical('b2b-lead-gen', open, { channel: 'email' })[0].scenarioId,
		'cold-b2b-a11y-labels'
	);
	assert.equal(scenarios.scenariosForVertical('saas', open, { channel: 'email' }).length, 0);
	assert.equal(scenarios.scenariosForVertical('unknown', open).length, 0);
});

test('pickColdScenarioForVertical prefers vertical cold rows', () => {
	const picked = scenarios.pickColdScenarioForVertical('legal-professional', [{ id: 'a11y-labels', confidence: 0.9 }]);
	assert.equal(picked.scenarioId, 'cold-legal-a11y-labels');
	assert.equal(
		scenarios.pickColdScenarioForVertical('saas', [{ id: 'seo-title-missing', confidence: 0.85 }]).scenarioId,
		'cold-saas-seo-title-missing'
	);
});