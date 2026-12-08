#!/usr/bin/env node
/* Week-1 scorecard for blow-push-free-first-2026-12 (#4879).
   Prints a CSV template (and fills counts from Firestore when credentials work).

   node scripts/blow-push-scorecard.js              # template + live counts if possible
   node scripts/blow-push-scorecard.js --template    # CSV headers only
*/
'use strict';

const fs = require('fs');
const path = require('path');
const Module = require('module');
const { execSync } = require('child_process');

const PROJECT = process.env.GCLOUD_PROJECT || 'carlosm-interactive-cv';
const CAMPAIGN = 'blow-push-free-first-2026-12';
const FN = path.join(__dirname, '..', 'functions');
const OUT_DIR = path.join(__dirname, 'blow-push');
const HEADERS = [
	'day',
	'date',
	'social_impressions',
	'social_clicks_utm',
	'marketing_visits',
	'reviews_started',
	'soft_previews',
	'reports_ready',
	'sign_ins',
	'free_claims',
	'paid_unlocks',
	'day3_mails',
	'notes',
];

const argv = process.argv.slice(2);
const templateOnly = argv.includes('--template');

function gcloud(args) {
	return execSync('gcloud ' + args, { encoding: 'utf8' }).trim();
}

function db() {
	const fnRequire = Module.createRequire(path.join(FN, 'index.js'));
	const { Firestore } = fnRequire('@google-cloud/firestore');
	const { OAuth2Client } = fnRequire('google-auth-library');
	const fresh = () => ({ access_token: gcloud('auth print-access-token'), expiry_date: Date.now() + 45 * 60000 });
	const authClient = new OAuth2Client({ quotaProjectId: PROJECT });
	authClient.refreshHandler = async () => fresh();
	authClient.setCredentials(fresh());
	return new Firestore({ projectId: PROJECT, authClient });
}

function csvEscape(v) {
	const s = String(v == null ? '' : v);
	return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function weekDates(startIso) {
	const start = new Date(startIso || '2026-12-09T05:00:00.000Z');
	const out = [];
	for (let i = 0; i < 7; i++) {
		const d = new Date(start.getTime() + i * 86400000);
		out.push(d.toISOString().slice(0, 10));
	}
	return out;
}

async function liveCounts(store) {
	const [sends, day3, claims] = await Promise.all([
		store.collection('url_review_campaigns').doc(CAMPAIGN).collection('sends').get(),
		store.collection('url_review_campaigns').doc(CAMPAIGN).collection('sends-day3').get(),
		store.collection('url_review_campaign_claims').where('campaignId', '==', CAMPAIGN).get(),
	]);
	return {
		wave1_sent: sends.docs.filter((d) => (d.data() || {}).state === 'sent').length,
		day3_sent: day3.docs.filter((d) => (d.data() || {}).state === 'sent').length,
		claims: claims.size,
	};
}

function templateRows() {
	return weekDates().map((date, i) => {
		const row = { day: i + 1, date };
		HEADERS.slice(2).forEach((h) => {
			row[h] = '';
		});
		return row;
	});
}

function toCsv(rows) {
	const lines = [HEADERS.join(',')];
	rows.forEach((row) => lines.push(HEADERS.map((h) => csvEscape(row[h])).join(',')));
	return lines.join('\n') + '\n';
}

async function main() {
	const rows = templateRows();
	const outFile = path.join(OUT_DIR, 'week1-scorecard.csv');
	fs.mkdirSync(OUT_DIR, { recursive: true });
	fs.writeFileSync(outFile, toCsv(rows));
	console.log('Wrote ' + outFile);

	if (templateOnly) return;

	try {
		const counts = await liveCounts(db());
		console.log(
			'Live so far: wave1_sent=' +
				counts.wave1_sent +
				' day3_sent=' +
				counts.day3_sent +
				' claims=' +
				counts.claims
		);
		console.log(
			'Fill daily: Marketing visits + review sources/actions (blow_push_free_claim) + social-metrics for batch ' +
				CAMPAIGN
		);
	} catch (error) {
		console.log('Live counts skipped: ' + ((error && error.message) || error));
	}
}

main().then(
	() => process.exit(0),
	(error) => {
		console.error(error && error.message ? error.message : error);
		process.exit(1);
	}
);
