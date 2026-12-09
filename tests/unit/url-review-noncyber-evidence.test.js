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

test('stub pick returns minimal shape and defers populated rows', () => {
	const report = {
		insights: {
			findings: [
				{ key: 'an-privacy', verdict: 'fail', severity: 'high' },
				{ key: 'forms-label', verdict: 'risk', severity: 'medium' },
				{ key: 'seo-broken-links', verdict: 'fail', severity: 'medium' },
				{ key: 'geo-llms', verdict: 'risk', severity: 'low' },
				{ key: 'sec-kev', verdict: 'fail', severity: 'critical' },
			],
		},
	};
	const privacy = noncyber.pick(report, 'privacy');
	assert.equal(privacy.status, 'stub');
	assert.equal(privacy.kind, 'privacy');
	assert.deepEqual(privacy.findings, []);
	assert.equal(privacy.reservedOpenCount, 1);
	assert.match(privacy.deferred, /#4932/);

	const seo = noncyber.pick(report, 'seo');
	assert.equal(seo.reservedOpenCount, 2);
	assert.equal(noncyber.pick(report, 'forms').reservedOpenCount, 1);
	assert.equal(noncyber.pick(report, 'media').reservedOpenCount, 0);
});

test('manifestLanes emits stub JSON for every registered kind', () => {
	const lanes = noncyber.manifestLanes({ insights: { findings: [] } });
	assert.deepEqual(Object.keys(lanes).sort(), noncyber.registeredKinds().slice().sort());
	for (const kind of noncyber.registeredKinds()) {
		const row = lanes[kind];
		assert.equal(row.status, 'stub');
		assert.equal(row.kind, kind);
		assert.deepEqual(row.findings, []);
		assert.equal(typeof row.deferred, 'string');
		assert.ok(row.deferred.length > 0);
	}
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
			],
		},
	},
};

test('attack-source manifest carries non-cyber lane stubs without changing pack kind', () => {
	const built = evidencePdf.manifest(PAID_ATTACK, { lang: 'en' });
	assert.equal(built.ok, true);
	assert.equal(built.pack.kind, 'attack-source');
	assert.ok(built.pack.lanes);
	assert.equal(built.pack.lanes.forms.status, 'stub');
	assert.deepEqual(built.pack.lanes.forms.findings, []);
});