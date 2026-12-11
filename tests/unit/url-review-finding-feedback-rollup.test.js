const test = require('node:test');
const assert = require('node:assert/strict');
const rollup = require('../../functions/url-review-finding-feedback-rollup');

function memoryDb(rows) {
	const list = Array.isArray(rows) ? rows.slice() : [];
	return {
		collection: (name) => {
			assert.equal(name, rollup.COLLECTION);
			return {
				orderBy: (field) => {
					assert.equal(field, 'createdAt');
					return {
						limit: (n) => ({
							get: async () => ({
								docs: list.slice(0, n).map((data, index) => ({
									id: 'f' + index,
									data: () => data,
								})),
							}),
						}),
					};
				},
			};
		},
	};
}

test('rollupFromRows aggregates ruleStats and summary counts', () => {
	const out = rollup.rollupFromRows([
		{ rule_id: 'sec-csp', feedback_type: 'false_positive' },
		{ rule_id: 'sec-csp', feedback_type: 'helpful' },
		{ rule_id: 'pf-lcp', feedback_type: 'false_positive' },
		{ rule_id: 'pf-lcp', feedback_type: 'false_positive' },
		{ rule_id: 'pf-lcp', feedback_type: 'mute' },
	]);
	assert.equal(out.summary.docsRead, 5);
	assert.equal(out.summary.ruleCount, 2);
	assert.equal(out.summary.totalVotes, 5);
	assert.equal(out.summary.byType.false_positive, 3);
	assert.equal(out.summary.byType.helpful, 1);
	const pf = out.rules.find((row) => row.ruleId === 'pf-lcp');
	assert.equal(pf.total, 3);
	assert.equal(pf.false_positive, 2);
	assert.equal(pf.rate, 0.667);
	assert.equal(pf.fprStub, 1);
	assert.equal(pf.tier, 'likely');
});

test('sortRules orders by false positives, rate, or rule id', () => {
	const rules = rollup.rulesFromStats({
		'a-rule': { total: 2, false_positive: 1, wont_fix: 0, helpful: 1, mute: 0, rate: 0.5, fprStub: 0.5 },
		'z-rule': { total: 5, false_positive: 4, wont_fix: 0, helpful: 1, mute: 0, rate: 0.8, fprStub: 0.8 },
	});
	assert.deepEqual(rollup.sortRules(rules, 'fp').map((row) => row.ruleId), ['z-rule', 'a-rule']);
	assert.deepEqual(rollup.sortRules(rules, 'rate').map((row) => row.ruleId), ['z-rule', 'a-rule']);
	assert.deepEqual(rollup.sortRules(rules, 'rule').map((row) => row.ruleId), ['a-rule', 'z-rule']);
});

test('readRollup reads Firestore rows with a limit and sort query', async () => {
	const db = memoryDb([
		{ rule_id: 'sec-hsts', feedback_type: 'false_positive', createdAt: '2026-12-01T00:00:00Z' },
		{ rule_id: 'sec-hsts', feedback_type: 'wont_fix', createdAt: '2026-12-02T00:00:00Z' },
		{ rule_id: 'seo-title', feedback_type: 'helpful', createdAt: '2026-12-03T00:00:00Z' },
	]);
	const out = await rollup.readRollup(db, { limit: 10, sort: 'total' });
	assert.equal(out.summary.docsRead, 3);
	assert.equal(out.rules[0].ruleId, 'sec-hsts');
	assert.equal(out.rules[0].total, 2);
});

test('readRollup returns empty rollup when db is missing', async () => {
	const out = await rollup.readRollup(null);
	assert.deepEqual(out, { summary: { docsRead: 0, ruleCount: 0, totalVotes: 0, byType: { false_positive: 0, wont_fix: 0, helpful: 0, mute: 0 } }, rules: [] });
});