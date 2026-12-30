'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { shared, drop } = require('../../functions/jarvis-shared');
const OwnerTags = require('../../functions/owner-tags');

const NOW = Date.parse('2026-12-30T20:00:00Z');
const MIN = 60000;

// Counts the rows each collection query returns, as Firestore bills them.
function fakeDb(cols) {
	const reads = {};
	const col = (name) => (cols[name] = cols[name] || {});
	const query = (name) => ({
		where: () => query(name),
		limit: () => query(name),
		get: async () => {
			const docs = Object.entries(col(name)).map(([id, d]) => ({ id, data: () => d }));
			reads[name] = (reads[name] || 0) + docs.length;
			return { docs };
		},
	});
	return {
		reads,
		cols,
		collection: (name) =>
			Object.assign(query(name), {
				doc: (id) => ({
					get: async () => ({ exists: !!col(name)[id], data: () => col(name)[id] }),
					set: async (row, opts) =>
						void (col(name)[id] = Object.assign({}, opts && opts.merge ? col(name)[id] : {}, row)),
					delete: async () => void delete col(name)[id],
				}),
			}),
	};
}

test('one load serves every range until it is too old (#5499)', async () => {
	const db = fakeDb({});
	let n = 0;
	const load = async () => ({ n: (n += 1) });
	const both = await Promise.all([shared(db, 'k', 30 * MIN, NOW, load), shared(db, 'k', 30 * MIN, NOW, load)]);
	assert.deepEqual(both, [{ n: 1 }, { n: 1 }]);
	assert.deepEqual(await shared(db, 'k', 30 * MIN, NOW + 29 * MIN, load), { n: 1 });
	assert.deepEqual(await shared(db, 'k', 30 * MIN, NOW + 30 * MIN, load), { n: 2 });
});

test('a drop makes the next read fresh, also when it lands during a load', async () => {
	const db = fakeDb({});
	let go;
	const slow = shared(db, 'k', MIN, NOW, () => new Promise((r) => (go = r)));
	await new Promise((r) => setImmediate(r));
	await drop(db, 'k');
	go({ v: 'old' });
	assert.deepEqual(await slow, { v: 'old' });
	assert.deepEqual(await shared(db, 'k', MIN, NOW, async () => ({ v: 'new' })), { v: 'new' });
});

test('a failing load is not kept, and a failing cache still answers', async () => {
	const db = fakeDb({});
	await assert.rejects(
		shared(db, 'k', MIN, NOW, async () => {
			throw new Error('down');
		}),
		/down/
	);
	assert.deepEqual(await shared(db, 'k', MIN, NOW, async () => 1), 1);
	const broken = {
		collection: () => ({
			doc: () => ({
				get: async () => {
					throw new Error('x');
				},
				set: async () => {
					throw new Error('x');
				},
			}),
		}),
	};
	assert.equal(await shared(broken, 'k', MIN, NOW, async () => 7), 7);
});

test('the owner-tags panel reads its collections once for all ranges, and again after a change', async () => {
	const accounts = Object.fromEntries(
		Array.from({ length: 50 }, (_, i) => [
			'x:a' + i,
			{ network: 'x', handle: 'a' + i, status: 'approved', kind: 'owner' },
		])
	);
	const db = fakeDb({ owner_tag_accounts: accounts, engagement_posts: {} });
	const first = await OwnerTags.sharedStatus(db, NOW);
	for (let i = 1; i < 5; i += 1) await OwnerTags.sharedStatus(db, NOW + i * MIN);
	assert.equal(db.reads.owner_tag_accounts, 50);
	assert.deepEqual(first, JSON.parse(JSON.stringify(await OwnerTags.status(db, NOW))));
	await OwnerTags.saveSettings(db, { paused: true }, 'carlos', NOW);
	assert.equal((await OwnerTags.sharedStatus(db, NOW + 6 * MIN)).settings.paused, true);
});
