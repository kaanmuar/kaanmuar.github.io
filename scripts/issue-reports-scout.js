#!/usr/bin/env node
'use strict';
/* Issue-reports scout CLI (#5248 / #5275). Cloud path is functions/issueReportsScout.

     node scripts/issue-reports-scout.js           # needs GOOGLE_APPLICATION_CREDENTIALS or gcloud ADC
     node scripts/issue-reports-scout.js --dry-run # poll + Learn only; do not launchAgent
*/

const path = require('path');
const Module = require('module');
const { execSync } = require('child_process');
const scout = require('../functions/issue-reports-scout');
const Learn = require('../functions/scout-learn');

const PROJECT = process.env.GCLOUD_PROJECT || 'carlosm-interactive-cv';
const FN = path.join(__dirname, '..', 'functions');
const dry = process.argv.includes('--dry-run');

function db() {
	const fnRequire = Module.createRequire(path.join(FN, 'index.js'));
	const { Firestore } = fnRequire('@google-cloud/firestore');
	if (process.env.GOOGLE_APPLICATION_CREDENTIALS) return new Firestore({ projectId: PROJECT });
	const { OAuth2Client } = fnRequire('google-auth-library');
	const fresh = () => ({
		access_token: execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim(),
		expiry_date: Date.now() + 45 * 60000,
	});
	const authClient = new OAuth2Client({ quotaProjectId: PROJECT });
	authClient.refreshHandler = async () => fresh();
	authClient.setCredentials(fresh());
	return new Firestore({ projectId: PROJECT, authClient });
}

async function main() {
	const store = db();
	const out = await scout.run({
		db: store,
		now: Date.now(),
		FieldValue: { serverTimestamp: () => new Date().toISOString() },
		// CLI never launches @cursor; the cloud issueReportsScout job does retries.
		launchAgent: null,
		learnDb: dry ? null : (name, stats, now) => Learn.learnDb(store, name, stats, now),
	});
	console.log((dry ? 'dry: ' : '') + out.note);
	if (out.stats) console.log(JSON.stringify(out.stats));
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
