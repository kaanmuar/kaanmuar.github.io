'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const scout = require('../../functions/outreach-queue-scout');

test('diagnose: empty waiting is empty and needs refill', () => {
	const v = scout.diagnose({ hosts: [{ host: 'a.co', cc: 'co', sector: 'university' }], outreachAt: 1 });
	assert.equal(v.level, 'empty');
	assert.equal(v.needsRefill, true);
	assert.equal(v.facts.waiting, 0);
});

test('diagnose: company-heavy waiting is skew', () => {
	const hosts = [];
	for (let i = 0; i < 80; i += 1) hosts.push({ host: 'c' + i + '.co', cc: 'co', sector: 'company' });
	for (let i = 0; i < 40; i += 1) hosts.push({ host: 'u' + i + '.edu', cc: 'co', sector: 'university' });
	const v = scout.diagnose({ hosts, outreachAt: 0 });
	assert.equal(v.level, 'skew');
	assert.ok(v.facts.companyPct >= 50);
	assert.equal(v.needsRefill, true);
});

test('diagnose: ICP-heavy buffer is ok', () => {
	const hosts = [];
	for (let i = 0; i < 150; i += 1)
		hosts.push({ host: 'u' + i + '.edu.co', cc: 'co', sector: i % 10 === 0 ? 'agency' : 'university' });
	const v = scout.diagnose({ hosts, outreachAt: 0 });
	assert.equal(v.level, 'ok');
	assert.equal(v.needsRefill, false);
	assert.ok(v.facts.icpPct >= 40);
});

test('diagnose: low buffer under LOW', () => {
	const hosts = Array.from({ length: 80 }, (_, i) => ({
		host: 'u' + i + '.edu',
		cc: 'co',
		sector: 'university',
	}));
	const v = scout.diagnose({ hosts, outreachAt: 0 });
	assert.equal(v.level, 'low');
	assert.equal(v.needsRefill, true);
});

test('scout-learn registers outreach-queue', () => {
	const Learn = require('../../functions/scout-learn');
	assert.ok(Learn.SCOUTS.includes('outreach-queue'));
	assert.equal(Learn.normalizeScout('queue'), 'outreach-queue');
	assert.ok(Array.isArray(Learn.OPTIONS['outreach-queue']));
	assert.ok(Learn.OPTIONS['outreach-queue'].some((o) => o.id === 'refill'));
	assert.ok(Learn.LEARN_BRANCHES['outreach-queue']);
});

test('run dry-apply calls refill without writing when dry', async () => {
	const Learn = require('../../functions/scout-learn');
	const hosts = Array.from({ length: 10 }, (_, i) => ({
		host: 'c' + i + '.co',
		cc: 'co',
		sector: 'company',
	}));
	const store = {};
	const docs = {
		outreach: { hosts },
		state: { outreachAt: 0 },
		lane: {},
	};
	const db = {
		collection: (name) => ({
			doc: (id) => ({
				get: async () => {
					if (name === 'url_review_sweep') return { exists: true, data: () => docs[id] || {} };
					const key = name + '/' + id;
					return { exists: !!store[key], data: () => store[key] || {} };
				},
				set: async (data, opts) => {
					const key = name + '/' + id;
					store[key] = opts && opts.merge ? Object.assign({}, store[key] || {}, data) : data;
					return null;
				},
			}),
		}),
	};
	let refillCalls = 0;
	const origLearn = Learn.learnDb;
	const origPub = Learn.publishAiProposals;
	Learn.learnDb = async () => ({ slice: null });
	Learn.publishAiProposals = async () => null;
	try {
		const dryOut = await scout.run({
			db,
			now: Date.now(),
			dry: true,
			apply: true,
			force: true,
			refill: async () => {
				refillCalls += 1;
				return { added: 3 };
			},
		});
		assert.equal(dryOut.acted, 'dry:refill');
		assert.equal(refillCalls, 0, 'dry skips the refill call');
		const live = await scout.run({
			db,
			now: Date.now(),
			dry: false,
			apply: true,
			force: true,
			refill: async () => {
				refillCalls += 1;
				return { added: 3, file: 'seeds.csv' };
			},
		});
		assert.match(live.acted, /^refill \+3/);
		assert.equal(refillCalls, 1);
		assert.ok(live.needsRefill);
	} finally {
		Learn.learnDb = origLearn;
		Learn.publishAiProposals = origPub;
	}
});
