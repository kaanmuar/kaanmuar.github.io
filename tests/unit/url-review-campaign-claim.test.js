'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const claim = require('../../functions/url-review-campaign-claim');

const RID = 'a'.repeat(32);
const RID2 = 'b'.repeat(32);
const NOW = Date.parse('2026-12-08T18:00:00.000Z');

function fakeDb(seed) {
	const docs = new Map();
	for (const [col, rows] of Object.entries(seed || {})) {
		for (const [id, data] of Object.entries(rows || {})) docs.set(col + '/' + id, Object.assign({}, data));
	}
	let chain = Promise.resolve();
	const refOf = (col, id) => ({ id, path: col + '/' + id, _col: col });
	const snap = (path) => ({
		exists: docs.has(path),
		id: path.split('/').pop(),
		data: () => Object.assign({}, docs.get(path)),
	});
	return {
		docs,
		collection: (col) => ({
			doc: (id) => refOf(col, id),
		}),
		runTransaction(fn) {
			const run = chain.then(async () => {
				const writes = [];
				const tx = {
					get: async (ref) => snap(ref.path),
					set: (ref, data, opts) =>
						writes.push(() => {
							const prior = docs.get(ref.path) || {};
							docs.set(
								ref.path,
								opts && opts.merge ? Object.assign({}, prior, data) : Object.assign({}, data)
							);
						}),
				};
				const out = await fn(tx);
				writes.forEach((write) => write());
				return out;
			});
			chain = run.catch(() => {});
			return run;
		},
	};
}

function unpaid(extra) {
	return Object.assign(
		{
			id: RID,
			email: 'ana@example.com',
			status: 'complete',
			paid: false,
			free: false,
			report: { host: 'example.com', insights: { findings: [] } },
		},
		extra || {}
	);
}

test('campaign is on by default through the Dec 2026 window', () => {
	assert.equal(claim.active({ BLOW_PUSH_FREE_FIRST: '' }, NOW), true);
	assert.equal(claim.active({}, NOW), true);
	assert.equal(claim.active({ BLOW_PUSH_FREE_FIRST: 'off' }, NOW), false);
	assert.equal(claim.active({ BLOW_PUSH_FREE_FIRST: 'on' }, NOW), true);
	assert.equal(claim.active({ BLOW_PUSH_FREE_FIRST_UNTIL: '2026-01-01T00:00:00.000Z' }, NOW), false);
});

test('soft preview and already-paid rows are ineligible', () => {
	assert.equal(claim.eligible(unpaid({ softPreview: true })), false);
	assert.equal(claim.eligible(unpaid({ paid: true })), false);
	assert.equal(claim.eligible(unpaid({ free: true })), false);
	assert.equal(claim.eligible(unpaid({ passId: 'p1' })), false);
	assert.equal(claim.eligible(unpaid()), true);
});

test('first claim marks once without permanently unlocking the stored report (#5231)', async () => {
	const row = unpaid();
	const db = fakeDb({ url_reviews: { [RID]: row } });
	const first = await claim.claim(db, { email: 'Ana@Example.com', reportId: RID, row, now: NOW });
	assert.equal(first.ok, true);
	assert.equal(first.again, false);
	assert.equal(first.grant, 'once');
	const stored = db.docs.get('url_reviews/' + RID);
	assert.equal(stored.paid, false);
	assert.equal(stored.free, false);
	const marker = db.docs.get(claim.COL + '/' + claim.claimId(claim.CAMPAIGN, 'ana@example.com'));
	assert.equal(marker.reportId, RID);
	assert.equal(marker.grant, 'once');

	const again = await claim.claim(db, { email: 'ana@example.com', reportId: RID, row: unpaid(), now: NOW });
	assert.equal(again.ok, true);
	assert.equal(again.again, true);

	const other = await claim.claim(db, {
		email: 'ana@example.com',
		reportId: RID2,
		row: unpaid({ id: RID2 }),
		now: NOW,
	});
	assert.equal(other.ok, false);
	assert.equal(other.why, 'used');
});

test('wrong owner and missing email do not claim', async () => {
	const row = unpaid();
	const db = fakeDb({ url_reviews: { [RID]: row } });
	assert.equal((await claim.claim(db, { email: 'bob@example.com', reportId: RID, row, now: NOW })).why, 'owner');
	assert.equal((await claim.claim(db, { email: '', reportId: RID, row, now: NOW })).why, 'email');
	assert.equal(
		(
			await claim.claim(db, {
				email: 'ana@example.com',
				reportId: RID,
				row,
				now: NOW,
				env: { BLOW_PUSH_FREE_FIRST: 'off' },
			})
		).why,
		'off'
	);
});
