const test = require('node:test');
const assert = require('node:assert/strict');
const rollupMod = require('../../functions/url-review-local-rollup');
const local = require('../../functions/url-review-local');

const f = (key, verdict, severity) => ({ key, verdict, severity, area: 'SEO' });

function record(id, host, localDoc, findings, extrasLocal) {
	const report = {
		id,
		host,
		insights: { findings },
		extras: extrasLocal ? { local: extrasLocal } : {},
	};
	return { id, report, local: localDoc };
}

test('hostRow keeps placeId and NAP field keys only, never mismatch text (#5193)', () => {
	const row = rollupMod.hostRow(
		record(
			'a1',
			'branch-one.example',
			{
				profile: true,
				issues: [
					{ key: 'local-nap', verdict: 'risk', severity: 'low' },
					{ key: 'local-utm', verdict: 'risk', severity: 'low' },
				],
			},
			[],
			{
				ok: true,
				placeId: 'ChIJbranch1',
				by: 'website',
				mismatch: { phone: ['+1 555 000 1111'], name: 'Branch One Dental' },
				website: { present: true, sameSite: true, utm: false },
			}
		)
	);
	assert.equal(row.placeId, 'ChIJbranch1');
	assert.deepEqual(row.napFields, ['name', 'phone']);
	assert.equal(row.utm, false);
	assert.ok(!JSON.stringify(row).includes('Branch One'));
	assert.ok(!JSON.stringify(row).includes('555'));
});

test('rollup builds byKey matrix and NAP/UTM drift across hosts', () => {
	const out = rollupMod.rollup([
		record(
			'r1',
			'a.example',
			{ profile: true, issues: [{ key: 'local-nap', verdict: 'risk', severity: 'low' }] },
			[],
			{ ok: true, placeId: 'p1', mismatch: { address: '123 Main' }, website: { utm: true } }
		),
		record(
			'r2',
			'b.example',
			{ profile: true, issues: [{ key: 'local-utm', verdict: 'risk', severity: 'low' }] },
			[],
			{ ok: true, placeId: 'p2', website: { utm: false } }
		),
		record('r3', 'c.example', { profile: false, issues: [{ key: 'local-profile', verdict: 'person', severity: 'low' }] }, []),
	]);
	assert.equal(out.hosts.length, 3);
	assert.equal(out.byKey['local-nap'].count, 1);
	assert.deepEqual(out.byKey['local-nap'].hosts, ['a.example']);
	assert.equal(out.byKey['local-utm'].count, 1);
	assert.equal(out.byKey['local-profile'].count, 1);
	assert.deepEqual(out.byKey['local-profile'].hosts, ['c.example']);
	assert.equal(out.napDrift.withProfile, 2);
	assert.equal(out.napDrift.withDrift, 1);
	assert.equal(out.napDrift.fields.address, 1);
	assert.equal(out.utmDrift.tagged, 1);
	assert.equal(out.utmDrift.missing, 1);
	assert.equal(out.utmDrift.consistent, false);
});

test('pick returns explicit report ids or newest paid row per watched host', () => {
	const rows = rollupMod.pick(
		[
			{ id: 'old', paid: true, createdAt: '2026-01-01', report: { host: 'shop.example', fetchedAt: '2026-01-01' } },
			{ id: 'new', paid: true, createdAt: '2026-02-01', report: { host: 'shop.example', fetchedAt: '2026-02-01' } },
			{ id: 'x', paid: true, report: { host: 'other.example' } },
		],
		['shop.example', 'missing.example']
	);
	assert.equal(rows.length, 2);
	assert.equal(rows.find((r) => rollupMod.bareHost(r.report.host) === 'shop.example').id, 'new');
	assert.equal(rollupMod.bareHost(rows.find((r) => !r.report.fetchedAt).report.host), 'missing.example');
	const byId = rollupMod.pick([{ id: 'z9', paid: true, report: { host: 'z.example' } }], [], {
		reportIds: ['z9'],
	});
	assert.equal(byId.length, 1);
	assert.equal(byId[0].id, 'z9');
});

test('batchMatch strips Places text and keeps placeId plus NAP field keys', async () => {
	const HOST = 'sonrisa.example.co';
	const DENTIST = {
		'@context': 'https://schema.org',
		'@type': 'Dentist',
		name: 'Clínica Dental Sonrisa',
		telephone: '+57 601 555 1234',
		address: {
			'@type': 'PostalAddress',
			streetAddress: 'Cra. 7 #71-21',
			addressLocality: 'Bogotá',
			addressCountry: 'CO',
		},
	};
	const inspect = require('../../functions/url-review-core').analyzeHtml(
		'<!doctype html><html><head><script type="application/ld+json">' +
			JSON.stringify(DENTIST) +
			'</script></head><body><a href="tel:+576015551234">x</a></body></html>',
		{},
		'https://' + HOST + '/'
	);
	const place = {
		id: 'ChIJsonrisa123',
		displayName: { text: 'Secret Maps Name' },
		formattedAddress: 'secret address',
		nationalPhoneNumber: 'secret phone',
		websiteUri: 'https://' + HOST + '/',
		businessStatus: 'OPERATIONAL',
		regularOpeningHours: { periods: [] },
	};
	const rows = await rollupMod.batchMatch([{ host: HOST, inspect }], {
		places: async () => ({ ok: true, places: [place] }),
		reach: async (url) => ({ status: 200, url, hops: 0 }),
	});
	assert.equal(rows.length, 1);
	assert.equal(rows[0].placeId, 'ChIJsonrisa123');
	assert.ok(!JSON.stringify(rows[0]).includes('Secret'));
	assert.ok(!JSON.stringify(rows[0]).includes('secret'));
});

test('jarvisPayload caps hosts and sets kind', () => {
	const base = rollupMod.rollup([
		record('1', 'one.example', { profile: true, issues: [] }, [], { ok: true, placeId: 'a' }),
	]);
	const payload = rollupMod.jarvisPayload(base, { shown: 1 });
	assert.equal(payload.ok, true);
	assert.equal(payload.kind, 'local-rollup');
	assert.equal(payload.hosts.length, 1);
	assert.equal(payload.more, 0);
	assert.equal(payload.byKey['local-profile'].count, 0);
});

test('sanitizeMatch mirrors lookup without query or mismatch values', () => {
	const row = rollupMod.sanitizeMatch('h.example', {
		ok: true,
		query: 'Secret business, 1 Main St',
		placeId: 'pid',
		by: 'phone',
		mismatch: { name: 'Secret' },
		website: { present: true, utm: false },
	});
	assert.equal(row.napFields[0], 'name');
	assert.ok(!row.query);
	assert.ok(!JSON.stringify(row).includes('Secret'));
});