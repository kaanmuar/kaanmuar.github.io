#!/usr/bin/env node
/* Blow-push free-first recontact (#4862 / #4879): mail past follow-up reviewers and prior outreach contacts.
   No coupon — #4864 unlocks on sign-in. Opt-outs honored. One send per address under
   url_review_campaigns/blow-push-free-first-2026-12/sends (wave1). Day-3 nudge uses
   sends-day3 for people already in sends who have not claimed.

   node scripts/blow-push-recontact.js                     dry run (wave1 leftover)
   node scripts/blow-push-recontact.js --wave day3         dry run day-3 retarget
   node scripts/blow-push-recontact.js --test-owner [--wave day3]
   node scripts/blow-push-recontact.js --send --confirm blow-push-free-first-2026-12 [--wave day3] [--limit 150]
*/
'use strict';

const fs = require('fs');
const path = require('path');
const Module = require('module');
const crypto = require('crypto');
const { execSync } = require('child_process');

const PROJECT = process.env.GCLOUD_PROJECT || 'carlosm-interactive-cv';
const FN = path.join(__dirname, '..', 'functions');
const REVIEW_FN_URL = 'https://us-central1-carlosm-interactive-cv.cloudfunctions.net/reviewUrl';
const KEEP_MS = 400 * 24 * 3600000;
const PAUSE_MS = 2000;
const MAX = 150;
const OWNER = 'kaanmuar@gmail.com';
const CAMPAIGN = 'blow-push-free-first-2026-12';
const OUTREACH_STAGES = new Set(['offered', 'claimed', 'trial_ended', 'discount_sent']);
const CLAIMS = 'url_review_campaign_claims';

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const value = (name) => {
	const i = argv.indexOf(name);
	return i > -1 ? argv[i + 1] : '';
};
const WAVE = value('--wave') === 'day3' ? 'day3' : 'wave1';
const SENDS_COL = WAVE === 'day3' ? 'sends-day3' : 'sends';

const env = {};
fs.readFileSync(path.join(FN, '.env'), 'utf8')
	.split('\n')
	.forEach((line) => {
		const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
		if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
	});

const gcloud = (args) => execSync('gcloud ' + args, { encoding: 'utf8' }).trim();
const fnRequire = Module.createRequire(path.join(FN, 'index.js'));
const launch = require('../functions/launch-campaign');
const mail = require('../functions/blow-push-mail');
const peopleLib = require('../functions/outreach-people');

const mask = (email) => String(email).replace(/^(.)[^@]*(@.).*(\..*)$/, '$1***$2***$3');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hashOf = (email) => crypto.createHash('sha256').update(String(email).toLowerCase()).digest('hex').slice(0, 40);

function db() {
	const { Firestore } = fnRequire('@google-cloud/firestore');
	const { OAuth2Client } = fnRequire('google-auth-library');
	const fresh = () => ({ access_token: gcloud('auth print-access-token'), expiry_date: Date.now() + 45 * 60000 });
	const authClient = new OAuth2Client({ quotaProjectId: PROJECT });
	authClient.refreshHandler = async () => fresh();
	authClient.setCredentials(fresh());
	return new Firestore({ projectId: PROJECT, authClient });
}

function mailer() {
	const sgMail = fnRequire('@sendgrid/mail');
	const key =
		process.env.SENDGRID_API_KEY ||
		env.SENDGRID_API_KEY ||
		gcloud('secrets versions access latest --secret=SENDGRID_API_KEY --project ' + PROJECT);
	const from = env.SENDGRID_FROM;
	if (!key || !from) throw new Error('SendGrid key or SENDGRID_FROM is missing.');
	sgMail.setApiKey(key);
	return { sgMail, from };
}

function message(from, to, built, stopUrl) {
	return {
		to,
		from,
		replyTo: 'qa@carlosandmunoz.com',
		subject: built.subject,
		text: built.text,
		html: built.html,
		categories: [CAMPAIGN, WAVE === 'day3' ? CAMPAIGN + '-day3' : CAMPAIGN + '-wave1'],
		trackingSettings: { clickTracking: { enable: false, enableText: false }, openTracking: { enable: false } },
		headers: { 'List-Unsubscribe': '<' + stopUrl + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
	};
}

async function alreadySent(store, col) {
	const snap = await store.collection('url_review_campaigns').doc(CAMPAIGN).collection(col || 'sends').select().get();
	return new Set(snap.docs.map((d) => d.id));
}

async function claimedEmails(store) {
	const snap = await store.collection(CLAIMS).where('campaignId', '==', CAMPAIGN).select('email').get();
	const out = new Set();
	snap.docs.forEach((doc) => {
		const email = launch.emailOf((doc.data() || {}).email);
		if (email) out.add(email);
	});
	return out;
}

async function audience(store) {
	if (WAVE === 'day3') {
		const [wave1, day3, stops, claimed] = await Promise.all([
			store.collection('url_review_campaigns').doc(CAMPAIGN).collection('sends').get(),
			alreadySent(store, 'sends-day3'),
			launch.optOuts(store),
			claimedEmails(store),
		]);
		const byEmail = new Map();
		wave1.docs.forEach((doc) => {
			const row = doc.data() || {};
			if (row.state !== 'sent') return;
			const email = launch.emailOf(row.email);
			if (!email) return;
			if (launch.optedOut(email, stops)) return;
			if (day3.has(hashOf(email))) return;
			if (claimed.has(email)) return;
			byEmail.set(email, {
				email,
				lang: row.lang || 'en',
				name: row.name || '',
				host: row.host || '',
				source: row.source || 'wave1',
				at: Date.parse(row.at || 0) || 0,
			});
		});
		return {
			list: [...byEmail.values()].sort((a, b) => (b.at || 0) - (a.at || 0)),
			stops: stops.size,
			sent: day3.size,
			claimed: claimed.size,
			rows: wave1.size,
			wave: WAVE,
		};
	}

	const [snap, stops, sent, outreach] = await Promise.all([
		store
			.collection('url_reviews')
			.select('email', 'status', 'source', 'lang', 'createdAt', 'test', 'sweep', 'followUp', 'report.host', 'name')
			.get(),
		launch.optOuts(store),
		alreadySent(store, 'sends'),
		peopleLib.listAll(store, { kind: 'company' }).catch(() => []),
	]);
	const fromReviews = launch.recipients(
		snap.docs.map((doc) => doc.data()),
		stops,
		new Set()
	);
	const byEmail = new Map();
	fromReviews.forEach((p) => {
		if (!sent.has(hashOf(p.email))) byEmail.set(p.email, Object.assign({ source: 'review' }, p));
	});
	(outreach || []).forEach((row) => {
		const email = launch.emailOf(row.email);
		if (!email) return;
		if (launch.optedOut(email, stops)) return;
		if (sent.has(hashOf(email))) return;
		if (!OUTREACH_STAGES.has(row.stage)) return;
		if (byEmail.has(email)) return;
		byEmail.set(email, {
			email,
			lang: row.lang || 'en',
			name: row.name || '',
			host: row.domain || '',
			source: 'outreach',
			at: Date.parse(row.updatedAt || row.createdAt || 0) || 0,
		});
	});
	return {
		list: [...byEmail.values()].sort((a, b) => (b.at || 0) - (a.at || 0)),
		stops: stops.size,
		sent: sent.size,
		rows: snap.size,
		wave: WAVE,
	};
}

async function dryRun() {
	const store = db();
	const found = await audience(store);
	const byLang = {};
	const bySource = {};
	found.list.forEach((p) => {
		byLang[p.lang] = (byLang[p.lang] || 0) + 1;
		bySource[p.source] = (bySource[p.source] || 0) + 1;
	});
	console.log(
		'DRY RUN blow-push ' +
			WAVE +
			': ' +
			found.list.length +
			' to mail (' +
			found.stops +
			' opt-outs, ' +
			found.sent +
			' already sent' +
			(found.claimed != null ? ', ' + found.claimed + ' claimed' : '') +
			'). Sources ' +
			JSON.stringify(bySource) +
			' langs ' +
			JSON.stringify(byLang)
	);
	console.log('Newest five: ' + found.list.slice(0, 5).map((p) => mask(p.email)).join(', '));
}

async function testOwner() {
	const { sgMail, from } = mailer();
	const stopUrl = REVIEW_FN_URL + '/notes/stop?t=blow-push-test';
	const built = mail.blowPushMail('en', { stopUrl, name: 'Carlos', wave: WAVE });
	built.subject = '[TEST' + (WAVE === 'day3' ? ' day3' : '') + '] ' + built.subject;
	await sgMail.send(message(from, OWNER, built, stopUrl));
	console.log('Test blow-push ' + WAVE + ' mail sent to ' + mask(OWNER));
}

async function send() {
	if (value('--confirm') !== CAMPAIGN) throw new Error('Confirm with --confirm ' + CAMPAIGN);
	if (String(env.BLOW_PUSH_RECONTACT_SEND || '').toLowerCase() !== 'on')
		throw new Error('Set BLOW_PUSH_RECONTACT_SEND=on in functions/.env first.');
	const store = db();
	const { sgMail, from } = mailer();
	const found = await audience(store);
	const limit = Math.max(1, Math.min(MAX, Number(value('--limit')) || MAX));
	const batch = found.list.slice(0, limit);
	const tally = { sent: 0, failed: 0, wave: WAVE };
	console.log(
		'SEND blow-push ' + WAVE + ': ' + batch.length + ' of ' + found.list.length + ', pause ' + PAUSE_MS / 1000 + 's'
	);
	for (const person of batch) {
		const ref = store
			.collection('url_review_campaigns')
			.doc(CAMPAIGN)
			.collection(SENDS_COL)
			.doc(hashOf(person.email));
		try {
			const token = crypto.randomBytes(16).toString('hex');
			await store
				.collection('url_review_stop_links')
				.doc(token)
				.set({
					email: person.email,
					lang: person.lang || 'en',
					createdAt: new Date().toISOString(),
					expireAt: new Date(Date.now() + KEEP_MS),
				});
			const stopUrl = REVIEW_FN_URL + '/notes/stop?t=' + token;
			const built = mail.blowPushMail(person.lang || 'en', {
				stopUrl,
				name: person.name || '',
				wave: WAVE,
			});
			await sgMail.send(message(from, person.email, built, stopUrl));
			await ref.set({
				email: person.email,
				lang: person.lang || 'en',
				source: person.source || '',
				host: person.host || '',
				wave: WAVE,
				state: 'sent',
				at: new Date().toISOString(),
			});
			tally.sent += 1;
		} catch (error) {
			await ref
				.set({
					email: person.email,
					wave: WAVE,
					state: 'failed',
					error: String(emailError(error)),
					at: new Date().toISOString(),
				})
				.catch(() => null);
			tally.failed += 1;
		}
		await sleep(PAUSE_MS);
	}
	await sgMail.send({
		to: OWNER,
		from,
		subject: 'Blow-push ' + WAVE + ': ' + tally.sent + ' sent, ' + tally.failed + ' failed',
		text: JSON.stringify(tally) + '. Left: ' + (found.list.length - batch.length),
		categories: [CAMPAIGN + '-summary'],
	});
	console.log(JSON.stringify(tally));
}

function emailError(error) {
	return (error && error.message) || error || 'send failed';
}

const job = flag('--send') ? send : flag('--test-owner') ? testOwner : dryRun;
job().then(
	() => process.exit(0),
	(error) => {
		console.error(error && error.message ? error.message : error);
		process.exit(1);
	}
);
