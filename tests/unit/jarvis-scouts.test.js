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

test('hound panel shows mirrored lead states and SLA overdue (#4745)', async () => {
	const now = Date.parse('2026-12-06T12:00:00Z');
	const db = fakeDb({
		hound_leads: [
			{ id: 'a', state: 'queued', sla_due_at: '2026-12-06T08:00:00Z', title: 'Late lead', intent_heat_score: 70 },
			{ id: 'b', state: 'queued', sla_due_at: '2026-12-07T08:00:00Z', title: 'Fresh lead', intent_heat_score: 60 },
			{ id: 'c', state: 'paid', sla_due_at: '2026-12-01T08:00:00Z', title: 'Done lead', intent_heat_score: 90 },
		],
	});
	const out = await scouts.source({ db, now });
	const ids = out.hound.rows.map((r) => r.id);
	assert.ok(ids.includes('hound-leads') && ids.includes('hound-sla'));
	const row = out.hound.rows.find((r) => r.id === 'hound-leads');
	assert.match(row.label, /^2 open leads \/ 3 total/);
	assert.match(row.note, /paid 1 · queued 2/);
	assert.equal(row.status, 'review');
});

test('hound panel says so when no leads are mirrored yet (#4745)', async () => {
	const out = await scouts.source({ db: fakeDb({}), now: Date.parse('2026-12-06T12:00:00Z') });
	assert.ok(out.hound.rows.some((r) => r.id === 'hound-leads-empty'));
});

test('tool scout health uses PR date when at is missing (#5090)', async () => {
	const out = await scouts.source({
		now: Date.parse('2026-12-10T12:00:00Z'),
		peer: async (name) =>
			name === 'github-work'
				? { ok: true, scout: { run: { pr: 12, date: '2026-12-03', url: 'https://github.com/x' } } }
				: null,
	});
	const tool = out.health.rows.find((r) => r.scout === 'tool');
	assert.equal(tool.status, 'ok');
	assert.equal(tool.at, '2026-12-03');
});

test('bootstrapJobs lists only never_run scouts with a mapped job (#5090)', () => {
	const jobs = scouts.bootstrapJobs([
		{ scout: 'hound', status: 'never_run', label: 'Hound' },
		{ scout: 'engagement', status: 'ok', at: '2026-12-10' },
		{ scout: 'agency', status: 'never_run', label: 'Ops' },
	]);
	assert.deepEqual(
		jobs.map((j) => j.scout),
		['hound']
	);
	assert.equal(jobs[0].job, 'hound-scouts.yml');
});
