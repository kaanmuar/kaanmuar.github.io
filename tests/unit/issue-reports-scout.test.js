const test = require('node:test');
const assert = require('node:assert/strict');
const scout = require('../../functions/issue-reports-scout');

const NOW = Date.parse('2026-12-14T16:00:00Z');
const hourAgo = new Date(NOW - 60 * 60000).toISOString();

test('autofix without agentAt past STUCK_MS is stuck', () => {
	assert.equal(scout.isStuck({ status: 'autofix', createdAt: hourAgo }, NOW), true);
	assert.equal(scout.isStuck({ status: 'autofix', createdAt: new Date(NOW - 5 * 60000).toISOString() }, NOW), false);
	assert.equal(scout.isStuck({ status: 'open', createdAt: hourAgo }, NOW), false);
});

test('run retries stuck autofix via launchAgent and learns', async () => {
	const docs = new Map([
		[
			'r1',
			{
				status: 'autofix',
				autoFix: true,
				githubIssue: 9999,
				summary: 'panel broke',
				category: 'jarvis',
				createdAt: hourAgo,
				triage: { classId: 'jarvis_panel_error', confidence: 0.85, autoFix: true, hint: 'fix panel' },
			},
		],
		['r2', { status: 'open', summary: 'needs human', category: 'other', createdAt: hourAgo }],
	]);
	const writes = [];
	const db = {
		collection() {
			return {
				where() {
					return {
						limit() {
							return {
								async get() {
									return {
										docs: [...docs.entries()].map(([id, data]) => ({
											id,
											data: () => data,
										})),
									};
								},
							};
						},
					};
				},
				doc(id) {
					return {
						async set(v, opts) {
							writes.push({ id, v, opts });
							docs.set(id, Object.assign({}, docs.get(id), v));
						},
					};
				},
			};
		},
	};
	const launched = [];
	const learned = [];
	const out = await scout.run({
		db,
		now: NOW,
		FieldValue: { serverTimestamp: () => 'SERVER' },
		launchAgent: async (args) => {
			launched.push(args);
			return { ok: true };
		},
		learnDb: async (name, stats, now) => {
			learned.push({ name, stats, now });
			return { ok: true };
		},
	});
	assert.equal(out.stats.stuck, 1);
	assert.equal(out.stats.retried, 1);
	assert.equal(launched.length, 1);
	assert.match(launched[0].name, /#9999/);
	assert.equal(learned[0].name, 'issue-reports');
	assert.match(out.note, /1 stuck/);
});

test('agentTries at MAX_TRIES is not stuck', () => {
	assert.equal(
		scout.isStuck({ status: 'autofix', createdAt: hourAgo, agentTries: scout.MAX_TRIES }, NOW),
		false
	);
});
