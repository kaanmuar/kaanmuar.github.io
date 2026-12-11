#!/usr/bin/env node
/*
 * Read-only audit of Firebase Browser + Gemini GCP API key restrictions (#3971, #4887).
 *
 *   node scripts/api-key-referrer-audit.js
 *   node scripts/api-key-referrer-audit.js --json
 *   node scripts/api-key-referrer-audit.js --manual   # steps for #3971 (no gcloud)
 *
 * Uses: gcloud services api-keys list --project carlosm-interactive-cv
 * Requires: gcloud auth login with permission to list API keys. Does not update keys.
 */
'use strict';

const { execFileSync } = require('child_process');
const lib = require('./api-key-referrer-audit-lib.js');

function parseArgs(argv) {
	const out = { json: false, manual: false, project: process.env.GCLOUD_PROJECT || lib.DEFAULT_PROJECT };
	for (const a of argv) {
		if (a === '--json') out.json = true;
		else if (a === '--manual') out.manual = true;
		else if (a === '--project' && argv[argv.indexOf(a) + 1]) out.project = argv[argv.indexOf(a) + 1];
		else if (a.startsWith('--project=')) out.project = a.slice('--project='.length);
		else if (a === '-h' || a === '--help') out.help = true;
	}
	return out;
}

function listKeys(project) {
	const raw = execFileSync(
		'gcloud',
		['services', 'api-keys', 'list', '--project', project, '--format=json'],
		{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
	);
	return JSON.parse(raw);
}

function run(argv) {
	const args = parseArgs(argv);
	if (args.help) {
		console.log(`Usage: node scripts/api-key-referrer-audit.js [--json] [--manual] [--project ID]
Read-only check of Browser + Gemini API key restrictions for #3971.`);
		return 0;
	}
	if (args.manual) {
		console.log(lib.manualRestrictionSteps(args.project));
		return 0;
	}
	let keys;
	try {
		keys = listKeys(args.project);
	} catch (e) {
		const msg = String((e && e.stderr) || e.message || e).trim();
		console.error('gcloud api-keys list failed:\n' + msg + '\nSign in: gcloud auth login');
		return 2;
	}
	const report = lib.finalizeAudit(Object.assign(lib.auditKeyRing(keys), { project: args.project }));
	if (args.json) {
		console.log(JSON.stringify(report, null, 2));
	} else {
		console.log(lib.formatReport(report));
	}
	return report.ok ? 0 : 1;
}

if (require.main === module) {
	process.exit(run(process.argv.slice(2)));
}

module.exports = { run, listKeys };