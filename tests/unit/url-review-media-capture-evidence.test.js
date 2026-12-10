'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const bundle = require('../../functions/url-review-capture-bundle');
const mediaEvidence = require('../../functions/url-review-media-capture-evidence');
const laneExtract = require('../../functions/url-review-capture-lane-extract');
const MEDIA_READY = {
	ok: true,
	lanes: { media: { ready: true, parts: ['dom', 'screenshots'], missing: [] } },
	counts: { screenshots: 2 },
};

test('viewportShotLabels derives viewport sizes from screenshot count', () => {
	const labels = mediaEvidence.viewportShotLabels(MEDIA_READY);
	assert.deepEqual(labels, ['desktop 640×400', 'mobile 390×844']);
});

test('viewportShotLabels prefers structured screenshot rows when present', () => {
	const labels = mediaEvidence.viewportShotLabels({
		...MEDIA_READY,
		counts: { screenshots: 1 },
		screenshots: [{ name: 'custom.jpg', viewport: 'mobile', width: 400, height: 800 }],
	});
	assert.deepEqual(labels, ['mobile 400×800']);
});

test('mediaEvidenceSuffix uses some(list,4) and includes viewport sizes', () => {
	const sum = bundle.summarize({
		version: bundle.BUNDLE_VERSION,
		dom: { html: '<x/>', url: 'https://a.test/' },
		screenshots: [{ name: 'desktop.jpg' }, { name: 'mobile.jpg' }],
	});
	const suffix = mediaEvidence.mediaEvidenceSuffix(sum);
	assert.match(suffix, /Viewport screenshots/);
	assert.match(suffix, /desktop 640×400/);
	assert.match(suffix, /mobile 390×844/);
	assert.equal(suffix, laneExtract.mediaEvidenceSuffix(sum));
});

test('mediaEvidenceSuffix is empty when media lane is not ready', () => {
	const sum = bundle.summarize(bundle.emptyBundle());
	assert.equal(mediaEvidence.mediaEvidenceSuffix(sum), '');
});