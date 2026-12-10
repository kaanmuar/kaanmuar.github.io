'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const bundle = require('../../functions/url-review-capture-bundle');
const laneExtract = require('../../functions/url-review-capture-lane-extract');

const RICH = {
	version: bundle.BUNDLE_VERSION,
	dom: { html: '<html></html>', url: 'https://acme.test/' },
	har: { log: { entries: [{}, {}] } },
	storage: { cookies: [{ name: 'a' }], local: [], session: [] },
	console: [],
	screenshots: [],
};

const RICH_MEDIA = {
	...RICH,
	screenshots: [{ name: 'desktop.jpg' }, { name: 'mobile.jpg' }],
};

const RICH_PERF = {
	...RICH,
	console: [{ type: 'warning', text: 'Long task' }],
};

test('laneReady follows captureBundle summary lanes', () => {
	const sum = bundle.summarize(RICH);
	assert.equal(laneExtract.laneReady(sum, 'seo'), true);
	assert.equal(laneExtract.laneReady(sum, 'privacy'), true);
	assert.equal(laneExtract.laneReady(sum, 'media'), false);
	assert.equal(laneExtract.laneReady(null, 'seo'), false);
});

test('partsForLane uses mergeLaneHints defaults and overrides', () => {
	assert.deepEqual(laneExtract.partsForLane('privacy'), ['har', 'storage']);
	assert.deepEqual(laneExtract.partsForLane('seo', { seo: ['har', 'dom'] }), ['dom', 'har']);
});

test('extractForLane returns only hinted populated artifacts', () => {
	const row = laneExtract.extractForLane(RICH, 'privacy');
	assert.equal(row.ready, true);
	assert.deepEqual(Object.keys(row.artifacts).sort(), ['har', 'storage']);
	assert.equal(row.artifacts.storage.cookies.length, 1);

	const domOnly = laneExtract.extractForLane(RICH, 'seo');
	assert.equal(domOnly.ready, true);
	assert.deepEqual(Object.keys(domOnly.artifacts), ['dom']);

	const empty = bundle.emptyBundle();
	const miss = laneExtract.extractForLane(empty, 'seo');
	assert.equal(miss.ready, false);
	assert.deepEqual(miss.missing, ['dom']);

	const perfRow = laneExtract.extractForLane(RICH_PERF, 'perf');
	assert.equal(perfRow.ready, true);
	assert.deepEqual(Object.keys(perfRow.artifacts).sort(), ['console', 'dom', 'har']);
});

test('evidenceSuffix is empty until the lane is ready', () => {
	const sum = bundle.summarize(RICH);
	assert.match(laneExtract.evidenceSuffix(sum, 'seo'), /capture bundle/);
	assert.match(laneExtract.evidenceSuffix(sum, 'geo'), /capture bundle/);
	assert.match(laneExtract.evidenceSuffix(sum, 'forms'), /capture bundle/);
	assert.match(laneExtract.evidenceSuffix(sum, 'privacy'), /HAR entries/);
	const sumMedia = bundle.summarize(RICH_MEDIA);
	assert.equal(laneExtract.laneReady(sumMedia, 'media'), true);
	assert.match(laneExtract.evidenceSuffix(sumMedia, 'media'), /Viewport screenshots/);
	assert.match(laneExtract.evidenceSuffix(sumMedia, 'media'), /desktop 640×400/);
	assert.match(laneExtract.evidenceSuffix(sumMedia, 'media'), /mobile 390×844/);
	assert.equal(laneExtract.evidenceSuffix(sum, 'media'), '');
	const sumPerf = bundle.summarize(RICH_PERF);
	assert.equal(laneExtract.laneReady(sumPerf, 'perf'), true);
	assert.match(laneExtract.evidenceSuffix(sumPerf, 'perf'), /Performance capture in the bundle/);
	assert.match(laneExtract.evidenceSuffix(sumPerf, 'perf'), /2 HAR entries/);
	assert.match(laneExtract.evidenceSuffix(sumPerf, 'perf'), /1 console message/);
	assert.equal(laneExtract.evidenceSuffix(sum, 'perf'), '');
	const blank = bundle.summarize(bundle.emptyBundle());
	assert.equal(laneExtract.evidenceSuffix(blank, 'seo'), '');
	assert.equal(laneExtract.evidenceSuffix(blank, 'media'), '');
	assert.equal(laneExtract.evidenceSuffix(blank, 'perf'), '');
});

test('attachBundleNote and bundleAdd append once on first actionable finding', () => {
	const sum = {
		ok: true,
		lanes: { geo: { ready: true, parts: ['dom'], missing: [] } },
		counts: { domHtmlChars: 800 },
	};
	const withBundle = laneExtract.attachBundleNote(sum, 'geo');
	const rows = [];
	const add = (area, verdict, severity, key, title, evidence) => {
		rows.push({ area, verdict, key, evidence });
	};
	const geoAdd = laneExtract.bundleAdd(add, withBundle, 'GEO');
	geoAdd('GEO', 'pass', 'info', 'geo-pass', 't', 'plain pass evidence');
	geoAdd('GEO', 'fail', 'high', 'geo-fail', 't', 'plain fail evidence');
	geoAdd('GEO', 'risk', 'low', 'geo-risk', 't', 'plain risk evidence');
	assert.equal(rows[0].evidence, 'plain pass evidence');
	assert.match(rows[1].evidence, /plain fail evidence/);
	assert.match(rows[1].evidence, /capture bundle/i);
	assert.match(rows[1].evidence, /800/);
	assert.equal(rows[2].evidence, 'plain risk evidence');
});