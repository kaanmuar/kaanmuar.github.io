'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const noncyber = require('../../functions/url-review-noncyber-evidence');
const evidencePdf = require('../../functions/url-review-evidence-pdf');

test('registry lists privacy, forms, seo and media in stable order (#4951)', () => {
	assert.deepEqual(noncyber.registeredKinds(), ['privacy', 'forms', 'seo', 'media']);
	assert.deepEqual(evidencePdf.NONCYBER_KINDS, noncyber.registeredKinds());
	for (const kind of noncyber.registeredKinds()) {
		assert.ok(noncyber.laneDef(kind), 'lane def for ' + kind);
	}
});

test('privacy lane includes an-origins keys (#4932)', () => {
	const privacy = noncyber.laneDef('privacy');
	assert.ok(privacy.keys.indexOf('an-origins') !== -1);
	assert.ok(privacy.keys.indexOf('an-origins-cookies') !== -1);
	assert.ok(noncyber.matchesLane('an-origins', privacy));
	assert.ok(noncyber.matchesLane('an-cookie-foo', privacy));
});

test('pick fills open findings for privacy, forms and seo; media stays stub', () => {
	const report = {
		insights: {
			findings: [
				{ key: 'an-privacy', verdict: 'fail', severity: 'high', title: 'Privacy', evidence: 'e1' },
				{ key: 'an-origins', verdict: 'risk', severity: 'low', title: 'Origins', evidence: 'e2' },
				{ key: 'forms-label', verdict: 'risk', severity: 'medium', title: 'Labels', evidence: 'e3' },
				{ key: 'seo-broken-links', verdict: 'fail', severity: 'medium', title: 'Links', evidence: 'e4' },
				{ key: 'geo-llms', verdict: 'risk', severity: 'low', title: 'LLMs', evidence: 'e5' },
				{ key: 'media-missing-alt', verdict: 'fail', severity: 'medium', title: 'Alt', evidence: 'e6' },
				{ key: 'sec-kev', verdict: 'fail', severity: 'critical', title: 'KEV', evidence: 'CVE' },
			],
		},
	};
	const privacy = noncyber.pick(report, 'privacy');
	assert.equal(privacy.status, 'filled');
	assert.equal(privacy.kind, 'privacy');
	assert.equal(privacy.findings.length, 2);
	assert.equal(privacy.reservedOpenCount, 2);

	const seo = noncyber.pick(report, 'seo');
	assert.equal(seo.status, 'filled');
	assert.equal(seo.reservedOpenCount, 2);

	assert.equal(noncyber.pick(report, 'forms').status, 'filled');
	assert.equal(noncyber.pick(report, 'forms').reservedOpenCount, 1);

	const media = noncyber.pick(report, 'media');
	assert.equal(media.status, 'stub');
	assert.deepEqual(media.findings, []);
	assert.equal(media.reservedOpenCount, 1);
	assert.match(media.deferred, /#4945/);

	assert.equal(noncyber.pick({ insights: { findings: [] } }, 'seo').status, 'empty');
});

test('manifestLanes emits filled, empty and stub lane sections', () => {
	const filled = noncyber.manifestLanes({
		insights: { findings: [{ key: 'forms-label', verdict: 'fail', severity: 'high', title: 'T', evidence: 'D' }] },
	});
	assert.equal(filled.forms.status, 'filled');
	assert.equal(filled.forms.findings.length, 1);
	assert.equal(filled.forms.findings[0].key, 'forms-label');
	assert.equal(filled.privacy.status, 'empty');
	assert.equal(filled.media.status, 'stub');
});

const PAID_ATTACK = {
	paid: true,
	status: 'complete',
	lang: 'en',
	report: {
		id: 'abc123',
		host: 'shop.example.com',
		fetchedAt: '2026-11-19T12:00:00.000Z',
		targeted: {
			checkedAt: '2026-11-19T12:00:00.000Z',
			sourcesRead: ['CISA KEV'],
			sourcesSkipped: [],
			kevHits: [{ added: '2026-01-15' }],
		},
		insights: {
			findings: [
				{ key: 'sec-kev', verdict: 'fail', severity: 'critical', title: 'KEV', evidence: 'CVE' },
				{ key: 'forms-submit', verdict: 'risk', severity: 'medium', title: 'Submit', evidence: 'No label' },
			],
		},
	},
};

test('attack-source manifest carries filled non-cyber lanes without changing pack kind', () => {
	const built = evidencePdf.manifest(PAID_ATTACK, { lang: 'en' });
	assert.equal(built.ok, true);
	assert.equal(built.pack.kind, 'attack-source');
	assert.ok(built.pack.lanes);
	assert.equal(built.pack.lanes.forms.status, 'filled');
	assert.equal(built.pack.lanes.forms.findings.length, 1);
	assert.equal(built.pack.lanes.forms.findings[0].key, 'forms-submit');
	assert.equal(built.pack.lanes.media.status, 'stub');
});

test('PDF page lists non-cyber lane section when findings exist (#4951)', () => {
	const html = evidencePdf.page(PAID_ATTACK, { lang: 'en' }).html;
	assert.match(html, /Forms and layout evidence/);
	assert.match(html, /Submit/);
	assert.ok(!/Privacy evidence/.test(html));
});