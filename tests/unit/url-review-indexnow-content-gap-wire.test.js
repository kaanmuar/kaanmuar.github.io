const test = require('node:test');
const assert = require('node:assert/strict');
const wire = require('../../functions/url-review-indexnow-content-gap-wire');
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

const REPORT = {
	ownerProof: { kind: 'credentials', how: '', host: 'shop.example.com', checked: false },
	contentGap: {
		rows: [{ path: '/gap', action: 'write-manually' }],
	},
};

test('wireEligible requires owner proof and URL_REVIEW_INDEXNOW_CONTENT_GAP=1', () => {
	assert.equal(wire.wireEligible({ indexNowKey: KEY }, { URL_REVIEW_INDEXNOW_CONTENT_GAP: '1' }, null, {}), false);
	assert.equal(
		wire.wireEligible({ indexNowKey: KEY, passive: true }, { URL_REVIEW_INDEXNOW_CONTENT_GAP: '1' }, REPORT.ownerProof, REPORT),
		false
	);
	assert.equal(
		wire.wireEligible({ indexNowKey: KEY }, { URL_REVIEW_INDEXNOW_CONTENT_GAP: '1' }, REPORT.ownerProof, REPORT),
		true
	);
	assert.equal(gap.ENV_KEY, 'URL_REVIEW_INDEXNOW_CONTENT_GAP');
});

test('attachAfterReview returns null when the gate is closed', async () => {
	const out = await wire.attachAfterReview({
		hooks: { indexNowKey: KEY },
		report: REPORT,
		proof: REPORT.ownerProof,
		origin: ORIGIN,
		fetch: async () => reply(''),
		env: {},
	});
	assert.equal(out, null);
});

test('attachAfterReview pings and logs when opted in with owner proof', async () => {
	const lines = [];
	const fetchFn = async (url, init) => {
		if (url.endsWith(KEY + '.txt')) {
			assert.equal(init && init.redirect, 'manual');
			return reply(KEY, 200);
		}
		if (url === INDEXNOW) return reply('', 200);
		throw new Error('unexpected');
	};
	const out = await wire.attachAfterReview({
		hooks: { indexNowKey: KEY },
		report: REPORT,
		proof: REPORT.ownerProof,
		origin: ORIGIN,
		note: (text) => lines.push(text),
		fetch: fetchFn,
		assertPublic: publicOk,
		env: { URL_REVIEW_INDEXNOW_CONTENT_GAP: '1' },
	});
	assert.equal(out.ok, true);
	assert.ok(lines.some((line) => /IndexNow content-gap: pinged 1 URL/.test(line)));
	assert.deepEqual(out.urls, [ORIGIN + '/gap']);
});