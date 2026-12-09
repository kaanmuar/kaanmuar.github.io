#!/usr/bin/env node
'use strict';
/**
 * Seed Firestore review_engine/config with Blindar C+ brain knobs (#4922).
 *
 * By default omits aiProbePrompts. Pass --with-prompts to merge the full probe pack into Firestore.
 *
 * Usage:
 *   node scripts/blindar-seed-brain.js           # merge-write (default fields only)
 *   node scripts/blindar-seed-brain.js --dry-run
 *   node scripts/blindar-seed-brain.js --with-prompts
 *
 * Auth: GOOGLE_APPLICATION_CREDENTIALS or gcloud application-default credentials.
 * Project: GCLOUD_PROJECT, GCP_PROJECT, or carlosm-interactive-cv.
 */
const path = require('path');

const ROOT = path.join(__dirname, '..');
const FN_MODS = path.join(ROOT, 'functions/node_modules');
const { DEFAULTS } = require(path.join(ROOT, 'functions/url-review-config'));

const PROJECT =
	process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'carlosm-interactive-cv';

const DOC_PATH = 'review_engine/config';

function plain(obj) {
	return JSON.parse(JSON.stringify(obj));
}

function buildPayload(withPrompts) {
	const d = DEFAULTS;
	const payload = {
		version: d.version,
		canary: d.canary,
		areaWeight: plain(d.areaWeight),
		severityPoints: plain(d.severityPoints),
		impact: plain(d.impact),
		verdictWeight: plain(d.verdictWeight),
		rescueIntro: [...d.rescueIntro],
		blindar: '#4922',
		updatedAt: new Date().toISOString(),
	};
	if (withPrompts) {
		payload.aiProbePrompts = plain(d.aiProbePrompts);
		payload.aiProbePromptsNote = 'Seeded from url-review-ai-probe-prompts.js via --with-prompts.';
	} else {
		payload.aiProbePromptsNote =
			'Not seeded; defaults from functions/url-review-ai-probe-prompts.js until a smaller override is needed.';
	}
	return payload;
}

function summarize(payload) {
	const keys = Object.keys(payload);
	const lines = keys.map((k) => {
		if (k === 'rescueIntro') return `  rescueIntro: [${payload.rescueIntro.length} lines]`;
		if (typeof payload[k] === 'object' && payload[k] !== null && !Array.isArray(payload[k])) {
			return `  ${k}: ${JSON.stringify(payload[k])}`;
		}
		if (k === 'aiProbePrompts') return `  ${k}: langs=${Object.keys(payload[k]||{}).join(',')}`;
		if (k === 'aiProbePromptsNote') return `  ${k}: (note)`;
		return `  ${k}: ${JSON.stringify(payload[k])}`;
	});
	return lines.join('\n');
}

async function main() {
	const dry = process.argv.includes('--dry-run');
	const withPrompts = process.argv.includes('--with-prompts');
	const payload = buildPayload(withPrompts);

	console.log('project:', PROJECT);
	console.log('doc:', DOC_PATH);
	console.log('fields:\n' + summarize(payload));

	if (dry) {
		console.log('\n--dry-run: no Firestore write');
		return;
	}

	module.paths.unshift(FN_MODS);
	const { initializeApp, applicationDefault, getApps } = require('firebase-admin/app');
	const { getFirestore } = require('firebase-admin/firestore');

	if (!getApps().length) {
		initializeApp({
			projectId: PROJECT,
			credential: applicationDefault(),
		});
	}

	const db = getFirestore();
	const ref = db.collection('review_engine').doc('config');
	await ref.set(payload, { merge: true });
	const snap = await ref.get();
	console.log('\nseeded: yes');
	console.log('exists:', snap.exists);
	console.log(
		'written keys:',
		Object.keys(snap.data() || {})
			.sort()
			.join(', ')
	);
}

main().catch((err) => {
	console.error('seeded: no');
	console.error(err.message || err);
	process.exit(1);
});
