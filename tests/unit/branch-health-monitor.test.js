'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyPr, summarize, REQUIRED_DEFAULT } = require('../../scripts/branch-health-monitor');

const now = Date.parse('2026-12-10T12:00:00Z');

test('clean PR with required checks green', () => {
	const c = classifyPr(
		{
			draft: false,
			mergeable: true,
			mergeStateStatus: 'CLEAN',
			checks: REQUIRED_DEFAULT.map((name) => ({ name, conclusion: 'SUCCESS', status: 'COMPLETED' })),
		},
		{ now }
	);
	assert.equal(c.kind, 'clean');
});

test('conflicts beat failing checks for kind', () => {
	const c = classifyPr(
		{
			draft: false,
			mergeable: false,
			mergeStateStatus: 'DIRTY',
			checks: REQUIRED_DEFAULT.map((name) => ({ name, conclusion: 'FAILURE', status: 'COMPLETED' })),
		},
		{ now }
	);
	assert.equal(c.kind, 'conflicts');
	assert.ok(c.reasons.includes('conflicts'));
});

test('failing required check', () => {
	const c = classifyPr(
		{
			draft: false,
			mergeable: true,
			mergeStateStatus: 'BLOCKED',
			checks: REQUIRED_DEFAULT.map((name) => ({
				name,
				conclusion: name === 'playwright' ? 'FAILURE' : 'SUCCESS',
				status: 'COMPLETED',
			})),
		},
		{ now }
	);
	assert.equal(c.kind, 'failing');
	assert.ok(c.reasons.some((r) => r.includes('playwright')));
});

test('pending stuck past threshold', () => {
	const started = new Date(now - 50 * 60 * 1000).toISOString();
	const c = classifyPr(
		{
			draft: false,
			mergeable: true,
			mergeStateStatus: 'BLOCKED',
			checks: REQUIRED_DEFAULT.map((name) =>
				name === 'playwright'
					? { name, conclusion: '', status: 'QUEUED', startedAt: started }
					: { name, conclusion: 'SUCCESS', status: 'COMPLETED' }
			),
		},
		{ now, pendingStuckMs: 45 * 60 * 1000 }
	);
	assert.equal(c.kind, 'pending_stuck');
});

test('draft skipped', () => {
	const c = classifyPr({ draft: true, mergeable: true, mergeStateStatus: 'CLEAN', checks: [] }, { now });
	assert.equal(c.kind, 'draft');
});

test('summarize counts needs and pages lag', () => {
	const rows = [
		{ number: 1, title: 'a', kind: 'clean', reasons: [] },
		{ number: 2, title: 'b', kind: 'failing', reasons: ['failing:playwright'] },
		{ number: 3, title: 'c', kind: 'draft', reasons: ['draft'] },
	];
	const s = summarize(rows, { mainSha: 'aaa', deploySha: 'bbb', lag: true });
	assert.equal(s.clean, 1);
	assert.equal(s.needs.length, 1);
	assert.equal(s.pagesLag, true);
	assert.match(s.text, /failing \(1\)/);
	assert.match(s.text, /pages/);
});
