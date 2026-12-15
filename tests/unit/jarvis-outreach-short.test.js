const test = require('node:test');
const assert = require('node:assert/strict');
const outreach = require('../../functions/jarvis-outreach');

test('probeShortWorker: 302 to qalabreview campaign marks live', async () => {
	const fetchFn = async () => ({
		status: 302,
		headers: {
			get: (k) =>
				k === 'location'
					? 'https://qalabreview.com/qa-review.html?utm_source=qalabreview&utm_campaign=yt&utm_medium=web'
					: null,
		},
	});
	const out = await outreach.probeShortWorker(fetchFn);
	assert.equal(out.live, true);
	assert.equal(out.status, 302);
});

test('probeShortWorker: robots-like 200 without redirect is not live', async () => {
	const fetchFn = async () => ({
		status: 200,
		headers: { get: () => null },
	});
	const out = await outreach.probeShortWorker(fetchFn);
	assert.equal(out.live, false);
	assert.equal(out.status, 200);
});

test('probeShortWorker: network error is not live', async () => {
	const out = await outreach.probeShortWorker(async () => {
		throw new Error('timeout');
	});
	assert.equal(out.live, false);
	assert.equal(out.status, 0);
});
