const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const noncyber = require('../../functions/url-review-fix-diff-noncyber');
const wire = require('../../functions/url-review-fix-diff-wire');
const fixDiffDesk = require('../../functions/url-review-fix-diff-desk');

const FIXTURES = path.join(__dirname, '../fixtures/fix-diff-wire');
const NOW = Date.parse('2026-11-26T15:00:00Z');

function load(name) {
	return JSON.parse(fs.readFileSync(path.join(FIXTURES, name), 'utf8'));
}

test('DEFAULT_NONCYBER_KEYS matches wire default SEO enqueue slice', () => {
	assert.deepEqual(noncyber.DEFAULT_NONCYBER_KEYS, [
		'geo-llms',
		'seo-title-missing',
		'seo-description-missing',
		'seo-canonical-missing',
	]);
	assert.deepEqual(wire.DEFAULT_SEO_KEYS, noncyber.DEFAULT_NONCYBER_KEYS);
});

test('implemented builders still match wire fixtures (#4391)', () => {
	const llms = wire.packBodiesFromReport(load('report-geo-llms.json'), {});
	assert.equal(llms.length, 1);
	assert.equal(llms[0].path, 'llms.txt');

	const titles = wire.packBodiesFromReport(load('report-title-missing.json'), {});
	assert.equal(titles.length, 1);
	assert.equal(titles[0].kind, 'cms');
});

test('deferred pf-lcp stub is CMS draft when key is opted in (#4946)', () => {
	const report = {
		id: 'abc',
		host: 'example.com',
		finalUrl: 'https://example.com/',
		insights: {
			findings: [
				{
					key: 'pf-lcp',
					id: 'F-pf',
					verdict: 'fail',
					title: 'LCP is slow',
					evidence: 'Largest paint at 4.2s on /',
				},
			],
		},
	};
	const bodies = wire.packBodiesFromReport(report, { fixDiffEnqueue: { keys: ['pf-lcp'] } });
	assert.equal(bodies.length, 1);
	assert.equal(bodies[0].kind, 'cms');
	assert.equal(bodies[0].stub, true);
	assert.equal(bodies[0].track, 'perf');
	assert.match(bodies[0].bodyHtml, /Fix-diff stub/);
	assert.match(bodies[0].note, /Deferred non-cyber/);
	const row = fixDiffDesk.recordFromBody(bodies[0], NOW);
	assert.equal(row.cmsPayload.status, 'draft');
});

test('deferred hooks cover origins/forms/media/an-banner tracks', () => {
	const tracks = new Set(Object.values(noncyber.DEFERRED_PACK_HOOKS).map((h) => h.track));
	for (const track of ['origins', 'forms', 'media', 'analytics', 'perf', 'seo']) {
		assert.ok(tracks.has(track), 'missing track ' + track);
	}
	assert.ok(noncyber.DEFERRED_PACK_KEYS.includes('an-banner-choice'));
	assert.ok(noncyber.PACK_BUILDERS['seo-broken-links']);
});

test('packDeferredStub returns null for unknown keys', () => {
	const out = noncyber.packDeferredStub('not-a-key', { key: 'not-a-key' }, {
		host: 'x.test',
		origin: 'https://x.test',
		reportId: 'r',
	});
	assert.equal(out, null);
});

test('HIGH_FREQUENCY_NONCYBER_KEYS have deterministic CMS builders (#4986)', () => {
	for (const key of noncyber.HIGH_FREQUENCY_NONCYBER_KEYS) {
		assert.ok(noncyber.IMPLEMENTED_PACK_BUILDERS[key], key);
		assert.ok(wire.PACK_BUILDERS[key], 'wire ' + key);
		assert.equal(typeof wire.PACK_BUILDERS[key], 'function');
	}
	assert.deepEqual(noncyber.HIGH_FREQUENCY_NONCYBER_KEYS, [
		'forms-label',
		'forms-submit',
		'an-origins-cookies',
		'an-origins',
	]);
});

test('forms-label pack lists samples from finding or extras.formsUx (#4986)', () => {
	const ctx = {
		host: 'example.com',
		origin: 'https://example.com',
		reportId: 'abc',
		extras: {
			formsUx: {
				label: {
					samples: { none: ['input[name=email]'], placeholder: [], orphan: [] },
				},
			},
		},
	};
	const body = noncyber.packForFormsLabel(
		{
			key: 'forms-label',
			id: 'F-forms',
			verdict: 'risk',
			evidence: '2 of 4 fields lack labels',
			fix: 'Add a visible label for each field.',
		},
		ctx
	);
	assert.equal(body.kind, 'cms');
	assert.match(body.bodyHtml, /input\[name=email\]/);
	assert.match(body.bodyHtml, /Recommended fix/);
	const wired = wire.packBodiesFromReport(
		{
			id: 'abc',
			host: 'example.com',
			finalUrl: 'https://example.com/',
			insights: {
				findings: [
					{
						key: 'forms-label',
						id: 'F-forms',
						verdict: 'risk',
						evidence: '2 of 4 fields lack labels',
						fix: 'Add a visible label for each field.',
					},
				],
				extras: ctx.extras,
			},
		},
		{ fixDiffEnqueue: { keys: ['forms-label'] } }
	);
	assert.equal(wired.length, 1);
	assert.equal(wired[0].stub, undefined);
});

test('an-origins-cookies pack lists cookie hosts from finding.hosts (#4986)', () => {
	const body = noncyber.packForAnOriginsCookies(
		{
			key: 'an-origins-cookies',
			id: 'F-cookies',
			verdict: 'risk',
			hosts: ['tags.example', 'cdn.vendor.net'],
			evidence: 'Two outside hosts set cookies before any choice.',
			fix: 'Block each tag until consent.',
		},
		{ host: 'shop.test', origin: 'https://shop.test', reportId: 'r1', extras: {} }
	);
	assert.equal(body.kind, 'cms');
	assert.match(body.bodyHtml, /tags\.example/);
	assert.match(body.bodyHtml, /cdn\.vendor\.net/);
});