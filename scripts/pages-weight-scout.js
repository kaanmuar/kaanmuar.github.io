#!/usr/bin/env node
'use strict';
/* Pages weight scout CLI (#4740). Cloud path is functions/pagesWeightScout (daily, files the issue);
   this one only reads and prints, so an agent can check a change before it merges.

     node scripts/pages-weight-scout.js                         # the live report + newest Pages run
     node scripts/build-pages.js _site && node scripts/pages-weight-scout.js --report _site/assets/pages-weight.json
   Needs gh auth for the Pages run; the report alone works without it. */

const fs = require('fs');
const { execFileSync } = require('child_process');
const scout = require('../functions/pages-weight-scout');
const Learn = require('../functions/scout-learn');

const at = process.argv.indexOf('--report');
const local = at > 0 ? process.argv[at + 1] : '';

function gh(path) {
	return JSON.parse(
		execFileSync('gh', ['api', path.replace(/^\//, '')], {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
			timeout: 30000,
		})
	);
}

async function main() {
	const report = local ? JSON.parse(fs.readFileSync(local, 'utf8')) : null;
	const out = await scout.run({
		fetchImpl: global.fetch,
		githubGet: async (path) => gh(path),
		report,
		now: Date.now(),
		dry: true,
	});
	console.log(out.summary);
	for (const p of out.problems) console.log('- ' + p);
	if (['warn', 'over'].includes(out.level)) {
		const shown = report || (await scout.readReport(global.fetch));
		console.log('\n' + scout.playbook(shown, out));
	}
	if (!local) Learn.learnFile('pages-weight', out.stats, Date.now());
	process.exitCode = out.level === 'over' ? 1 : 0;
}

main().catch((error) => {
	console.error('pages-weight-scout:', error.message || error);
	process.exit(2);
});
