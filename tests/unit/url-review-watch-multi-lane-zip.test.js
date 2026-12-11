/**
 * Soft-go (#5007, parent #4992 / #4904): once every AM lane zip generator is in js/qa-review-watch.js,
 * a paid report with seo+geo+perf+forms+privacy+media cases must list every lane Playwright spec in the zip.
 *
 *   node --test tests/unit/url-review-watch-multi-lane-zip.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const watchCases = require('../../functions/url-review-watch');
const watch = require('../../js/qa-review-watch.js');

const HOST = 'shop.example.com';
const BASE = 'https://' + HOST;

const LANE_GENERATORS = [
	'playwrightSeo',
	'playwrightGeo',
	'playwrightPerf',
	'playwrightForms',
	'playwrightPrivacy',
	'playwrightMedia',
];
const LANE_PLAYWRIGHT_SPECS = [
	'playwright/qa-lab-seo.spec.js',
	'playwright/qa-lab-geo.spec.js',
	'playwright/qa-lab-perf.spec.js',
	'playwright/qa-lab-forms.spec.js',
	'playwright/qa-lab-privacy.spec.js',
	'playwright/qa-lab-media.spec.js',
];

const watchSource = fs.readFileSync(path.join(__dirname, '../../js/qa-review-watch.js'), 'utf8');
const multiLaneZipsReady = LANE_GENERATORS.every((name) => watchSource.includes('function ' + name));

const finding = (key, verdict, extra) =>
	Object.assign(
		{
			id: 'ml-' + key,
			key,
			area: 'Security',
			verdict,
			severity: verdict === 'fail' ? 'high' : 'medium',
			title: key + ' title',
			evidence: '',
			fix: '',
		},
		extra
	);

const LANE_OPEN = {
	seo: [
		finding('seo-title-missing', 'fail', { area: 'SEO', pages: ['/', '/about'] }),
		finding('seo-sitemap', 'risk', { area: 'SEO' }),
	],
	geo: [
		finding('geo-crawlers', 'fail', { area: 'GEO' }),
		finding('geo-llms', 'risk', { area: 'GEO', pages: ['/llms.txt'] }),
	],
	perf: [
		finding('perf-head-order', 'risk', { area: 'Performance' }),
		finding('perf-carbon', 'risk', { area: 'Performance' }),
	],
	forms: [
		finding('forms-label', 'fail', { area: 'Forms', pages: ['/'] }),
		finding('ux-overflow', 'risk', { area: 'Forms' }),
	],
	media: [
		finding('pf-img-size', 'fail', { area: 'Media', pages: ['/', '/about'] }),
		finding('media-alt-link', 'risk', { area: 'Media' }),
		finding('pf-cls', 'risk', { area: 'Media', pages: ['/'] }),
	],
};

const EXTRAS = {
	hackSigns: { domain: 'example.com', search: { rows: [] }, pages: [], links: [] },
};

const CTX = {
	host: HOST,
	base: BASE,
	browser: {
		ok: true,
		origins: { count: 1, hosts: [{ host: 'tags.example', scripts: 1, frames: 0, cookies: 0 }] },
	},
};

function paidMultiLaneReport() {
	const built = watchCases.build(
		[].concat(
			LANE_OPEN.seo,
			LANE_OPEN.geo,
			LANE_OPEN.perf,
			LANE_OPEN.forms,
			[{ id: 'priv1', key: 'an-origins', verdict: 'risk', severity: 'low' }],
			LANE_OPEN.media
		),
		EXTRAS,
		CTX
	);
	return Object.assign({ id: 'rep-multi-lane', host: HOST, finalUrl: BASE + '/', cases: [], watch: built });
}

test(
	'paid watch zip with every lane case lists all lane Playwright specs (#4992, #4904)',
	{
		skip: multiLaneZipsReady
			? false
			: 'TODO #4992: AM lane zip generators (playwrightSeo/geo/forms/privacy/media) not merged yet',
	},
	() => {
		const built = paidMultiLaneReport();
		assert.deepEqual(built.watch.cases.map((item) => item.kind), [
			'seo',
			'geo',
			'perf',
			'forms',
			'privacy',
			'media',
		]);

		const paths = watch.files(built).map((file) => file.path);
		const playwrightSpecs = paths.filter((file) => file.startsWith('playwright/') && file.endsWith('.spec.js'));
		assert.deepEqual(
			playwrightSpecs.sort(),
			LANE_PLAYWRIGHT_SPECS.slice().sort(),
			'zip must include every lane spec and no extra playwright/*.spec.js fallthrough'
		);

		const flowText = paths.includes('.github/workflows/qa-lab-watch.yml')
			? watch.files(built).find((file) => file.path === '.github/workflows/qa-lab-watch.yml').content
			: '';
		LANE_PLAYWRIGHT_SPECS.forEach((spec) => {
			assert.ok(paths.includes(spec), spec + ' missing from zip');
			assert.ok(flowText.indexOf(spec) !== -1, spec + ' missing from workflow browser job');
		});

		const readme = watch.files(built).find((file) => file.path === 'README.md').content;
		LANE_PLAYWRIGHT_SPECS.forEach((spec) =>
			assert.ok(readme.indexOf(spec) !== -1, spec + ' missing from README run list')
		);
	}
);