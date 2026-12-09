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
});

test('evidenceSuffix is empty until the lane is ready', () => {
	const sum = bundle.summarize(RICH);
	assert.match(laneExtract.evidenceSuffix(sum, 'seo'), /capture bundle/);
	assert.match(laneExtract.evidenceSuffix(sum, 'privacy'), /HAR entries/);
	const blank = bundle.summarize(bundle.emptyBundle());
	assert.equal(laneExtract.evidenceSuffix(blank, 'seo'), '');
});