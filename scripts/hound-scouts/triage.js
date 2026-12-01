/** Human-gated hound triage (#4599). SLA-aware list + one-screen approve path.
 *  Nothing is posted/emailed/connected from this CLI — operator copies drafts.
 *
 *    node scripts/hound-scouts/triage.js
 *    node scripts/hound-scouts/triage.js show <lead_id>
 *    node scripts/hound-scouts/triage.js approve-reply <lead_id> [--by carlos]
 *    node scripts/hound-scouts/triage.js invite-dm <lead_id>
 *    node scripts/hound-scouts/triage.js reject <lead_id> [--note …]
 *    node scripts/hound-scouts/triage.js sync-queue   # import assets/social/hound-queue.json → leads
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Leads = require('./leads');

const ROOT = path.join(__dirname, '..', '..');
const QUEUE = path.join(ROOT, 'assets', 'social', 'hound-queue.json');

function syncQueue() {
	let doc = { items: [] };
	try {
		doc = JSON.parse(fs.readFileSync(QUEUE, 'utf8'));
	} catch {
		/* empty */
	}
	const items = doc.items || [];
	const leads = Leads.upsertFromHits(
		items.map((h) =>
			Object.assign({}, h, {
				drafted_dm_en:
					h.drafted_dm_en ||
					'Happy to run a soft preview on your URL (no account) if useful — here is a tracked link when you want it.',
			})
		),
		{ by: 'sync-queue' }
	);
	console.log('synced ' + leads.length + ' leads from hound-queue (' + items.length + ' items)');
	return leads;
}

function printLead(l) {
	const overdue = l.sla_due_at && Date.parse(l.sla_due_at) < Date.now() && !['paid', 'rejected', 'expired'].includes(l.state);
	console.log('');
	console.log('══ ' + l.lead_id + (overdue ? '  ⚠ SLA' : ''));
	console.log('state   ' + l.state + '   heat ' + l.intent_heat_score + '   ' + l.platform + ' · ' + l.scout_id);
	console.log('cluster ' + l.cluster_id + '   sku ' + l.suggested_sku);
	console.log('title   ' + (l.title || '').slice(0, 120));
	console.log('thread  ' + (l.thread_url || ''));
	console.log('author  ' + (l.author_handle || ''));
	console.log('sla     ' + (l.sla_due_at || '—'));
	console.log('preview ' + (l.soft_preview_url || '—'));
	if (l.drafted_reply_en) {
		console.log('');
		console.log('— public reply draft —');
		console.log(l.drafted_reply_en);
	}
	if (l.drafted_dm_en) {
		console.log('');
		console.log('— DM invite draft (human only) —');
		console.log(l.drafted_dm_en);
		console.log(l.soft_preview_url);
	}
	console.log('');
}

function listOpen() {
	Leads.expireOverdue({});
	const rows = Leads.list({ open: true });
	console.log(rows.length + ' open leads (SLA ' + Leads.SLA_HOURS + 'h). Human gate — nothing auto-sent.');
	rows.forEach((l, i) => {
		const due = l.sla_due_at ? l.sla_due_at.slice(11, 16) + 'Z' : '—';
		const flag = l.sla_due_at && Date.parse(l.sla_due_at) < Date.now() ? '!' : ' ';
		console.log(
			flag +
				String(i + 1).padStart(3) +
				'  ' +
				l.lead_id.slice(0, 8) +
				'  ' +
				String(l.state).padEnd(14) +
				'  ' +
				String(l.intent_heat_score).padStart(3) +
				'  due ' +
				due +
				'  ' +
				(l.title || '').slice(0, 50)
		);
	});
	if (rows[0]) {
		console.log('\nNext up:');
		printLead(rows[0]);
		console.log('Commands: show|approve-reply|invite-dm|reject <lead_id>');
	}
}

async function main(argv) {
	const args = argv.slice(2);
	const cmd = args[0] || 'list';
	if (cmd === 'sync-queue' || cmd === 'sync') return void syncQueue();
	if (cmd === 'list' || cmd === 'ls') return void listOpen();
	if (cmd === 'show') {
		const l = Leads.get(args[1]);
		if (!l) throw new Error('not found');
		return void printLead(l);
	}
	const byIdx = args.indexOf('--by');
	const noteIdx = args.indexOf('--note');
	const by = byIdx >= 0 ? args[byIdx + 1] : 'operator';
	const note = noteIdx >= 0 ? args[noteIdx + 1] : null;
	if (cmd === 'approve-reply') {
		const l = Leads.advance(args[1], 'public_replied', { by, note: note || 'operator approved public reply draft' });
		printLead(l);
		console.log('Paste the public reply on the thread yourself — this CLI never posts.');
		return;
	}
	if (cmd === 'invite-dm') {
		let l = Leads.get(args[1]);
		if (!l) throw new Error('not found');
		if (l.state === 'queued') l = Leads.advance(args[1], 'public_replied', { by, note: 'skipped? ensure public reply first' });
		l = Leads.advance(args[1], 'dm_invited', { by, note: note || 'operator inviting soft preview via DM' });
		printLead(l);
		console.log('Send the DM yourself with the preview URL — this CLI never DMs.');
		return;
	}
	if (cmd === 'reject') {
		const l = Leads.advance(args[1], 'rejected', { by, note: note || 'rejected' });
		printLead(l);
		return;
	}
	if (cmd === 'preview-opened') {
		printLead(Leads.advance(args[1], 'preview_opened', { by: by || 'pixel', note }));
		return;
	}
	if (cmd === 'paid') {
		printLead(Leads.advance(args[1], 'paid', { by, note }));
		return;
	}
	console.error('usage: triage.js [list|sync-queue|show|approve-reply|invite-dm|reject|preview-opened|paid]');
	process.exit(2);
}

if (require.main === module) {
	main(process.argv).catch((err) => {
		console.error(err.message || err);
		process.exit(1);
	});
}

module.exports = { syncQueue, listOpen, printLead };
