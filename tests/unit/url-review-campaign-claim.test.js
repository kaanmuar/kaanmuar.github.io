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
							docs.set(ref.path, opts && opts.merge ? Object.assign({}, prior, data) : Object.assign({}, data));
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

test('campaign is off unless explicitly on (#5231); unpaid reopen stays frosted', () => {
	assert.equal(claim.active({ BLOW_PUSH_FREE_FIRST: '' }, NOW), false);
	assert.equal(claim.active({}, NOW), false);
	assert.equal(claim.active({ BLOW_PUSH_FREE_FIRST: 'off' }, NOW), false);
	assert.equal(claim.active({ BLOW_PUSH_FREE_FIRST: 'on' }, NOW), true);
	assert.equal(claim.active({ BLOW_PUSH_FREE_FIRST: '1' }, NOW), true);
	assert.equal(
		claim.active({ BLOW_PUSH_FREE_FIRST: 'on', BLOW_PUSH_FREE_FIRST_UNTIL: '2026-01-01T00:00:00.000Z' }, NOW),
		false
	);
	assert.equal(
		claim.active({ BLOW_PUSH_FREE_FIRST: 'on', BLOW_PUSH_FREE_FIRST_UNTIL: '2027-01-01T00:00:00.000Z' }, NOW),
		true
	);
});

test('soft preview and already-paid rows are ineligible', () => {
	assert.equal(claim.eligible(unpaid({ softPreview: true })), false);
	assert.equal(claim.eligible(unpaid({ paid: true })), false);
	assert.equal(claim.eligible(unpaid({ free: true })), false);
	assert.equal(claim.eligible(unpaid({ passId: 'p1' })), false);
	assert.equal(claim.eligible(unpaid()), true);
});

test('first signed-in owner claim unlocks the report once', async () => {
	const row = unpaid();
	const db = fakeDb({ url_reviews: { [RID]: row } });
	const on = { BLOW_PUSH_FREE_FIRST: 'on' };
	const first = await claim.claim(db, { email: 'Ana@Example.com', reportId: RID, row, now: NOW, env: on });
	assert.equal(first.ok, true);
	assert.equal(first.again, false);
	assert.equal(db.docs.get('url_reviews/' + RID).paid, true);
	assert.equal(db.docs.get('url_reviews/' + RID).free, true);
	assert.equal(db.docs.get('url_reviews/' + RID).priceUsd, 0);
	assert.equal(db.docs.get('url_reviews/' + RID).campaignId, claim.CAMPAIGN);
	const marker = db.docs.get(claim.COL + '/' + claim.claimId(claim.CAMPAIGN, 'ana@example.com'));
	assert.equal(marker.reportId, RID);

	const again = await claim.claim(db, {
		email: 'ana@example.com',
		reportId: RID,
		row: unpaid(),
		now: NOW,
		env: on,
	});
	assert.equal(again.ok, true);
	assert.equal(again.again, true);

	const other = await claim.claim(db, {
		email: 'ana@example.com',
		reportId: RID2,
		row: unpaid({ id: RID2 }),
		now: NOW,
		env: on,
	});
	assert.equal(other.ok, false);
	assert.equal(other.why, 'used');
});

test('wrong owner and missing email do not claim', async () => {
	const row = unpaid();
	const db = fakeDb({ url_reviews: { [RID]: row } });
	const on = { BLOW_PUSH_FREE_FIRST: 'on' };
	assert.equal(
		(await claim.claim(db, { email: 'bob@example.com', reportId: RID, row, now: NOW, env: on })).why,
		'owner'
	);
	assert.equal((await claim.claim(db, { email: '', reportId: RID, row, now: NOW, env: on })).why, 'email');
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
	assert.equal((await claim.claim(db, { email: 'ana@example.com', reportId: RID, row, now: NOW })).why, 'off');
});
