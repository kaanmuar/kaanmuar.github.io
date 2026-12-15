const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const scouts = require('../../functions/jarvis-scouts');
const Learn = require('../../functions/scout-learn');
const { fakeDb } = require('./fake-firestore');
const ROOT = path.join(__dirname, '../..');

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

test('tool scout health uses learn.at when no draft PR (#5090)', async () => {
	const out = await scouts.source({
		now: Date.parse('2026-12-11T12:00:00Z'),
		peer: async (name) =>
			name === 'github-work'
				? { ok: true, scout: { run: null, learn: { at: '2026-12-11T08:00:00.000Z', runs: 1 } } }
				: null,
	});
	const tool = out.health.rows.find((r) => r.scout === 'tool');
	assert.equal(tool.status, 'ok');
	assert.equal(tool.at, '2026-12-11T08:00:00.000Z');
});

test('scout health seeds from live site artifacts when learn is empty (#5090)', async () => {
	const db = fakeDb({});
	const now = Date.parse('2026-12-11T12:00:00Z');
	const fetchImpl = async (url) => {
		if (String(url).includes('proposals.json')) {
			return {
				ok: true,
				json: async () => ({
					built: '2026-12-10T18:06:07.727Z',
					sources: { moz: 1 },
					proposals: [{ id: 'p1' }],
				}),
			};
		}
		if (String(url).includes('buffer-media.json')) {
			return {
				ok: true,
				json: async () => ({ at: '2026-12-11T05:14:54.448Z', total: 1, needsRemedia: false }),
			};
		}
		if (String(url).includes('scout-drafts.json')) {
			return {
				ok: true,
				json: async () => [{ id: 'scout-a', createdAt: '2026-12-10T17:07:22.042Z', status: 'draft', draft: 'hi' }],
			};
		}
		return { ok: false };
	};
	const out = await scouts.source({ db, now, fetch: fetchImpl });
	const by = Object.fromEntries(out.health.rows.map((r) => [r.scout, r]));
	assert.equal(by['field-sweep'].status, 'ok');
	assert.equal(by['field-sweep'].at, '2026-12-10T18:06:07.727Z');
	assert.equal(by['buffer-media'].status, 'ok');
	assert.equal(by['buffer-media'].at, '2026-12-11T05:14:54.448Z');
	assert.equal(by.trending.status, 'ok');
	assert.equal(by.trending.at, '2026-12-10T17:07:22.042Z');
	assert.ok(db.docs['jarvis_settings/scout-learn-field-sweep'].runs >= 1);
	assert.ok(db.docs['jarvis_settings/scout-learn-buffer-media'].runs >= 1);
	assert.ok(db.docs['jarvis_settings/scout-learn-trending'].runs >= 1);
});

test('LEARN_BRANCHES covers the scouts that ship without FIREBASE_SA (#5090)', () => {
	for (const id of [
		'tool',
		'field-sweep',
		'trending',
		'buffer-media',
		'repo-clones',
		'hound',
		'promoter',
		'outreach-queue',
	]) {
		assert.ok(Learn.LEARN_BRANCHES[id], 'missing learn branch for ' + id);
		assert.match(Learn.LEARN_BRANCHES[id].branch, /data$/);
		assert.match(Learn.LEARN_BRANCHES[id].file, /\.json$/);
	}
});

test('CI workflows push learn onto data branches when FIREBASE_SA is missing (#5090)', () => {
	assert.ok(fs.existsSync(path.join(ROOT, 'scripts/scout-learn-push.sh')));
	const rows = [
		['field-sweep.yml', 'field-sweep', 'field-sweep-data'],
		['scout-trending-drafts.yml', 'trending', 'trending-scout-data'],
		['buffer-media-scout.yml', 'buffer-media', 'buffer-media-data'],
		['repo-clone-scout.yml', 'repo-clones', 'repo-clone-scout-data'],
		['outreach-queue-scout.yml', 'outreach-queue', 'outreach-queue-scout-data'],
	];
	for (const [file, scout, branch] of rows) {
		const yml = fs.readFileSync(path.join(ROOT, '.github/workflows', file), 'utf8');
		assert.match(yml, new RegExp('scout-learn-push\\.sh ' + scout + ' ' + branch));
	}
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
