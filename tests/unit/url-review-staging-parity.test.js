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

const resolveBaseline = (raw) => parity.resolveBaselineUrl(raw, core.preformatUrl);

test.describe('resolveBaselineUrl', () => {
	test('normalizes host casing and bare hosts to https', () => {
		assert.deepEqual(resolveBaseline('WWW.Example.COM/pricing'), {
			ok: true,
			url: 'https://www.example.com/pricing',
		});
		assert.deepEqual(resolveBaseline('example.com/pricing/'), {
			ok: true,
			url: 'https://example.com/pricing',
		});
	});

	test('strips a trailing slash on non-root paths only', () => {
		assert.equal(resolveBaseline('https://www.example.com/pricing/').url, 'https://www.example.com/pricing');
		assert.equal(resolveBaseline('https://www.example.com/').url, 'https://www.example.com/');
		assert.equal(parity.pathnameWithoutTrailingSlash('/docs/guide/'), '/docs/guide');
	});

	test('rejects credentialed and malformed URLs', () => {
		const cred = resolveBaseline('https://qa:secret@www.example.com/pricing');
		assert.equal(cred.ok, false);
		assert.match(cred.message, /without embedded credentials/i);
		const privateHost = resolveBaseline('https://localhost/');
		assert.equal(privateHost.ok, false);
		assert.match(privateHost.message, /public website/i);
		const junk = resolveBaseline('not a url');
		assert.equal(junk.ok, false);
	});

	test('falls back to empty when unset or whitespace', () => {
		assert.deepEqual(resolveBaseline(''), { ok: true, url: '' });
		assert.deepEqual(resolveBaseline('   '), { ok: true, url: '' });
		assert.deepEqual(resolveBaseline(), { ok: true, url: '' });
	});
});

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

test('runParityCompare returns null when baselineUrl is unset', async () => {
	const out = await parity.runParityCompare({
		baselineUrl: '',
		stagingInspect: core.analyzeHtml(SAMPLE({}), {}, 'https://staging.test/'),
		stagingStatus: 200,
		stagingUrl: 'https://staging.test/',
		inspectHtml: core.analyzeHtml,
		fetchBaseline: async () => {
			throw new Error('baseline fetch should not run');
		},
	});
	assert.equal(out, null);
});