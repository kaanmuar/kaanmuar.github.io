const test = require('node:test');
const assert = require('node:assert/strict');
const gap = require('../../functions/url-review-indexnow-content-gap');

const ORIGIN = 'https://shop.example.com';
const KEY = 'abc123def456';
const INDEXNOW = 'https://api.indexnow.org/indexnow';

const publicOk = async () => '93.184.215.14';

const reply = (body, status = 200) => ({
	ok: status >= 200 && status < 300,
	status,
	text: async () => (typeof body === 'string' ? body : ''),
});

const GAP_REPORT = {
	ownerProof: { kind: 'site', how: 'dns', host: 'shop.example.com', checked: true },
	contentGap: {
		summary: { pages: 3, keep: 1, merge: 1, redirect: 1, 'write-manually': 0 },
		rows: [
			{ path: '/', action: 'keep' },
			{ path: '/dup', action: 'merge' },
			{ path: '/thin', action: 'redirect' },
		],
	},
};

test('URL_REVIEW_INDEXNOW_CONTENT_GAP is documented in functions/.env.example with prod default 1 (#4894)', () => {
	const text = require('node:fs').readFileSync(
		require('node:path').join(__dirname, '../../functions/.env.example'),
		'utf8'
	);
	assert.match(text, /^URL_REVIEW_INDEXNOW_CONTENT_GAP=1$/m);
	assert.match(text, /url-review-ops-flags\.md/);
});

test('enabled is off by default and on with URL_REVIEW_INDEXNOW_CONTENT_GAP=1', () => {
	assert.equal(gap.enabled({ env: {} }), false);
	assert.equal(gap.enabled({ env: { URL_REVIEW_INDEXNOW_CONTENT_GAP: '1' } }), true);
	assert.equal(gap.enabled({ env: { URL_REVIEW_INDEXNOW_CONTENT_GAP: '1' }, enabled: false }), false);
	assert.equal(gap.ENV_KEY, 'URL_REVIEW_INDEXNOW_CONTENT_GAP');
});

test('ownerProofGate rejects missing proof and accepts report.ownerProof', () => {
	assert.equal(gap.ownerProofGate(null, {}), null);
	assert.equal(gap.ownerProofGate({ kind: '' }, { ownerProof: { kind: '' } }), null);
	assert.deepEqual(gap.ownerProofGate(null, GAP_REPORT).kind, 'site');
	assert.deepEqual(gap.ownerProofGate({ kind: 'own', how: '', checked: false }, null).kind, 'own');
});

test('urlsFromContentGap skips keep rows and caps URLs', () => {
	const many = {
		contentGap: {
			rows: Array.from({ length: 15 }, (_, i) => ({ path: '/p' + i, action: i === 0 ? 'keep' : 'merge' })),
		},
	};
	const out = gap.urlsFromContentGap(many, ORIGIN, 5);
	assert.equal(out.urls.length, 5);
	assert.equal(out.capped, 9);
	assert.ok(out.urls.every((u) => new URL(u).origin === 'https://shop.example.com'));
	assert.deepEqual(gap.urlsFromContentGap(GAP_REPORT, ORIGIN, 10).urls, [
		ORIGIN + '/dup',
		ORIGIN + '/thin',
	]);
});

test('urlsFromContentGap falls back to seo-content-gap finding pages', () => {
	const report = {
		insights: {
			findings: [{ key: 'seo-content-gap', pages: ['/orphan', '/other'] }],
		},
	};
	assert.deepEqual(gap.urlsFromContentGap(report, ORIGIN, 10).urls, [ORIGIN + '/orphan', ORIGIN + '/other']);
});

test('pingContentGap does not call IndexNow without owner proof', async () => {
	let calls = 0;
	const out = await gap.pingContentGap({
		env: { URL_REVIEW_INDEXNOW_CONTENT_GAP: '1' },
		enabled: true,
		fetch: async () => {
			calls += 1;
			return reply('');
		},
		origin: ORIGIN,
		key: KEY,
		report: { contentGap: GAP_REPORT.contentGap },
	});
	assert.equal(out.reason, 'no-owner-proof');
	assert.equal(calls, 0);
});

test('pingContentGap verifies key and posts content-gap URLs', async () => {
	let posted;
	const fetchFn = async (url, init) => {
		if (url.endsWith(KEY + '.txt')) {
			assert.equal(init && init.redirect, 'manual');
			return reply(KEY, 200);
		}
		if (url === INDEXNOW) {
			posted = JSON.parse(init.body);
			return reply('', 202);
		}
		throw new Error('unexpected ' + url);
	};
	const out = await gap.pingContentGap({
		env: { URL_REVIEW_INDEXNOW_CONTENT_GAP: '1' },
		enabled: true,
		fetch: fetchFn,
		assertPublic: publicOk,
		origin: ORIGIN,
		key: KEY,
		report: GAP_REPORT,
		proof: { kind: 'site', how: 'dns', checked: true },
	});
	assert.equal(out.ok, true);
	assert.equal(out.indexnow, 202);
	assert.equal(out.submitted, 2);
	assert.deepEqual(posted.urlList, [ORIGIN + '/dup', ORIGIN + '/thin']);
});