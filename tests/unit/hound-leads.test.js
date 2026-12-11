'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

test('lead state machine walks ingest→paid with lid preview (#4599)', () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hound-leads-'));
	const store = path.join(tmp, 'hound-leads.json');
	const script = path.join(__dirname, '../../scripts/hound-scouts/leads.js');
	const env = Object.assign({}, process.env, { HOUND_LEADS_PATH: store });
	const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env });
	assert.equal(run(['demo']).status, 0);
	const doc = JSON.parse(fs.readFileSync(store, 'utf8'));
	const lead = Object.values(doc.leads)[0];
	assert.ok(lead);
	assert.equal(lead.state, 'paid');
	assert.ok(lead.states.length >= 7);
	assert.ok(lead.soft_preview_url.includes(lead.lead_id));
	assert.match(lead.soft_preview_url, /qalabreview\.com\/hound\//);
});

test('reddit author role rejects students and boosts founders (#4599)', () => {
	const R = require('../../scripts/hound-scouts/reddit-score');
	const student = R.classifyAuthor('I am a student doing homework about SEO', ['seo', 'founder']);
	assert.equal(student.reject, true);
	const founder = R.applyAuthorBoost(
		{ intent_heat_score: 40, components: { profession: 0.2 }, signal_tags: [] },
		'Our startup founder team needs more leads from the website',
		{ professions: ['founder', 'growth'] }
	);
	assert.ok(founder.intent_heat_score > 40);
	assert.ok(founder.signal_tags.some((t) => t.startsWith('author-role:')));
});

test('authorRecent boosts active commercial authors, penalizes dormant ones, ignores undated (#4743)', () => {
	const R = require('../../scripts/hound-scouts/reddit-score');
	const now = Date.parse('2026-12-06T12:00:00Z');
	const base = () => ({ intent_heat_score: 40, components: {}, signal_tags: [] });
	const day = 86400000;
	const active = R.applyAuthorBoost(
		base(),
		'',
		{},
		[
			{ title: 'Our startup needs more leads', createdAt: new Date(now - 3 * day).toISOString() },
			{ title: 'SEO agency question', created_utc: Math.floor((now - 10 * day) / 1000) },
		],
		now
	);
	assert.equal(active.intent_heat_score, 46);
	assert.ok(active.signal_tags.includes('author-recent:2'));
	assert.equal(active.author_recent.newestDays, 3);
	const dormant = R.applyAuthorBoost(
		base(),
		'',
		{},
		[{ title: 'old post', createdAt: new Date(now - 400 * day).toISOString() }],
		now
	);
	assert.equal(dormant.intent_heat_score, 30);
	assert.ok(dormant.signal_tags.includes('author-stale'));
	const undated = R.applyAuthorBoost(base(), '', {}, [{ title: 'no date' }], now);
	assert.equal(undated.intent_heat_score, 40);
	assert.equal(R.authorRecent([], now), null);
	const floor = R.applyAuthorBoost(
		{ intent_heat_score: 4, components: {}, signal_tags: [] },
		'',
		{},
		[{ title: 'x', createdAt: new Date(now - 400 * day).toISOString() }],
		now
	);
	assert.equal(floor.intent_heat_score, 0);
});

test('leads mirror keeps drafts out and summarizes SLA (#4744)', async () => {
	const M = require('../../scripts/hound-scouts/leads-mirror');
	const now = Date.parse('2026-12-06T12:00:00Z');
	const lead = (id, state, due) => ({
		lead_id: id,
		state,
		title: 'T ' + id,
		author_handle: 'u/secret',
		drafted_reply_en: 'private reply',
		drafted_dm_en: 'private dm',
		sla_due_at: due,
		states: [{ state, at: '2026-12-06T10:00:00Z', by: 'hound' }],
	});
	const leads = [
		lead('a', 'queued', '2026-12-06T08:00:00Z'),
		lead('b', 'queued', '2026-12-07T08:00:00Z'),
		lead('c', 'paid', '2026-12-01T08:00:00Z'),
	];
	const docs = leads.map((l) => M.toDoc(l, now));
	const json = JSON.stringify(docs);
	assert.ok(!/private|secret/.test(json), 'drafts and author handle are not mirrored');
	assert.equal(docs[2].open, false);
	const sum = M.summarize(docs, now);
	assert.equal(sum.open, 2);
	assert.equal(sum.overdue, 1);
	assert.equal(sum.oldestOverdueHours, 4);
	assert.deepEqual(sum.byState, { queued: 2, paid: 1 });
	const written = {};
	const db = {
		collection: (c) => ({ doc: (id) => ({ c, id }) }),
		batch: () => {
			const ops = [];
			return {
				set: (ref, d, o) => ops.push([ref, d, o]),
				commit: async () => ops.forEach(([r, d]) => (written[r.c + '/' + r.id] = d)),
			};
		},
	};
	await M.mirror(db, leads, now);
	assert.deepEqual(Object.keys(written).sort(), ['hound_leads/a', 'hound_leads/b', 'hound_leads/c']);
});
