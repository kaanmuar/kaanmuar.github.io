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

test('bundleFromBrowserStart assembles dom, har, storage, console, and screenshots', () => {
	const tinyJpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGfAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//Z', 'base64').toString('base64');
	const built = bundle.bundleFromBrowserStart({
		start: {
			url: 'https://acme.test/',
			finalUrl: 'https://acme.test/',
			finalPath: '/',
			html: '<!doctype html><title>Acme</title>',
			waterfall: [{ started: 0, url: 'https://acme.test/', status: 200 }],
		},
		consoleRows: [{ type: 'error', text: 'TypeError: x is not a function' }],
		storage: { cookies: [{ name: 'sid' }], local: [{ key: 'theme' }], session: [] },
		shots: { desktop: 'data:image/jpeg;base64,' + tinyJpeg },
	});
	assert.equal(bundle.validate(built).ok, true);
	const sum = bundle.summarize(built);
	assert.equal(sum.lanes.media.ready, true);
	assert.equal(sum.lanes.seo.ready, true);
	assert.equal(sum.counts.screenshots, 1);
});

test('consoleRowsFromRecorder maps error samples', () => {
	const rows = bundle.consoleRowsFromRecorder({ state: { errors: ['boom', 'again'] } });
	assert.deepEqual(rows, [
		{ type: 'error', text: 'boom' },
		{ type: 'error', text: 'again' },
	]);
});

test('packCaptureBundleZip lists bundle.json and screenshot paths', () => {
	const tinyJpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGfAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//Z', 'base64').toString('base64');
	const raw = bundle.bundleFromBrowserStart({
		start: { url: 'https://acme.test/', html: '<html></html>', finalPath: '/' },
		storage: bundle.emptyBundle().storage,
		shots: { desktop: 'data:image/jpeg;base64,' + tinyJpeg },
	});
	const zip = bundle.packCaptureBundleZip(raw);
	assert.ok(zip.bytes > 80);
	assert.deepEqual(zip.entries, ['bundle.json', 'screenshots/desktop.jpg']);
	const { unzipSync, strFromU8 } = require('fflate');
	const files = unzipSync(Buffer.from(zip.base64, 'base64'));
	assert.ok(files['bundle.json']);
	const parsed = JSON.parse(strFromU8(files['bundle.json']));
	assert.equal(parsed.version, bundle.BUNDLE_VERSION);
	assert.equal(parsed.screenshots[0].name, 'desktop.jpg');
	assert.equal(parsed.screenshots[0].base64, undefined);
});

test('domFromBrowserStart truncates oversized html', () => {
	const huge = 'a'.repeat(bundle.CAPTURE_DOM_HTML_MAX + 99);
	const dom = bundle.domFromBrowserStart({ html: huge, url: 'https://acme.test/', finalUrl: 'https://acme.test/' });
	assert.equal(dom.html.length, bundle.CAPTURE_DOM_HTML_MAX);
	assert.equal(dom.htmlCut, true);
});

test('fetchCaptureUrl rejects a redirect hop to link-local metadata', async () => {
	const core = require('../../functions/url-review-core');
	const fetchFn = async (url) => {
		if (String(url).startsWith('https://example.com/')) {
			return {
				status: 302,
				headers: { get: (name) => (name === 'location' ? 'https://169.254.169.254/latest/meta-data/' : '') },
			};
		}
		return { status: 200, url, headers: { get: () => 'text/html' }, text: async () => '<html></html>' };
	};
	const out = await bundle.fetchCaptureUrl('https://example.com/', {
		fetch: fetchFn,
		normalizeUrl: core.normalizeUrl,
		assertPublic: async () => '93.184.215.14',
	});
	assert.equal(out.ok, false);
	assert.ok(['redirect-invalid', 'redirect-private'].includes(out.reason));
});

test('fetchCaptureUrl allows a two-hop https chain to www', async () => {
	const core = require('../../functions/url-review-core');
	const publicOk = async (host) => {
		if (host === 'example.com' || host === 'www.example.com') return '93.184.215.14';
		throw new Error('That host points at a private address.');
	};
	const fetchFn = async (url) => {
		if (url === 'https://example.com/') {
			return {
				status: 302,
				headers: { get: (name) => (name === 'location' ? 'https://www.example.com/' : '') },
			};
		}
		return { status: 200, url, headers: { get: () => 'text/html' }, text: async () => '<html>ok</html>' };
	};
	const out = await bundle.fetchCaptureUrl('https://example.com/', {
		fetch: fetchFn,
		normalizeUrl: core.normalizeUrl,
		assertPublic: publicOk,
	});
	assert.equal(out.ok, true);
	assert.equal(out.url, 'https://www.example.com/');
	assert.equal(out.hops, 1);
	assert.match(out.body, /ok/);
});

test('fetchCaptureUrl rejects more than five redirect hops', async () => {
	const publicOk = async () => '93.184.215.14';
	let n = 0;
	const fetchFn = async (url) => {
		n += 1;
		if (n <= 6) {
			return {
				status: 302,
				headers: { get: () => 'https://hop' + n + '.public.test/' },
			};
		}
		return { status: 200, url, headers: { get: () => 'text/html' }, text: async () => '<html></html>' };
	};
	const normalizeUrl = (raw) => {
		const parsed = new URL(raw);
		if (!parsed.hostname.endsWith('.public.test') && parsed.hostname !== 'public.test') {
			throw new Error('Enter a valid https URL.');
		}
		parsed.hash = '';
		return parsed;
	};
	const out = await bundle.fetchCaptureUrl('https://public.test/', {
		fetch: fetchFn,
		normalizeUrl,
		assertPublic: publicOk,
	});
	assert.equal(out.ok, false);
	assert.equal(out.reason, 'too-many-redirects');
});

test('fetchCaptureUrl rejects an oversized response body', async () => {
	const publicOk = async () => '93.184.215.14';
	const fetchFn = async (url) => ({
		status: 200,
		url,
		headers: {
			get: (name) => (name === 'content-type' ? 'text/html' : name === 'content-length' ? String(bundle.CAPTURE_FETCH_BODY_MAX + 1) : ''),
		},
		text: async () => 'x',
	});
	const out = await bundle.fetchCaptureUrl('https://public.test/', {
		fetch: fetchFn,
		normalizeUrl: (raw) => {
			const parsed = new URL(raw);
			parsed.hash = '';
			return parsed;
		},
		assertPublic: publicOk,
	});
	assert.equal(out.ok, false);
	assert.equal(out.reason, 'oversized-body');
});

test('outboundFetch rejects GET redirect to link-local metadata', async () => {
	const publicOk = async (host) => {
		if (host === '169.254.169.254') throw new Error('That address is not a public website.');
		return '93.184.215.14';
	};
	let calls = 0;
	const rawFetch = async (url, init) => {
		calls += 1;
		assert.equal(init && init.redirect, 'manual');
		if (calls === 1) {
			return {
				status: 302,
				headers: { get: (name) => (String(name).toLowerCase() === 'location' ? 'http://169.254.169.254/' : null) },
				text: async () => '',
			};
		}
		return { status: 200, text: async () => 'ok' };
	};
	const fetchFn = bundle.outboundFetch(rawFetch, { assertPublic: publicOk });
	const res = await fetchFn('https://example.com/key.txt');
	assert.equal(res.ok, false);
	assert.equal(res.status, 0);
});