'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const media = require('../../functions/url-review-media');
const { english, EN } = require('../../functions/url-review-findings-en');

const page = (body, head = '') =>
	`<!doctype html><html lang="en"><head><title>t</title>${head}</head><body>${body}</body></html>`;

function runFindings(report) {
	const rows = [];
	const add = (...args) => rows.push(args);
	const out = media.findings(report, add);
	return { rows, keys: rows.map((row) => row[3]), out };
}

test('analyze flags linked images with empty alt and wide embeds in the HTML', () => {
	const html = page(`
<a href="/product"><img src="/hero.jpg" alt="" width="800"></a>
<p><img src="/ok.png" alt="Diagram" width="200"></p>
<video width="640" src="/clip.mp4"></video>`);
	const report = media.analyze(html);
	assert.equal(report.altLink.count, 1);
	assert.ok(report.altLink.samples[0].includes('hero'));
	assert.equal(report.wide.count, 2);
});

test('analyze stays quiet on decorative standalone images', () => {
	const report = media.analyze(page('<img src="/dot.gif" alt="" width="12" height="12">'));
	assert.equal(report.altLink.count, 0);
	assert.equal(report.wide.count, 0);
});

test('mergeBrowsedImages dedupes by src and lists every page path', () => {
	const rows = media.mergeBrowsedImages({
		start: { finalPath: '/', images: [{ src: 'https://x.test/a.jpg', bytes: 40000, nw: 800, nh: 600, w: 200, h: 150 }] },
		pages: [
			{
				path: '/about',
				images: [{ src: 'https://x.test/a.jpg', bytes: 40000, nw: 800, nh: 600, w: 200, h: 150 }],
			},
			{
				path: '/blog',
				images: [{ src: 'https://x.test/b.jpg', bytes: 50000, nw: 900, nh: 600, w: 100, h: 80, mime: 'image/jpeg' }],
			},
		],
	});
	assert.equal(rows.length, 2);
	const shared = rows.find((row) => row.src.includes('a.jpg'));
	assert.deepEqual(shared.pages.sort(), ['/', '/about']);
});

test('findings raises pf-cls when many images lack dimensions on the start page', () => {
	const { keys, rows } = runFindings({ imgNoSize: 5, images: [] });
	assert.ok(keys.includes('pf-cls'));
	const row = rows.find((r) => r[3] === 'pf-cls');
	assert.deepEqual([row[0], row[1], row[2]], ['Performance', 'risk', 'low']);
	assert.match(english(row[4]), /5 images have no width or height/);
});

test('findings reports oversized browsed images with pf-img-size', () => {
	const { keys, rows } = runFindings({
		imgNoSize: 0,
		images: [
			{
				src: 'https://shop.test/big.jpg',
				pages: ['/'],
				bytes: 120000,
				nw: 2000,
				nh: 1000,
				w: 400,
				h: 200,
				mime: 'image/jpeg',
				top: 0,
				fold: 800,
				lazy: false,
				lcp: false,
			},
		],
	});
	assert.ok(keys.includes('pf-img-size'));
	const row = rows.find((r) => r[3] === 'pf-img-size');
	assert.equal(row[1], 'risk');
	assert.match(english(row[5]), /could be saved/);
});

test('findings adds media-alt-link without duplicating missing-alt axe coverage', () => {
	const { keys, rows } = runFindings({
		imgNoSize: 0,
		images: [],
		html: { altLink: { count: 2, samples: ['img[logo.svg]', 'img[banner.png]'] }, wide: { count: 0, samples: [] } },
	});
	assert.ok(keys.includes('media-alt-link'));
	assert.ok(!keys.includes('a11y-alt'));
	const row = rows.find((r) => r[3] === 'media-alt-link');
	assert.match(english(row[5]), /alt=""/);
});

test('findings skips media-wide when the phone pass already overflowed', () => {
	const { keys } = runFindings({
		imgNoSize: 0,
		images: [],
		mobile: { width: 390, overflow: 40, offenders: ['div.wide'] },
		html: { altLink: { count: 0, samples: [] }, wide: { count: 2, samples: ['img[width=900]'] } },
	});
	assert.ok(!keys.includes('media-wide'));
});

test('English strings exist for new media finding keys', () => {
	assert.ok(EN['media-alt-link.title_other']);
	assert.ok(EN['media-wide.evidence']);
	assert.ok(EN['media-bundle.shots']);
});

test('findings appends viewport shot labels when capture bundle media lane is ready', () => {
	const captureBundle = {
		ok: true,
		lanes: { media: { ready: true, parts: ['dom', 'screenshots'], missing: [] } },
		counts: { screenshots: 2 },
	};
	const { rows } = runFindings({
		imgNoSize: 0,
		images: [],
		captureBundle,
		mobile: { width: 390, overflow: 0 },
		html: { altLink: { count: 0, samples: [] }, wide: { count: 1, samples: ['img[hero.jpg] width=900'] } },
	});
	const row = rows.find((r) => r[3] === 'media-wide');
	assert.ok(row);
	assert.match(english(row[5]), /desktop 640×400/);
	assert.match(english(row[5]), /mobile 390×844/);
});

test('findings leaves media-wide evidence unchanged without capture bundle', () => {
	const { rows } = runFindings({
		imgNoSize: 0,
		images: [],
		mobile: { width: 390, overflow: 0 },
		html: { altLink: { count: 0, samples: [] }, wide: { count: 1, samples: ['img[hero.jpg] width=900'] } },
	});
	const row = rows.find((r) => r[3] === 'media-wide');
	assert.ok(row);
	assert.doesNotMatch(english(row[5]), /capture bundle/i);
});