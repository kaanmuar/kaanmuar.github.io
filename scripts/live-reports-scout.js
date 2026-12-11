#!/usr/bin/env node
'use strict';
/* Live Reports scout CLI (#4723). Cloud path is functions/liveReportsScout; this is for
   manual checks and optional Actions.

     node scripts/live-reports-scout.js              # observe + dispatch when needed
     node scripts/live-reports-scout.js --dry-run    # observe only
   Needs gh auth (GH_TOKEN) for GitHub reads/dispatches. */

const { execFileSync } = require('child_process');
const scout = require('../functions/live-reports-scout');
const Learn = require('../functions/scout-learn');

const dry = process.argv.includes('--dry-run');

function gh(args) {
	const out = execFileSync('gh', ['api', ...args], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
		timeout: 30000,
		maxBuffer: 8 * 1024 * 1024,
	});
	return JSON.parse(out);
}

async function main() {
	const fetchImpl = global.fetch;
	const githubGet = async (path) => gh([path.replace(/^\//, '')]);
	const dispatch = async (inputs) => {
		const body = JSON.stringify({ ref: 'main', inputs });
		execFileSync(
			'gh',
			[
				'api',
				'-X',
				'POST',
				'repos/kaanmuar/kaanmuar.github.io/actions/workflows/auto-live-reports.yml/dispatches',
				'-H',
				'Content-Type: application/json',
				'--input',
				'-',
			],
			{ input: body, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 30000 }
		);
	};
	const out = await scout.run({
		fetchImpl,
		githubGet,
		dispatch,
		now: Date.now(),
		dry,
	});
	const learned = Learn.learnFile(
		'live-reports',
		{
			lessons: out.ok ? [] : ['Scout saw Live Reports unhealthy: ' + out.why],
			odds:
				out.facts && Number.isFinite(out.facts.count)
					? [{ id: 'live-reports-count', label: 'count', value: out.facts.count }]
					: [],
			exceptions: (out.problems || []).map((p, i) => ({ id: 'live-reports:' + i, note: p })),
			flags: out.ok ? [] : [{ id: 'live-reports-unhealthy', note: out.why }],
			acted: out.acted,
		},
		Date.now()
	);
	console.log(out.summary);
	if (learned && learned.slice) console.log('learn: ' + JSON.stringify(learned.slice.lessons || []).slice(0, 200));
	if (!out.ok && !out.acted) process.exitCode = 2;
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
