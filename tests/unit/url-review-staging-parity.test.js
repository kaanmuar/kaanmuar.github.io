/**
 * Staging vs production parity (#5026).
 *
 *   node --test tests/unit/url-review-staging-parity.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const parity = require('../../functions/url-review-staging-parity');
const core = require('../../functions/url-review-core');

const SAMPLE = (overrides) =>
	'<html><head>' +
	(overrides.canonical ? '<link rel="canonical" href="' + overrides.canonical + '">' : '') +
	(overrides.robots ? '<meta name="robots" content="' + overrides.robots + '">' : '') +
	(overrides.schema || '') +
	'</head><body><h1>Hi</h1></body></html>';

test('snapshot flags noindex and canonical from analyzeHtml', () => {
	const snap = parity.snapshotFromInspect(
		core.analyzeHtml(SAMPLE({ canonical: 'https://prod.test/', robots: 'noindex' }), {}, 'https://staging.test/'),
		200,
		'https://staging.test/'
	);
	assert.equal(snap.noindex, true);
	assert.equal(snap.canonicalMissing, false);
	assert.equal(snap.canonical, 'https://prod.test/');
});

test('diffSnapshots flags staging noindex when production is indexable', () => {
	const staging = parity.snapshotFromInspect(
		core.analyzeHtml(SAMPLE({ robots: 'noindex' }), {}, 'https://staging.test/'),
		200,
		'https://staging.test/'
	);
	const baseline = parity.snapshotFromInspect(core.analyzeHtml(SAMPLE({}), {}, 'https://prod.test/'), 200, 'https://prod.test/');
	const diff = parity.diffSnapshots(staging, baseline);
	assert.ok(diff.regressions.some((row) => row.kind === 'noindex-on-baseline-only'));
});

test('diffSnapshots flags missing canonical and schema shift', () => {
	const staging = parity.snapshotFromInspect(
		core.analyzeHtml(
			SAMPLE({
				schema: '<script type="application/ld+json">{"@type":"WebPage"}</script>',
			}),
			{},
			'https://staging.test/'
		),
		200,
		'https://staging.test/'
	);
	const baseline = parity.snapshotFromInspect(
		core.analyzeHtml(
			SAMPLE({
				canonical: 'https://prod.test/page',
				schema: '<script type="application/ld+json">{"@type":"Organization"}</script>',
			}),
			{},
			'https://prod.test/page'
		),
		200,
		'https://prod.test/page'
	);
	const diff = parity.diffSnapshots(staging, baseline);
	assert.ok(diff.regressions.some((row) => row.kind === 'canonical-missing-on-staging'));
	assert.ok(diff.regressions.some((row) => row.kind === 'schema-types-shift'));
});

test('runParityCompare uses fetchBaseline outside staging lock', async () => {
	const out = await parity.runParityCompare({
		baselineUrl: 'https://prod.test/',
		stagingInspect: core.analyzeHtml(SAMPLE({ canonical: 'https://prod.test/' }), {}, 'https://staging.test/'),
		stagingStatus: 200,
		stagingUrl: 'https://staging.test/',
		inspectHtml: core.analyzeHtml,
		fetchBaseline: async () => ({
			status: 200,
			headers: {},
			body: SAMPLE({ canonical: 'https://prod.test/' }),
			url: 'https://prod.test/',
		}),
	});
	assert.equal(out.ok, true);
	assert.equal(out.regressions.length, 0);
});