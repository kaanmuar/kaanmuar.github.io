'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../functions/url-review-core');

test('landingSource keeps arm and agency tags (#4652)', () => {
	const landing = core.landingSource({
		query: '?utm_source=outreach&arm=hook-client&agency=acme.agency&agencyName=Acme+Agency&noise=1',
		referrerHost: 'mail.google.com',
	});
	assert.match(landing.query, /arm=hook-client/);
	assert.match(landing.query, /agency=acme\.agency/);
	assert.match(landing.query, /utm_source=outreach/);
	assert.equal(landing.referrerHost, 'mail.google.com');
});

test('experimentArmFromQuery and agencyHostFromQuery (#4652)', () => {
	assert.equal(core.experimentArmFromQuery('?arm=logo-on'), 'logo-on');
	assert.equal(core.experimentArmFromQuery('?utm_campaign=price-in'), 'price-in');
	assert.equal(core.agencyHostFromQuery('?agency=https://www.acme.agency/path'), 'acme.agency');
	assert.equal(core.agencyHostFromQuery('?agency=notahost'), '');
});

test('validateSoftPreview stores experimentArm + agencyHost', () => {
	const intake = core.validateSoftPreview({
		url: 'https://client.example/',
		landing: { query: '?arm=hook-client&agency=shop.agency&agencyName=Shop' },
		deviceId: 'abcd',
		lang: 'en',
	});
	assert.equal(intake.errors.length, 0);
	assert.equal(intake.value.experimentArm, 'hook-client');
	assert.equal(intake.value.agencyHost, 'shop.agency');
});
