const test = require('node:test');
const assert = require('node:assert/strict');
const scouts = require('../../functions/jarvis-scouts');
const Learn = require('../../functions/scout-learn');
const { fakeDb } = require('./fake-firestore');

test('scouts (#4242): meta, tools peer, actions metadata', async () => {
	const db = fakeDb({
		engagement_meta_runs: [
			{ id: '2026-11-20T12:00:00Z', at: '2026-11-20T12:00:00Z', ms: 1200, needs: [], passes: { cloud: {} } },
		],
		jarvis_settings: [{ id: 'scout-drafts', at: '2026-11-19', drafts: [{ id: 'd1' }] }],
	});
	db.docs['jarvis_settings/scout-learn-field-sweep'] = {
		scout: 'field-sweep',
		at: '2026-11-20T13:00:00Z',
		runs: 2,
		lastStats: { proposed: 4, sources: 6, failedSources: 0 },
	};
	db.docs['jarvis_settings/scout-learn-buffer-media'] = {
		scout: 'buffer-media',
		at: '2026-11-20T14:00:00Z',
		runs: 3,
		lastStats: { total: 1, findings: 1, needsRemedia: true },
	};
	db.docs['jarvis_settings/scout-learn-promoter'] = {
		scout: 'promoter',
		at: '2026-11-20T16:00:00Z',
		runs: 1,
		lastStats: { candidates: 8, reachable: 5, discovered: 3 },
	};
	db.docs['jarvis_settings/scout-learn-agency-prospect'] = {
		scout: 'agency-prospect',
		at: '2026-11-20T17:00:00Z',
		runs: 2,
		lastStats: { added: 12, rows: 1300, withEmail: 400, sheetOk: true },
	};
	db.docs['jarvis_settings/scout-learn-hound'] = {
		scout: 'hound',
		at: '2026-11-20T15:00:00Z',
		runs: 1,
		lastStats: { queued: 5, hits: 12, topHeat: 0.8 },
	};
	const out = await scouts.source({
		db,
		now: Date.parse('2026-11-21T00:00:00Z'),
		peer: async (name) => {
			if (name === 'github-work') return { ok: true, scout: { run: { pr: 99 }, tickets: { open: 2 } } };
			if (name === 'engagement') return { ok: true, metaScout: { at: '2026-11-20T12:00:00Z' } };
			return null;
		},
	});
	assert.equal(out.ok, true);
	assert.ok(out.meta);
	assert.ok(out.tools && out.tools.run && out.tools.run.pr === 99);
	assert.ok(out.trending && out.trending.link);
	assert.ok(out.actions.rows.length >= 7);
	assert.ok(out.actions.rows.some((a) => a.id === 'engagementScout'));
	assert.ok(Array.isArray(out.runs));
	assert.ok(Array.isArray(out.needs));
	const healthIds = out.health.rows.map((r) => r.scout);
	for (const id of ['engagement', 'tool', 'trending', 'field-sweep', 'hound', 'buffer-media', 'agency']) {
		assert.ok(healthIds.includes(id), 'health includes ' + id);
	}
	assert.ok(out['field-sweep'] && out['field-sweep'].runs === 2);
	assert.ok(out['buffer-media'] && out['buffer-media'].runs === 3);
	assert.equal(out.hound.queued, 5);
	assert.ok(out.links.rows.some((l) => /scout-learn\/SKILL\.md/.test(l.url)));
});

test('scouts health covers every learn scout id (#4714)', async () => {
	const out = await scouts.source({ now: Date.parse('2026-11-22T12:00:00Z') });
	const healthIds = out.health.rows.map((r) => r.scout);
	for (const id of Learn.SCOUTS) assert.ok(healthIds.includes(id), 'missing health for ' + id);
});
