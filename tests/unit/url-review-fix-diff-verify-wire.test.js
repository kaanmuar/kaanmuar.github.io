'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const wire = require('../../functions/url-review-fix-diff-verify-wire');
const fixDiffDesk = require('../../functions/url-review-fix-diff-desk');

const testAssertPublic = async () => '93.184.215.14';

const KEY = 'a'.repeat(32);
const NOW = Date.parse('2026-12-09T20:00:00Z');
const HTML = '<!doctype html><html><head><title>t</title></head><body><h1>ok</h1></body></html>';

test('wireEligible is off without URL_REVIEW_FIX_DIFF_VERIFY', () => {
	assert.equal(wire.wireEligible({}, { URL_REVIEW_FIX_DIFF_VERIFY: '0' }), false);
	assert.equal(wire.wireEligible({ passive: true }, { URL_REVIEW_FIX_DIFF_VERIFY: '1' }), false);
	assert.equal(wire.wireEligible({ fixDiffVerify: { enabled: true } }, { URL_REVIEW_FIX_DIFF_VERIFY: '0' }), false);
	assert.equal(wire.wireEligible({}, { URL_REVIEW_FIX_DIFF_VERIFY: '1' }), true);
	assert.equal(wire.ENV_KEY, 'URL_REVIEW_FIX_DIFF_VERIFY');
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
	const data = { [fixDiffDesk.COLLECTION]: new Map() };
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
	const db = {
		collection: (name) => ({
			doc: (id) => ({
				get: async () => ({ exists: data[name].has(id), data: () => data[name].get(id) }),
				update: async (patch) => data[name].set(id, Object.assign({}, data[name].get(id), patch)),
			}),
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
	assert.ok(calls.some((u) => String(u).includes('indexnow')));
	const row = data[fixDiffDesk.COLLECTION].get('p1');
	assert.ok(row.verifyLoop && row.verifyLoop.phase === 'approve');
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