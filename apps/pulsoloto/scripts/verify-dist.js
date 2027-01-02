/**
 * Smoke-check static dist/ before upload (index, SW, core CSS/JS).
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const REQUIRED = ['index.html', 'sw.js', 'css/app.css', 'js/pulse-engine.js'];

function main() {
	const missing = [];
	for (const rel of REQUIRED) {
		const abs = path.join(DIST, rel);
		if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) missing.push(rel);
	}
	if (missing.length) {
		console.error('verify-dist: missing', missing.join(', '));
		process.exit(1);
	}
	const index = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
	if (!/name=["']x-pulsoloto-build["']/i.test(index)) {
		console.error('verify-dist: index.html missing x-pulsoloto-build meta (run build-static first)');
		process.exit(1);
	}
	console.log(JSON.stringify({ ok: true, files: REQUIRED }));
}

main();
