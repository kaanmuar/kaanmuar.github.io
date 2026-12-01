'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

test('lead state machine walks ingest→paid with lid preview (#4599)', () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hound-leads-'));
	const leadsPath = path.join(tmp, 'hound-leads.json');
	const Leads = require('../../scripts/hound-scouts/leads');
	const prev = Leads.STORE;
	// Point store at tmp by writing through save after monkeypatch — use isolated copy via env-less rewrite
	const modPath = require.resolve('../../scripts/hound-scouts/leads');
	delete require.cache[modPath];
	const L = require('../../scripts/hound-scouts/leads');
	const realLoad = L.load;
	const realSave = L.save;
	let doc = { version: 1, ticket: 4599, at: null, leads: {} };
	L.load = () => doc;
	L.save = (d) => {
		doc = d;
		fs.writeFileSync(leadsPath, JSON.stringify(d));
		return d;
	};
	try {
		const [lead] = L.upsertFromHits([
			{
				key: 't1',
				platform: 'reddit',
				thread_url: 'https://reddit.com/r/x/1',
				author_handle: 'founder_x',
				title: 'emails going to spam',
				intent_heat_score: 55,
				scout_id: 'hound-deliverability-bleed',
				suggested_sku: 'soft_preview',
				suggested_seed_id: 'seed_04',
				domain: 'acme.test',
			},
		]);
		assert.ok(lead.lead_id);
		assert.ok(lead.soft_preview_url.includes(lead.lead_id));
		assert.match(lead.soft_preview_url, /qalabreview\.com\/hound\/|from=hound/);
		assert.equal(lead.state, 'queued');
		assert.equal(lead.cluster_id, 'seed:seed_04');
		L.advance(lead.lead_id, 'public_replied', { by: 'test' });
		L.advance(lead.lead_id, 'dm_invited', { by: 'test' });
		L.advance(lead.lead_id, 'preview_opened', { by: 'test' });
		L.advance(lead.lead_id, 'paid', { by: 'test' });
		const final = L.get(lead.lead_id);
		assert.equal(final.state, 'paid');
		assert.ok(final.states.length >= 7);
		assert.ok(final.states.every((s) => s.at && s.by));
		assert.throws(() => L.advance(lead.lead_id, 'queued', { by: 'test' }));
	} finally {
		L.load = realLoad;
		L.save = realSave;
	}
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
