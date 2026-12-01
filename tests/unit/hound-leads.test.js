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
