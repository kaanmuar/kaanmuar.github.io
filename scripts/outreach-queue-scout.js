#!/usr/bin/env node
'use strict';
/* Outreach queue scout CLI (#5324). Cloud path: functions/outreachQueueScout (daily).
     node scripts/outreach-queue-scout.js                              # diagnose + learn
     node scripts/outreach-queue-scout.js --dir <qa-lab-outreach> --apply [--n 400]
     node scripts/outreach-queue-scout.js --dir <path> --apply --force
     node scripts/outreach-queue-scout.js --dry
   Needs GOOGLE_APPLICATION_CREDENTIALS or gcloud auth for Firestore. */

const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const scout = require('../functions/outreach-queue-scout');
const so = require('./sweep-outreach');
const Learn = require('../functions/scout-learn');

function arg(argv, name) {
	const i = argv.indexOf(name);
	return i >= 0 ? argv[i + 1] : '';
}

async function main() {
	const argv = process.argv.slice(2);
	const dir = path.resolve(arg(argv, '--dir') || process.env.OUTREACH_DIR || '');
	const dry = argv.includes('--dry') || argv.includes('--dry-run');
	const apply = argv.includes('--apply');
	const force = argv.includes('--force');
	const n = Math.max(1, Math.min(2000, Number(arg(argv, '--n')) || scout.DEFAULT_REFILL));
	const db = so.db();

	const refill =
		apply && dir
			? async ({ n: want }) => {
					const args = [path.join(__dirname, 'sweep-outreach.js'), 'refill', '--dir', dir, '--n', String(want)];
					if (dry) args.push('--dry');
					const out = execFileSync(process.execPath, args, {
						encoding: 'utf8',
						stdio: ['ignore', 'pipe', 'pipe'],
					});
					process.stdout.write(out);
					const m = /Added (\d+) hosts|Would add (\d+) hosts/.exec(out);
					return { added: Number((m && (m[1] || m[2])) || 0), file: out };
				}
			: undefined;

	const out = await scout.run({
		db,
		now: Date.now(),
		dry,
		apply: apply && !!refill,
		force,
		n,
		refill,
	});

	console.log(out.summary);
	for (const p of out.problems) console.log('- ' + p);
	if (apply && !dir) console.log('Tip: pass --dir <qa-lab-outreach> to auto-refill when needed.');
	if (!dry) {
		Learn.learnFile('outreach-queue', out.stats, Date.now());
		await Learn.syncFile('outreach-queue').catch(() => null);
	}
	if (process.env.GITHUB_OUTPUT) {
		fs.appendFileSync(
			process.env.GITHUB_OUTPUT,
			'needs_refill=' + (out.needsRefill ? 'true' : 'false') + '\nlevel=' + out.level + '\n'
		);
	}
	process.exitCode = ['empty', 'skew'].includes(out.level) && !out.acted ? 1 : 0;
}

main().catch((error) => {
	console.error('outreach-queue-scout:', error.message || error);
	process.exit(2);
});
