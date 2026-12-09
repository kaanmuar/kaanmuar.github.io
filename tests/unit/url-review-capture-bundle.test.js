'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const bundle = require('../../functions/url-review-capture-bundle');

test('emptyBundle matches the shared five-part shape', () => {
	const b = bundle.emptyBundle();
	assert.deepEqual(Object.keys(b).sort(), [...bundle.PARTS].sort());
	assert.equal(bundle.validate(b).ok, true);
	assert.deepEqual(b.storage, { cookies: [], local: [], session: [] });
	assert.deepEqual(b.console, []);
	assert.deepEqual(b.screenshots, []);
});

test('validate rejects missing keys and bad field types', () => {
	const bad = { dom: 1, har: null, storage: {}, console: [], screenshots: [] };
	const result = bundle.validate(bad);
	assert.equal(result.ok, false);
	assert.match(result.errors.join(' '), /dom must be null or an object/);

	const missing = { dom: null, har: null, console: [], screenshots: [] };
	assert.equal(bundle.validate(missing).ok, false);
});

test('validate accepts populated dom, har, and screenshot rows', () => {
	const full = {
		dom: { html: '<!doctype html><title>x</title>', url: 'https://acme.test/' },
		har: { log: { version: '1.2', entries: [] } },
		storage: { cookies: [{ name: 'a' }], local: [], session: [] },
		console: [{ type: 'warning', text: 'mixed content' }],
		screenshots: [{ name: 'viewport.png', width: 390, height: 844 }],
	};
	assert.deepEqual(bundle.validate(full), { ok: true, errors: [] });
});

test('mergeLaneHints unions defaults with overrides in PARTS order', () => {
	const merged = bundle.mergeLaneHints(bundle.DEFAULT_LANE_HINTS, {
		seo: ['har', 'dom'],
		privacy: ['console'],
	});
	assert.deepEqual(merged.seo, ['dom', 'har']);
	assert.deepEqual(merged.privacy, ['har', 'storage', 'console']);
	assert.deepEqual(merged.perf, bundle.DEFAULT_LANE_HINTS.perf);
});

test('mergeLaneHints ignores unknown artifact names', () => {
	const merged = bundle.mergeLaneHints({ forms: ['dom', 'not-a-part', 'dom'] });
	assert.deepEqual(merged.forms, ['dom']);
});