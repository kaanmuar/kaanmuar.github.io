'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const local = require('../../functions/url-review-local');
const core = require('../../functions/url-review-core');
const fixPack = require('../../functions/url-review-fix-pack');

const HOST = 'sonrisa.example.co';
const URL_ = 'https://' + HOST + '/';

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
	openingHoursSpecification: [
		{ dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], opens: '09:00', closes: '18:00' },
		{ dayOfWeek: 'Saturday', opens: '09:00', closes: '13:00' },
	],
};

function page(ld, body) {
	const script = ld ? '<script type="application/ld+json">' + JSON.stringify(ld) + '</script>' : '';
	return core.analyzeHtml(
		'<!doctype html><html lang="es-CO"><head><title>Clínica Dental Sonrisa | Bogotá</title>' +
			script +
			'</head><body><h1>Sonrisa</h1>' +
			(body || '') +
			'</body></html>',
		{},
		URL_
	);
}

test('buildFixPack emits valid JSON-LD and llms.txt from site facts only (#5188)', () => {
	const inspect = page(DENTIST, '<a href="tel:+576015551234">Llámanos</a>');
	const facts = fixPack.factsFromInspect(inspect);
	assert.ok(facts);
	const pack = fixPack.buildFixPack({
		host: HOST,
		facts,
		findings: [{ key: 'local-nap' }, { key: 'local-utm' }],
		lang: 'es',
	});
	assert.ok(pack.jsonLd);
	const text = JSON.stringify(pack.jsonLd);
	assert.doesNotThrow(() => JSON.parse(text));
	assert.equal(pack.jsonLd['@type'], 'Dentist');
	assert.match(pack.jsonLd.name, /Sonrisa/);
	assert.match(pack.llmsTxt, /^# /);
	assert.match(pack.llmsTxt, /\[Home\]/);
	assert.ok(pack.notes.length >= 2);
	assert.match(pack.notes[1], /corchetes|placeholder/i);
});

test('utmWebsiteUrl encodes query parameters for Maps organic (#5188)', () => {
	const url = fixPack.utmWebsiteUrl('www.' + HOST, { campaign: 'maps promo' });
	const parsed = new URL(url);
	assert.equal(parsed.hostname, HOST);
	assert.equal(parsed.searchParams.get('utm_source'), 'google');
	assert.equal(parsed.searchParams.get('utm_medium'), 'organic');
	assert.equal(parsed.searchParams.get('utm_campaign'), 'maps promo');
	assert.match(url, /utm_campaign=maps\+promo|utm_campaign=maps%20promo/);
});

test('buildFixPack works with no Places fields and fills placeholders (#5188)', () => {
	const pack = fixPack.buildFixPack({ host: HOST, facts: {}, findings: ['local-profile'], lang: 'en' });
	const text = JSON.stringify(pack.jsonLd);
	for (const forbidden of ['ChIJ', 'formattedAddress', 'displayName', 'nationalPhone', 'placeId'])
		assert.ok(!text.includes(forbidden), forbidden);
	assert.match(pack.jsonLd.name, /\[Your business name\]/);
	assert.ok(pack.utmWebsiteUrl.startsWith('https://' + HOST + '/'));
});

test('factsFromReport reads the home page inspect block', () => {
	const inspect = page(DENTIST);
	const report = { host: HOST, pages: [{ path: '/', depth: 0, inspect }] };
	const facts = fixPack.factsFromReport(report);
	assert.equal(facts.name, local.signals(inspect).name);
});

test('attachLocalFixPack adds pack on the client copy only', () => {
	const inspect = page(DENTIST);
	const report = {
		host: HOST,
		pages: [{ path: '/', depth: 0, inspect }],
		insights: { findings: [{ key: 'local-nap', verdict: 'risk' }] },
	};
	const out = core.attachLocalFixPack(report, 'en');
	assert.ok(out.localFixPack);
	assert.ok(!report.localFixPack);
});