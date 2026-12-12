'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const localGeo = require('../../functions/url-review-local-geo');
const insights = require('../../functions/url-review-insights');
const { english } = require('../../functions/url-review-findings-en');

const HOME = {
	url: 'https://acme.test/',
	inspect: {
		title: 'Acme Cafe',
		h1: 'Acme',
		links: [],
		schema: { items: [{ types: ['CafeOrCoffeeShop'] }] },
		social: {},
		bytes: 1200,
		scripts: 0,
		styles: 1,
	},
};

function collect(local) {
	const rows = [];
	localGeo.findings(local, 'acme.test', (topic, verdict, severity, key, title, evidence, fix, extra) => {
		rows.push({ topic, verdict, severity, key, title, evidence, fix, extra });
	});
	return rows;
}

test('conflictKinds reads mismatch keys only (#5194)', () => {
	assert.deepEqual(localGeo.conflictKinds({}), []);
	assert.deepEqual(localGeo.conflictKinds({ phone: ['+1 555'] }), ['nap']);
	assert.deepEqual(localGeo.conflictKinds({ hours: [3] }), ['hours']);
	assert.deepEqual(localGeo.conflictKinds({ phone: ['x'], hours: [1, 2] }), ['nap', 'hours']);
});

test('mentionSimulation is elmo-shaped stub without Places text', () => {
	const sim = localGeo.mentionSimulation({
		placeId: 'ChIJx',
		mismatch: { hours: [3], address: '12 Main' },
	});
	assert.equal(sim.schema, 'geo-mention-conflict-v1');
	assert.equal(sim.hedgeRisk, 'high');
	assert.deepEqual(sim.conflictingFacts, ['nap', 'hours']);
	assert.ok(!JSON.stringify(sim).match(/Main|ChIJ/));
});

test('findings silent without placeId or mismatch', () => {
	assert.equal(collect(null).length, 0);
	assert.equal(collect({ ok: true, placeId: '', mismatch: {} }).length, 0);
	assert.equal(collect({ ok: true, placeId: 'ChIJ', mismatch: {} }).length, 0);
});

test('findings emit GEO local-geo-conflict for hours and NAP diffs', () => {
	const rows = collect({
		ok: true,
		placeId: 'ChIJhours',
		mismatch: { hours: [3], phone: ['+1 555-0100'] },
	});
	assert.equal(rows.length, 1);
	assert.equal(rows[0].topic, 'GEO');
	assert.equal(rows[0].key, 'local-geo-conflict');
	assert.match(english(rows[0].title), /hedge/i);
	assert.match(english(rows[0].evidence), /phone/i);
	assert.match(english(rows[0].evidence), /Wednesday|hours/i);
	assert.equal(rows[0].extra.simulation.hedgeRisk, 'high');
	assert.ok(!english(rows[0].evidence).includes('555-0100'));
});

test('insights wires local-geo-conflict when extras.local has ephemeral mismatch', () => {
	const out = insights.analyze({
		pages: [HOME],
		extras: {
			local: {
				ok: true,
				placeId: 'ChIJwire',
				by: 'website',
				status: 'OPERATIONAL',
				website: { present: true, sameSite: true, utm: true, http: false },
				mismatch: { hours: [1] },
			},
		},
	});
	const row = out.findings.find((f) => f.key === 'local-geo-conflict');
	assert.ok(row);
	assert.equal(row.area, 'GEO');
	assert.deepEqual(row.cases, ['SEO-05']);
	const seoHours = out.findings.find((f) => f.key === 'local-hours');
	assert.ok(seoHours);
});

test('insights stays silent on aligned local profile', () => {
	const out = insights.analyze({
		pages: [HOME],
		extras: {
			local: {
				ok: true,
				placeId: 'ChIJok',
				by: 'website',
				status: 'OPERATIONAL',
				website: { present: true, sameSite: true, utm: true, http: false },
				mismatch: {},
			},
		},
	});
	assert.equal(out.findings.some((f) => f.key === 'local-geo-conflict'), false);
});