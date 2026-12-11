#!/usr/bin/env node
/**
 * Blindar C+ CI fence (#4903): refuse a tree that ripped out the armor markers.
 *   node scripts/blindar-shield-check.js
 * Exit 1 lists missing paths / canary — never prints proprietary heuristics.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CANARY = 'BLINDAR-CANARY-qalab-σ4903-cplus';

const MUST = [
	'LICENSE',
	'NOTICE',
	'AI_TRAINING_POLICY.md',
	'robots.txt',
	'scripts/repo-clone-scout.js',
	'functions/url-review-config.js',
	'docs/blindar-option-c-plus.md',
];

const SNIPPETS = [
	{ file: 'LICENSE', re: /All rights reserved/i },
	{ file: 'AI_TRAINING_POLICY.md', re: /ai-training:\s*disallow/i },
	{ file: 'NOTICE', re: /AI_TRAINING_POLICY/ },
	{ file: 'robots.txt', re: /User-agent:\s*GPTBot/i },
	{ file: 'package.json', re: /"license"\s*:\s*"UNLICENSED"/ },
	{ file: 'functions/url-review-config.js', re: new RegExp(CANARY.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) },
	{ file: 'NOTICE', re: new RegExp(CANARY.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) },
];

function main() {
	const problems = [];
	for (const rel of MUST) {
		if (!fs.existsSync(path.join(ROOT, rel))) problems.push('missing: ' + rel);
	}
	for (const { file, re } of SNIPPETS) {
		const full = path.join(ROOT, file);
		if (!fs.existsSync(full)) continue;
		const text = fs.readFileSync(full, 'utf8');
		if (!re.test(text)) problems.push('marker-missing: ' + file);
	}
	if (problems.length) {
		console.error('Blindar shield-check failed:');
		for (const p of problems) console.error('  ' + p);
		process.exit(1);
	}
	console.log('Blindar shield-check ok (' + MUST.length + ' files, canary present)');
	return 0;
}

module.exports = { CANARY, MUST, SNIPPETS, main };

if (require.main === module) main();
