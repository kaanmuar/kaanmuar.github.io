#!/usr/bin/env node
'use strict';
/*
 * Ingest agency-prospect scout stats into Jarvis Learn (#4641).
 * Reads last-stats.json from the private qa-lab-outreach agencies cache
 * (or --stats path), then Learn.learnFile('agency-prospect') + syncFile.
 *
 *   node scripts/agency-scout-ingest.js
 *   node scripts/agency-scout-ingest.js --stats /path/to/last-stats.json
 */
const fs = require('fs');
const path = require('path');
const Learn = require('../functions/scout-learn');

const DEFAULT = path.join(
	process.env.HOME || '',
	'Documents/GitHub/qa-lab-outreach/prospects/agencies/.cache/agency-scout/last-stats.json'
);

function main() {
	const args = process.argv.slice(2);
	let statsPath = DEFAULT;
	for (let i = 0; i < args.length; i++) {
		if (args[i] === '--stats' && args[i + 1]) statsPath = args[++i];
	}
	if (!fs.existsSync(statsPath)) {
		console.error('No stats file at', statsPath);
		process.exit(1);
	}
	const raw = JSON.parse(fs.readFileSync(statsPath, 'utf8'));
	const d = raw.discover || {};
	const e = raw.enrich || {};
	const p = raw.publish || {};
	const stats = {
		added: Number(d.added) || 0,
		rows: Number(p.rows) || 0,
		metros: Array.isArray(d.metros) ? d.metros.length : Number(d.metros) || 0,
		withEmail: Number(e.with_any_email) || 0,
		sheetOk: !!p.sheet_ok,
	};
	const now = Date.now();
	const learned = Learn.learnFile('agency-prospect', stats, now);
	console.log(
		JSON.stringify(
			{
				scout: 'agency-prospect',
				stats,
				asked: (learned.asked || []).map((q) => q.id),
				runs: learned.slice && learned.slice.runs,
			},
			null,
			2
		)
	);
	return Learn.syncFile('agency-prospect')
		.catch(() => null)
		.then(() => 0);
}

main().then((code) => process.exit(code || 0));
