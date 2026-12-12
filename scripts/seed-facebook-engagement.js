#!/usr/bin/env node
'use strict';
/*
 * Seed engagement_private/facebook from FACEBOOK_PAGE_TOKEN (#5142).
 * Never logs the token. Personal FB browser path stays PAUSED.
 *
 *   FACEBOOK_PAGE_TOKEN=… FACEBOOK_PAGE_ID=… GOOGLE_APPLICATION_CREDENTIALS=… \
 *     node scripts/seed-facebook-engagement.js
 */
const { initializeApp, applicationDefault, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

const PROJECT = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || 'carlosm-interactive-cv';
const GRAPH = 'https://graph.facebook.com/' + (process.env.FACEBOOK_GRAPH_VERSION || 'v23.0');
const DEFAULT_PAGE_ID = '1384763784723160';
const DEFAULT_PAGE = 'qalaburlreview';

async function main() {
	const token = String(process.env.FACEBOOK_PAGE_TOKEN || '').trim();
	const pageId = String(process.env.FACEBOOK_PAGE_ID || DEFAULT_PAGE_ID).trim();
	if (token.length < 20) throw new Error('FACEBOOK_PAGE_TOKEN missing or too short.');
	if (!pageId) throw new Error('FACEBOOK_PAGE_ID missing.');

	const url = new URL(GRAPH + '/' + encodeURIComponent(pageId));
	url.searchParams.set('fields', 'id,name,username');
	const res = await fetch(url, {
		headers: { authorization: 'Bearer ' + token },
		signal: AbortSignal.timeout(30000),
	});
	const json = await res.json().catch(() => ({}));
	if (!res.ok || json.error) {
		const msg = ((json.error && json.error.message) || 'HTTP ' + res.status).slice(0, 200);
		throw new Error('Facebook refused the Page token: ' + msg);
	}
	const id = String(json.id || pageId);
	const page = String(json.username || DEFAULT_PAGE).replace(/^@/, '');

	if (!getApps().length) initializeApp({ credential: applicationDefault(), projectId: PROJECT });
	const db = getFirestore();
	await db
		.collection('engagement_private')
		.doc('facebook')
		.set(
			{
				token,
				pageId: id,
				page,
				handle: 'page ' + page,
				connectedAt: new Date().toISOString(),
				error: '',
			},
			{ merge: true }
		);
	console.log(
		'Seeded engagement_private/facebook for page ' + page + ' (id ' + id + '); personal browser stays PAUSED.'
	);
}

main().catch((error) => {
	console.error(String(error.message || error).slice(0, 300));
	process.exit(1);
});
