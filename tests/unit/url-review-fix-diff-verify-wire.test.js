'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const wire = require('../../functions/url-review-fix-diff-verify-wire');
const fixDiffDesk = require('../../functions/url-review-fix-diff-desk');
const indexnowDesk = require('../../functions/url-review-indexnow-desk');

const testAssertPublic = async () => '93.184.215.14';

const KEY = 'a'.repeat(32);
const NOW = Date.parse('2026-12-09T20:00:00Z');
const HTML = '<!doctype html><html><head><title>t</title></head><body><h1>ok</h1></body></html>';

function assertVerifyLoopContract(loop, phase) {
	assert.equal(loop.phase, phase);
	assert.match(loop.at, /^\d{4}-\d{2}-\d{2}T/);
	assert.equal(typeof loop.capture.ok, 'boolean');
	assert.ok(Array.isArray(loop.capture.urls));
	assert.ok(Array.isArray(loop.capture.summaries));
	for (const summary of loop.capture.summaries) {
		assert.equal(typeof summary.ok, 'boolean');
		assert.equal(typeof summary.domHtmlChars, 'number');
	}
	if (loop.indexnow != null) {
		assert.equal(typeof loop.indexnow.attempted, 'boolean');
	}
}

function packDb(packId, row) {
	const data = { [fixDiffDesk.COLLECTION]: new Map([[packId, row]]) };
	return {
		data,
		collection: (name) => ({
			doc: (id) => ({
				get: async () => ({ exists: data[name].has(id), data: () => data[name].get(id) }),
				update: async (patch) => data[name].set(id, Object.assign({}, data[name].get(id), patch)),
			}),
		}),
	};
}

test('wireEligible is off without URL_REVIEW_FIX_DIFF_VERIFY', () => {
	assert.equal(wire.wireEligible({}, {}), false);
	assert.equal(wire.wireEligible({}, { URL_REVIEW_FIX_DIFF_VERIFY: '0' }), false);
	assert.equal(wire.wireEligible({ passive: true }, { URL_REVIEW_FIX_DIFF_VERIFY: '1' }), false);
	assert.equal(wire.wireEligible({ softPreview: true }, { URL_REVIEW_FIX_DIFF_VERIFY: '1' }), false);
	assert.equal(wire.wireEligible({ fixDiffVerify: { enabled: true } }, { URL_REVIEW_FIX_DIFF_VERIFY: '0' }), false);
	assert.equal(wire.wireEligible({}, { URL_REVIEW_FIX_DIFF_VERIFY: '1' }), true);
	assert.equal(wire.wireEligible({ fixDiffVerify: { enabled: true } }, {}), true);
	assert.equal(wire.ENV_KEY, 'URL_REVIEW_FIX_DIFF_VERIFY');
});

test('contentGapIndexNowEligible follows URL_REVIEW_INDEXNOW_CONTENT_GAP and hooks', () => {
	assert.equal(wire.contentGapIndexNowEligible({}, {}), false);
	assert.equal(wire.contentGapIndexNowEligible({ URL_REVIEW_INDEXNOW_CONTENT_GAP: '0' }, {}), false);
	assert.equal(wire.contentGapIndexNowEligible({ URL_REVIEW_INDEXNOW_CONTENT_GAP: '1' }, {}), true);
	assert.equal(wire.contentGapIndexNowEligible({}, { fixDiffVerify: { indexNowContentGap: false } }), false);
	assert.equal(wire.contentGapIndexNowEligible({}, { fixDiffVerify: { indexNowContentGap: true } }), true);
	assert.equal(wire.CONTENT_GAP_ENV_KEY, 'URL_REVIEW_INDEXNOW_CONTENT_GAP');
});

test('bundleFromPage matches minimal capture_bundle contract', () => {
	const bundle = wire.bundleFromPage('https://shop.example.com/llms.txt', 200, HTML, 'https://shop.example.com/llms.txt');
	assert.equal(bundle.version, wire.BUNDLE_VERSION);
	assert.deepEqual(bundle.har, null);
	assert.deepEqual(bundle.storage, { cookies: [], local: [], session: [] });
	assert.deepEqual(bundle.console, []);
	assert.deepEqual(bundle.screenshots, []);
	assert.equal(bundle.dom.html, HTML);
	assert.equal(bundle.dom.url, 'https://shop.example.com/llms.txt');
	const empty = wire.summarizeBundle(wire.bundleFromPage('https://x/', 404, '', 'https://x/'));
	assert.equal(empty.ok, false);
	assert.equal(empty.domHtmlChars, 0);
});

test('capturePackUrls builds capture_bundle-shaped dom from fetch', async () => {
	const fetchFn = async (url) => ({
		status: 200,
		url,
		text: async () => HTML,
		headers: { get: () => 'text/html' },
	});
	const pack = { id: 'p1', host: 'shop.example.com', kind: 'git', path: 'llms.txt', status: 'pending' };
	const out = await wire.capturePackUrls(pack, { fetch: fetchFn, assertPublic: testAssertPublic });
	assert.equal(out.ok, true);
	assert.equal(out.urls[0], 'https://shop.example.com/llms.txt');
	assert.equal(out.captures[0].bundle.version, wire.BUNDLE_VERSION);
	assert.ok(out.captures[0].summary.domHtmlChars > 0);
});

test('afterApprove pings IndexNow desk when pack approved and desk flag on', async () => {
	const data = {
		[fixDiffDesk.COLLECTION]: new Map(),
		[indexnowDesk.DEDUPE_COLLECTION]: new Map(),
		[indexnowDesk.RATE_COLLECTION]: new Map(),
	};
	const packBody = fixDiffDesk.recordFromBody(
		{
			kind: 'git',
			findingId: 'geo-llms',
			path: 'llms.txt',
			after: 'fixed',
			host: 'shop.example.com',
		},
		NOW
	);
	data[fixDiffDesk.COLLECTION].set('p1', Object.assign({}, packBody, { status: 'approved' }));
	const store = (name) => {
		if (!data[name]) data[name] = new Map();
		return data[name];
	};
	const db = {
		collection: (name) => ({
			doc: (id) => ({
				get: async () => {
					const bag = store(name);
					return { exists: bag.has(id), data: () => bag.get(id) };
				},
				update: async (patch) => store(name).set(id, Object.assign({}, store(name).get(id), patch)),
				set: async (patch, _opts) => store(name).set(id, Object.assign({}, store(name).get(id), patch)),
			}),
			add: async (row) => {
				const id = 'evt-' + store(name).size;
				store(name).set(id, row);
				return { id };
			},
		}),
		runTransaction: async (fn) =>
			fn({
				get: async (ref) => ref.get(),
				set: async (ref, patch, opts) => ref.set(patch, opts),
			}),
	};
	const calls = [];
	const fetchFn = async (url) => {
		calls.push(url);
		if (String(url).includes('.txt')) {
			return { status: 200, url, text: async () => KEY, headers: { get: () => 'text/plain' } };
		}
		if (String(url).includes('indexnow')) {
			return { status: 202, text: async () => '' };
		}
		return { status: 200, url, text: async () => HTML, headers: { get: () => 'text/html' } };
	};
	const lines = [];
	const out = await wire.afterApprove(
		db,
		{ id: 'p1', host: 'shop.example.com', kind: 'git', path: 'llms.txt', status: 'approved' },
		{
			env: { URL_REVIEW_FIX_DIFF_VERIFY: '1', URL_REVIEW_INDEXNOW_DESK: '1' },
			key: KEY,
			fetch: fetchFn,
			assertPublic: testAssertPublic,
			nowMs: NOW,
			note: (t) => lines.push(t),
		}
	);
	assert.equal(out.ok, true);
	assert.equal(out.indexnow.desk.ok, true);
	assert.equal(out.indexnow.desk.indexnow, 202);
	assert.ok(out.telemetry && out.telemetry.counters.submitted === 1);
	assert.equal(out.telemetry.rows[0].event, 'fix_diff_verify_indexnow_submitted');
	assert.ok(calls.some((u) => String(u).includes('indexnow')));
	const row = data[fixDiffDesk.COLLECTION].get('p1');
	assertVerifyLoopContract(row.verifyLoop, 'approve');
	assert.equal(row.verifyLoop.indexnow.attempted, true);
	assert.equal(row.verifyLoop.indexnow.desk.ok, true);
	assert.ok(row.verifyLoop.telemetry && row.verifyLoop.telemetry.counters.submitted === 1);
});

test('maybeIndexNow skips desk and content-gap when IndexNow flags are off', async () => {
	let indexNowCalls = 0;
	const fetchFn = async (url) => {
		if (String(url).includes('indexnow')) indexNowCalls += 1;
		return { status: 200, url, text: async () => HTML, headers: { get: () => 'text/html' } };
	};
	const captureOut = {
		ok: true,
		urls: ['https://shop.example.com/llms.txt'],
		captures: [{ url: 'https://shop.example.com/llms.txt', status: 200, body: HTML, ok: true }],
	};
	const out = await wire.maybeIndexNow(
		{ id: 'p1', host: 'shop.example.com', kind: 'git', path: 'llms.txt', status: 'approved' },
		captureOut,
		{
			env: { URL_REVIEW_INDEXNOW_DESK: '0', URL_REVIEW_INDEXNOW_CONTENT_GAP: '0' },
			key: KEY,
			fetch: fetchFn,
		}
	);
	assert.equal(out.attempted, false);
	assert.equal(out.reason, 'not-eligible');
	assert.equal(out.desk, null);
	assert.equal(out.contentGap, null);
	assert.equal(indexNowCalls, 0);
});

test('afterApprove and afterEnqueue return null when verify wire is off or passive', async () => {
	const simpleDb = {
		collection: () => ({
			doc: () => ({
				get: async () => ({ exists: false, data: () => null }),
				update: async () => {},
			}),
		}),
	};
	const approved = { id: 'p0', host: 'shop.example.com', kind: 'git', path: 'llms.txt', status: 'approved' };
	assert.equal(await wire.afterApprove(simpleDb, approved, { env: {} }), null);
	assert.equal(await wire.afterApprove(simpleDb, approved, { env: { URL_REVIEW_FIX_DIFF_VERIFY: '1' }, hooks: { passive: true } }), null);
	assert.equal(
		await wire.afterEnqueue(simpleDb, { enqueued: [{ id: 'p0' }] }, { env: { URL_REVIEW_FIX_DIFF_VERIFY: '1' }, hooks: { passive: true } }),
		null
	);
	assert.equal(await wire.afterEnqueue(simpleDb, { enqueued: [{ id: 'p0' }] }, { env: {} }), null);
	assert.equal(wire.logFor(null), 'Fix-diff verify: skipped (opt-in off).');
});

test('runForPack persists capture_bundle summaries on verifyLoop for enqueue phase', async () => {
	const packId = 'p3';
	const db = packDb(packId, {
		kind: 'git',
		findingId: 'geo-llms',
		path: 'llms.txt',
		host: 'shop.example.com',
		status: 'pending',
	});
	const fetchFn = async (url) => ({
		status: 200,
		url,
		text: async () => HTML,
		headers: { get: () => 'text/html' },
	});
	const out = await wire.runForPack(
		db,
		{ id: packId, host: 'shop.example.com', kind: 'git', path: 'llms.txt', status: 'pending' },
		{
			env: { URL_REVIEW_FIX_DIFF_VERIFY: '1', URL_REVIEW_INDEXNOW_DESK: '0', URL_REVIEW_INDEXNOW_CONTENT_GAP: '0' },
			key: KEY,
			fetch: fetchFn,
			assertPublic: testAssertPublic,
			phase: 'enqueue',
		}
	);
	assert.equal(out.phase, 'enqueue');
	assert.equal(out.capture.ok, true);
	assert.equal(out.indexnow.attempted, false);
	assert.equal(out.indexnow.reason, 'not-eligible');
	const loop = db.data[fixDiffDesk.COLLECTION].get(packId).verifyLoop;
	assertVerifyLoopContract(loop, 'enqueue');
	assert.equal(loop.capture.summaries[0].domHtmlChars, HTML.length);
	assert.equal(loop.indexnow.attempted, false);
});

test('afterEnqueue only captures when verify on (no desk ping for pending)', async () => {
	const data = { [fixDiffDesk.COLLECTION]: new Map() };
	data[fixDiffDesk.COLLECTION].set('p2', {
		kind: 'git',
		findingId: 'geo-llms',
		path: 'llms.txt',
		host: 'shop.example.com',
		status: 'pending',
	});
	const db = {
		collection: (name) => ({
			doc: (id) => ({
				get: async () => ({ exists: data[name].has(id), data: () => data[name].get(id) }),
				update: async (patch) => data[name].set(id, Object.assign({}, data[name].get(id), patch)),
			}),
		}),
	};
	let indexNowCalls = 0;
	const fetchFn = async (url) => {
		if (String(url).includes('indexnow')) indexNowCalls += 1;
		return { status: 200, url, text: async () => HTML, headers: { get: () => 'text/html' } };
	};
	const batch = await wire.afterEnqueue(db, { enqueued: [{ id: 'p2', kind: 'git', findingId: 'geo-llms' }] }, {
		env: { URL_REVIEW_FIX_DIFF_VERIFY: '1', URL_REVIEW_INDEXNOW_DESK: '1' },
		key: KEY,
		fetch: fetchFn,
		assertPublic: testAssertPublic,
	});
	assert.equal(batch.results.length, 1);
	assert.equal(batch.results[0].capture.ok, true);
	assert.equal(indexNowCalls, 0);
});