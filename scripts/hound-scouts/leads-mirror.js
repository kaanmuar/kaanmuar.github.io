#!/usr/bin/env node
/** Mirror hound leads to Firestore for Jarvis (#4744).
 *  The file store (assets/social/hound-leads.json) stays the source of truth; this copies a trimmed,
 *  read-only view into hound_leads/{lead_id} so Jarvis > Scouts can show state counts and SLA.
 *  Drafted replies and DMs are NOT mirrored (they stay in the file, human-gated).
 *
 *    node scripts/hound-scouts/leads-mirror.js            dry run: print what would be written
 *    node scripts/hound-scouts/leads-mirror.js --apply    write (uses the signed-in gcloud account)
 */
'use strict';

const path = require('path');
const Module = require('module');
const { execSync } = require('child_process');

const COLLECTION = 'hound_leads';
const CLOSED = ['paid', 'rejected', 'expired'];

/** Trimmed doc for one lead. No drafts, no author handle: Jarvis needs state and SLA, not the message text. */
function toDoc(lead, now) {
	const states = lead.states || [];
	const last = states[states.length - 1] || null;
	return {
		lead_id: lead.lead_id,
		state: lead.state,
		open: !CLOSED.includes(lead.state),
		platform: lead.platform || '',
		thread_url: lead.thread_url || '',
		title: String(lead.title || '').slice(0, 140),
		cluster_id: lead.cluster_id || '',
		scout_id: lead.scout_id || '',
		intent_heat_score: Number(lead.intent_heat_score) || 0,
		suggested_sku: lead.suggested_sku || '',
		sla_due_at: lead.sla_due_at || null,
		soft_preview_url: lead.soft_preview_url || '',
		state_at: last ? last.at : null,
		state_by: last ? last.by : null,
		mirrored_at: new Date(now || Date.now()).toISOString(),
	};
}

/** Counts Jarvis shows: per state, open total, overdue (open, past SLA, still waiting on a human). */
function summarize(docs, now) {
	const at = Number(now) || Date.now();
	const byState = {};
	let open = 0;
	let overdue = 0;
	let oldestOverdueMs = 0;
	(docs || []).forEach((d) => {
		byState[d.state] = (byState[d.state] || 0) + 1;
		if (!d.open) return;
		open += 1;
		const due = d.sla_due_at ? Date.parse(d.sla_due_at) : NaN;
		if (Number.isFinite(due) && due < at && (d.state === 'queued' || d.state === 'scored')) {
			overdue += 1;
			oldestOverdueMs = Math.max(oldestOverdueMs, at - due);
		}
	});
	return {
		total: (docs || []).length,
		open,
		overdue,
		byState,
		oldestOverdueHours: Math.round(oldestOverdueMs / 3600000),
	};
}

/** Upsert every lead (merge). Firestore batches cap at 500 writes. */
async function mirror(db, leads, now) {
	const docs = leads.map((l) => toDoc(l, now));
	for (let i = 0; i < docs.length; i += 400) {
		const batch = db.batch();
		docs.slice(i, i + 400).forEach((d) => batch.set(db.collection(COLLECTION).doc(d.lead_id), d, { merge: true }));
		await batch.commit();
	}
	return docs;
}

function cliDb() {
	const PROJECT = process.env.GCLOUD_PROJECT || 'carlosm-interactive-cv';
	const fnRequire = Module.createRequire(path.join(__dirname, '..', '..', 'functions', 'index.js'));
	const { Firestore } = fnRequire('@google-cloud/firestore');
	const { OAuth2Client } = fnRequire('google-auth-library');
	const gcloud = (cmd) => execSync('gcloud ' + cmd, { encoding: 'utf8' }).trim();
	const fresh = () => ({ access_token: gcloud('auth print-access-token'), expiry_date: Date.now() + 45 * 60000 });
	const authClient = new OAuth2Client({ quotaProjectId: PROJECT });
	authClient.refreshHandler = async () => fresh();
	authClient.setCredentials(fresh());
	return new Firestore({ projectId: PROJECT, authClient });
}

async function main() {
	const Leads = require('./leads');
	const leads = Leads.list({});
	const docs = leads.map((l) => toDoc(l));
	console.log(JSON.stringify(summarize(docs)));
	if (!process.argv.includes('--apply')) {
		console.log('dry run: ' + docs.length + ' leads would be written to ' + COLLECTION + ' (pass --apply to write)');
		return;
	}
	await mirror(cliDb(), leads);
	console.log('mirrored ' + docs.length + ' leads to ' + COLLECTION);
}

if (require.main === module) {
	main().catch((e) => {
		console.error(e.message || e);
		process.exit(1);
	});
}

module.exports = { COLLECTION, toDoc, summarize, mirror };
