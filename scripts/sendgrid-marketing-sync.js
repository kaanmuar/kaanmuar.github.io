#!/usr/bin/env node
'use strict';
/* Sync opted-in URL Review follow-up askers into SendGrid Marketing Campaigns (#4666).
   Dry-run by default. Never imports Instantly cold leads.

   Usage:
     node scripts/sendgrid-marketing-sync.js                  # print contacts that would upsert
     node scripts/sendgrid-marketing-sync.js --send           # PUT contacts (needs env below)
     node scripts/sendgrid-marketing-sync.js --draft-send     # also create a Single Send *draft* (does not schedule)

   Env:
     SENDGRID_API_KEY
     SENDGRID_MARKETING_LIST_ID
     SENDGRID_MARKETING_SENDER_ID          (only with --draft-send)
     SENDGRID_MARKETING_SUPPRESSION_GROUP  (only with --draft-send)
     SENDGRID_FROM / GOOGLE_APPLICATION_CREDENTIALS for Firestore when not passing --fixture
*/
const path = require('path');
const fs = require('fs');
const marketing = require('../functions/sendgrid-marketing');

const ROOT = path.join(__dirname, '..');

function arg(name) {
	return process.argv.includes(name);
}

function env(name) {
	return String(process.env[name] || '').trim();
}

async function loadReviews() {
	const fixture = process.argv.find((a) => a.startsWith('--fixture='));
	if (fixture) {
		const file = fixture.slice('--fixture='.length);
		return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
	}
	const adminPath = path.join(ROOT, 'functions/node_modules');
	module.paths.unshift(adminPath);
	const { initializeApp, applicationDefault } = require('firebase-admin/app');
	const { getFirestore } = require('firebase-admin/firestore');
	try {
		initializeApp({ credential: applicationDefault() });
	} catch (error) {
		/* already initialized */
	}
	const db = getFirestore();
	const snap = await db.collection('url_reviews').where('followUp', '==', true).limit(500).get();
	return snap.docs.map((d) => Object.assign({ id: d.id }, d.data()));
}

async function main() {
	const doSend = arg('--send');
	const draft = arg('--draft-send');
	const listId = env('SENDGRID_MARKETING_LIST_ID');
	const apiKey = env('SENDGRID_API_KEY');
	const rows = await loadReviews();
	const contacts = marketing.pickOptedInFromReviews(rows);
	console.log('opted-in contacts:', contacts.length);
	contacts.slice(0, 20).forEach((c) => console.log(' -', c.email, c.firstName || '', c.lang || ''));
	if (contacts.length > 20) console.log(' … and', contacts.length - 20, 'more');

	if (!doSend && !draft) {
		console.log('Dry run. Pass --send to upsert into list', listId || '(set SENDGRID_MARKETING_LIST_ID)');
		return;
	}
	if (!apiKey || !listId) {
		console.error('Need SENDGRID_API_KEY and SENDGRID_MARKETING_LIST_ID');
		process.exit(2);
	}
	const up = await marketing.upsertContacts({ apiKey, listIds: [listId], contacts });
	console.log('upsert:', up);

	if (!draft) return;
	const senderId = env('SENDGRID_MARKETING_SENDER_ID');
	const suppression = env('SENDGRID_MARKETING_SUPPRESSION_GROUP');
	if (!senderId || !suppression) {
		console.error('Need SENDGRID_MARKETING_SENDER_ID and SENDGRID_MARKETING_SUPPRESSION_GROUP for --draft-send');
		process.exit(2);
	}
	const ss = await marketing.createSingleSend({
		apiKey,
		name: 'URL Review opted-in ' + new Date().toISOString().slice(0, 10),
		listId,
		senderId,
		suppressionGroupId: suppression,
		subject: 'Your URL Review follow-up',
		htmlContent: '<p>Thanks for asking for a follow-up. We will write the offer copy before scheduling this draft.</p>',
		plainContent: 'Thanks for asking for a follow-up. We will write the offer copy before scheduling this draft.',
	});
	console.log('single-send draft (not scheduled):', ss && ss.id);
	console.log('Schedule from SendGrid UI when copy is ready — Instantly cold lists stay out of Marketing.');
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
