#!/usr/bin/env node
'use strict';
/* URL-run health scout CLI (#5044). Cloud path is functions/urlRunScout.

     node scripts/url-run-scout.js              # probe + optional soft preview
     node scripts/url-run-scout.js --dry-run    # observe only (no issue file)
   Soft preview needs REVIEW_PREVIEW_URL + QA_LAB_MCP_KEY (or cloud job secrets). */

const scout = require('../functions/url-run-scout');
const urlReview = require('../functions/url-review-core');
const Learn = require('../functions/scout-learn');

const dry = process.argv.includes('--dry-run');
const canary = process.env.URL_RUN_SCOUT_CANARY || scout.DEFAULT_CANARY;

async function main() {
	const out = await scout.run({
		probeRead: (url) => urlReview.probeRead(url),
		browseProbe: async (url) => {
			// CLI keeps the Chrome path optional; plain-read classification still runs.
			if (process.env.URL_RUN_SCOUT_BROWSER !== '1') return null;
			const browsed = await urlReview.probeRead(url, { readAs: 'chrome' });
			return {
				ok: !browsed.error && Number(browsed.status) < 400,
				docStatus: browsed.status,
				status: browsed.status,
				challenge: !!browsed.challenge,
				error: browsed.error || '',
			};
		},
		fetchImpl: global.fetch,
		reviewPreviewUrl: process.env.REVIEW_PREVIEW_URL || '',
		mcpKey: process.env.QA_LAB_MCP_KEY || '',
		canary,
		now: Date.now(),
		dry,
	});
	const learned = Learn.learnFile(
		'url-run',
		{
			lessons: out.ok ? [] : ['URL run scout unhealthy: ' + out.why],
			exceptions: (out.problems || []).map((p, i) => ({ id: 'url-run:' + i, note: p })),
			flags: out.ok ? [] : [{ id: 'url-run-' + out.level, note: out.why }],
			acted: out.acted,
		},
		Date.now()
	);
	console.log(out.summary);
	if (learned && learned.slice) console.log('learn: ' + JSON.stringify(learned.slice.lessons || []).slice(0, 200));
	if (!out.ok) process.exitCode = 2;
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
