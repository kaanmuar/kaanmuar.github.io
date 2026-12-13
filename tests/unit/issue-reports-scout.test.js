'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const scout = require('../../functions/issue-reports-scout');
const issueReports = require('../../functions/issue-reports');

test('exports COLLECTION aligned with issue-reports module', () => {
	assert.equal(scout.COLLECTION, issueReports.COLLECTION);
	assert.ok(Number(scout.STUCK_MS) > 0);
});

test('isStuckAutofix flags autofix without agent and aged agent', () => {
	const now = Date.now();
	assert.equal(
		scout.isStuckAutofix(
			{ data: { autoFix: true, githubIssue: 1, status: 'autofix', createdAt: now - scout.STUCK_MS - 1000 } },
			now
		),
		true
	);
	assert.equal(
		scout.isStuckAutofix(
			{ data: { autoFix: true, githubIssue: 1, status: 'agent', agentAt: now - scout.STUCK_MS - 1000 } },
			now
		),
		true
	);
	assert.equal(
		scout.isStuckAutofix({ data: { autoFix: true, githubIssue: 1, status: 'agent', agentAt: now - 1000 } }, now),
		false
	);
	assert.equal(scout.isStuckAutofix({ data: { autoFix: false, githubIssue: 1, status: 'open' } }, now), false);
});

test('run polls fake Firestore, retries stuck autofix, learns', async () => {
	const now = Date.now();
	const docs = [
		{
			id: 'stuck1',
			data: () => ({
				status: 'autofix',
				autoFix: true,
				githubIssue: 9001,
				summary: 'review failed',
				category: 'review',
				surface: 'qa-lab',
				createdAt: now - scout.STUCK_MS - 5000,
				triage: { autoFix: true, classId: 'review_run_failed' },
			}),
		},
		{
			id: 'human1',
			data: () => ({
				status: 'open',
				autoFix: false,
				githubIssue: 9002,
				summary: 'needs a person',
				category: 'other',
				surface: 'qa-lab',
				createdAt: now - 1000,
				triage: { autoFix: false, classId: 'needs_human' },
			}),
		},
	];
	const writes = [];
	const learns = [];
	const launched = [];
	const db = {
		collection: () => ({
			orderBy: () => ({
				limit: () => ({
					get: async () => ({ docs }),
				}),
			}),
			limit: () => ({
				get: async () => ({ docs }),
			}),
			doc: (id) => ({
				set: async (patch, opts) => {
					writes.push({ id, patch, opts });
				},
			}),
		}),
	};
	const Learn = require('../../functions/scout-learn');
	const origLearn = Learn.learnDb;
	const origProp = Learn.publishAiProposals;
	Learn.learnDb = async (database, scoutId, slice) => {
		learns.push({ scoutId, slice });
		return { slice };
	};
	Learn.publishAiProposals = async () => null;
	try {
		const out = await scout.run({
			db,
			now,
			launchAgent: async (opts) => {
				launched.push(opts);
			},
			agentPrompt: () => 'fix it',
		});
		assert.equal(out.ok, true);
		assert.equal(out.needsHuman, 1);
		assert.equal(out.retried, 1);
		assert.equal(launched.length, 1);
		assert.equal(launched[0].pr, 9001);
		assert.equal(writes.length, 1);
		assert.equal(writes[0].id, 'stuck1');
		assert.equal(learns[0].scoutId, 'issue-reports');
		assert.match(out.summary, /needs_human/);
	} finally {
		Learn.learnDb = origLearn;
		Learn.publishAiProposals = origProp;
	}
});
