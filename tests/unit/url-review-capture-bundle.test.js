'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const bundle = require('../../functions/url-review-capture-bundle');

test('emptyBundle matches version plus shared five-part shape', () => {
	const b = bundle.emptyBundle();
	assert.equal(b.version, bundle.BUNDLE_VERSION);
	assert.deepEqual(bundle.REQUIRED_KEYS.slice().sort(), ['console', 'dom', 'har', 'screenshots', 'storage', 'version'].sort());
	assert.deepEqual(Object.keys(b).sort(), bundle.REQUIRED_KEYS.slice().sort());
	assert.equal(bundle.validate(b).ok, true);
	assert.deepEqual(b.storage, { cookies: [], local: [], session: [] });
	assert.deepEqual(b.console, []);
	assert.deepEqual(b.screenshots, []);
});

test('validate returns typed errors for missing keys and bad field types', () => {
	const bad = {
		version: bundle.BUNDLE_VERSION,
		dom: 1,
		har: null,
		storage: { cookies: [], local: [], session: [] },
		console: [],
		screenshots: [],
	};
	const result = bundle.validate(bad);
	assert.equal(result.ok, false);
	assert.deepEqual(result.errors[0], {
		type: 'invalid_type',
		path: 'dom',
		message: 'dom must be null or an object',
	});

	const missing = { dom: null, har: null, console: [], screenshots: [] };
	const miss = bundle.validate(missing);
	assert.equal(miss.ok, false);
	assert.ok(miss.errors.some((row) => row.type === 'missing_key' && row.path === 'version'));
	assert.ok(miss.errors.some((row) => row.type === 'missing_key' && row.path === 'storage'));
});

test('validate enforces bundle version', () => {
	const base = bundle.emptyBundle();
	assert.equal(bundle.validate({ ...base, version: 2 }).errors[0].type, 'unsupported_version');
	assert.equal(bundle.validate({ ...base, version: '1' }).errors[0].type, 'invalid_type');
});

test('validate accepts populated dom, har, and screenshot rows', () => {
	const full = {
		version: bundle.BUNDLE_VERSION,
		dom: { html: '<!doctype html><title>x</title>', url: 'https://acme.test/' },
		har: { log: { version: '1.2', entries: [] } },
		storage: { cookies: [{ name: 'a' }], local: [], session: [] },
		console: [{ type: 'warning', text: 'mixed content' }],
		screenshots: [{ name: 'viewport.png', width: 390, height: 844 }],
	};
	assert.deepEqual(bundle.validate(full), { ok: true, errors: [] });
});

test('validate requires storage sub-arrays', () => {
	const row = bundle.validate({
		version: bundle.BUNDLE_VERSION,
		dom: null,
		har: null,
		storage: { cookies: [] },
		console: [],
		screenshots: [],
	});
	assert.equal(row.ok, false);
	assert.ok(row.errors.some((e) => e.path === 'storage.local' && e.type === 'missing_key'));
});

test('summarize reports lane readiness, counts, and warnings', () => {
	const empty = bundle.summarize(bundle.emptyBundle());
	assert.equal(empty.ok, true);
	assert.equal(empty.counts.domHtmlChars, 0);
	assert.equal(empty.lanes.seo.ready, false);
	assert.equal(empty.lanes.seo.missing.join(','), 'dom');
	assert.ok(empty.warnings.some((w) => w.includes('seo lane')));

	const rich = {
		version: bundle.BUNDLE_VERSION,
		dom: { html: '<html></html>', url: 'https://acme.test/' },
		har: { log: { entries: [{}, {}] } },
		storage: { cookies: [{ name: 'a' }], local: [{ k: 'v' }], session: [] },
		console: [{ type: 'error', text: 'boom' }],
		screenshots: [{ name: 'vp.png' }],
	};
	const sum = bundle.summarize(rich);
	assert.equal(sum.ok, true);
	assert.equal(sum.counts.domHtmlChars, 13);
	assert.equal(sum.counts.harEntries, 2);
	assert.equal(sum.counts.cookies, 1);
	assert.equal(sum.lanes.seo.ready, true);
	assert.equal(sum.lanes.privacy.ready, true);
	assert.equal(sum.warnings.length, 0);
});

test('summarize marks ok false when validate fails', () => {
	const row = bundle.summarize(null);
	assert.equal(row.ok, false);
	assert.ok(row.warnings[0].includes('bundle invalid'));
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