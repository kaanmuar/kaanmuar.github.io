#!/usr/bin/env node
/* Marketing health scout CLI (#5352). Cloud path is functions/marketingHealthScout
   (ops-schedule every ~4h + reflect after marketing_sync). This is for local/dry checks. */
'use strict';
const path = require('path');
const scout = require('../functions/marketing-health-scout');
const sync = require('./jarvis-marketing-sync');

const args = process.argv.slice(2);
const dry = args.includes('--dry') || args.includes('--dry-run');
const dirArg = args.find((a) => a.startsWith('--dir='));
const dir = dirArg ? dirArg.slice('--dir='.length) : '';

async function main() {
	let linkedin = null;
	if (dir) {
		linkedin = sync.linkedin(path.resolve(dir));
		console.log(
			JSON.stringify(
				{
					date: linkedin.date,
					items: linkedin.items.length,
					emptyStreak: linkedin.emptyStreak,
					left: linkedin.left,
					companyUrls: linkedin.companyUrls,
					why: linkedin.why,
				},
				null,
				2
			)
		);
	}
	const verdict = scout.diagnose(linkedin, null, Date.now());
	console.log((verdict.ok ? 'ok' : verdict.level) + ': ' + verdict.why);
	if (verdict.playbook) console.log('playbook: ' + verdict.playbook);
	if (dry || !process.env.FIREBASE_SERVICE_ACCOUNT) {
		if (!dry && !process.env.FIREBASE_SERVICE_ACCOUNT)
			console.log('(no FIREBASE_SERVICE_ACCOUNT — diagnose only; cloud job owns learn)');
		return;
	}
	const admin = require('firebase-admin');
	if (!admin.apps.length) {
		admin.initializeApp({
			credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)),
		});
	}
	const out = await scout.run({ db: admin.firestore(), now: Date.now(), linkedin, dry: false });
	console.log(out.summary);
}

main().catch((error) => {
	console.error(error.message || error);
	process.exit(1);
});
