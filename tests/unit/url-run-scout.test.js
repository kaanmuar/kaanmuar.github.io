'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const scout = require('../../functions/url-run-scout');

test('classifyProbe: readable canary is ok', () => {
	const v = scout.classifyProbe({ status: 200, html: '<html></html>', contentType: 'text/html' }, null);
	assert.equal(v.ok, true);
	assert.equal(v.level, 'ok');
});

test('classifyProbe: 403 without Chrome is bot-protection', () => {
	const v = scout.classifyProbe({ status: 403, challenge: true }, null);
	assert.equal(v.ok, false);
	assert.equal(v.level, 'bot-protection');
});

test('classifyProbe: 403 then Chrome readable recovers', () => {
	const v = scout.classifyProbe({ status: 403, challenge: true }, { ok: true, docStatus: 200 });
	assert.equal(v.ok, true);
	assert.equal(v.level, 'browser-read');
});

test('classifySoft: HTTP 403 soft preview', () => {
	const v = scout.classifySoft({ error: 'Forbidden', status: 403 });
	assert.equal(v.ok, false);
	assert.equal(v.level, 'soft-403');
});

test('classifyFailures: spike of bot-protection rows', () => {
	const now = Date.now();
	const rows = [1, 2, 3].map((i) => ({
		at: new Date(now - i * 60000).toISOString(),
		cause: 'bot-protection',
		url: 'https://example.com/' + i,
	}));
	const v = scout.classifyFailures(rows, now);
	assert.equal(v.ok, false);
	assert.equal(v.level, 'spike');
});

test('diagnose: healthy path', async () => {
	const out = await scout.run({
		probeRead: async () => ({ status: 200, html: '<html>ok</html>', contentType: 'text/html' }),
		softPreview: async () => ({ report: { id: 'abc', host: 'example.com' } }),
		canary: 'https://example.com/',
		now: Date.now(),
		dry: true,
		db: null,
	});
	assert.equal(out.ok, true);
	assert.match(out.summary, /^ok/);
});

test('diagnose: soft 403 files dry issue', async () => {
	const out = await scout.run({
		probeRead: async () => ({ status: 200, html: '<html>ok</html>', contentType: 'text/html' }),
		softPreview: async () => ({ error: 'Turnstile failed', status: 403 }),
		canary: 'https://example.com/',
		now: Date.now(),
		dry: true,
	});
	assert.equal(out.ok, false);
	assert.equal(out.level, 'soft-403');
	assert.equal(out.acted, 'dry:issue');
});
