'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const scout = require('../../functions/live-reports-scout');

test('scout.run dispatches cards_only when diagnose says so (#4723)', async () => {
	const dispatches = [];
	const now = Date.parse('2026-12-05T18:00:00Z');
	const out = await scout.run({
		now,
		dry: false,
		fetchImpl: async () => ({
			ok: true,
			json: async () => ({ count: 5310, generatedAt: '2026-12-01' }),
		}),
		githubGet: async (path) => {
			if (path.includes('auto-live-reports.state.json')) {
				return {
					content: Buffer.from(JSON.stringify({ since: '2026-12-01T12:00:00Z' }), 'utf8').toString('base64'),
				};
			}
			if (path.includes('/commits?')) return [];
			if (path.includes('created=%3E%3D')) return { workflow_runs: [] };
			return {
				workflow_runs: [
					{ status: 'completed', conclusion: 'cancelled' },
					{ status: 'completed', conclusion: 'timed_out' },
				],
			};
		},
		dispatch: async (inputs) => {
			dispatches.push(inputs);
		},
	});
	assert.equal(out.acted, 'cards_only');
	assert.deepEqual(dispatches[0], { backup: 'true', cards_only: 'true', social_only: 'false' });
	assert.match(out.summary, /acted cards_only/);
});

test('scout.run dry-run does not dispatch', async () => {
	const dispatches = [];
	const out = await scout.run({
		now: Date.parse('2026-12-05T18:00:00Z'),
		dry: true,
		fetchImpl: async () => ({
			ok: true,
			json: async () => ({ count: 5310, generatedAt: '2026-12-04' }),
		}),
		githubGet: async (path) => {
			if (path.includes('auto-live-reports.state.json')) {
				return {
					content: Buffer.from(JSON.stringify({ since: '2026-12-04T12:00:00Z' }), 'utf8').toString('base64'),
				};
			}
			if (path.includes('/commits?')) return [];
			return { workflow_runs: [] };
		},
		dispatch: async (inputs) => {
			dispatches.push(inputs);
		},
	});
	assert.equal(dispatches.length, 0);
	assert.equal(out.acted, 'dry:full');
});
