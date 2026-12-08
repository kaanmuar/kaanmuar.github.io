'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '../..');
const LANGS = ['es', 'pt', 'de', 'fr', 'it'];
const KEYS = [
	'fixVerifyTitle',
	'fixVerifyCounts',
	'fixVerifyResolvedTitle',
	'fixVerifyPersistedTitle',
	'fixVerifyRegressedTitle',
	'fixVerifyNewTitle',
	'fixVerifyCopy',
	'fixVerifyCopied',
	'fixVerifyCopyFailed',
];

function loadCopy(lang) {
	const sandbox = { window: {}, document: { documentElement: { lang }, querySelectorAll: () => [] } };
	vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/qa-review-report-copy.js'), 'utf8'), sandbox);
	return sandbox.window.QAReviewReportCopy;
}

function templates(lang) {
	const source = fs.readFileSync(path.join(ROOT, 'js/qa-review-report-copy.js'), 'utf8');
	const start = source.indexOf('    ' + lang + ': {');
	assert.ok(start >= 0, lang + ' block missing');
	const next = ['en', 'es', 'pt', 'de', 'fr', 'it']
		.map((other) => (other === lang ? -1 : source.indexOf('\n    ' + other + ': {', start + 1)))
		.filter((i) => i > start)
		.concat([source.indexOf('\n  };', start)])
		.sort((a, b) => a - b)[0];
	const section = source.slice(start, next);
	const out = {};
	for (const key of KEYS) {
		const hit = section.match(new RegExp(key + ': "([^"]*)"'));
		out[key] = (hit && hit[1]) || '';
	}
	return out;
}

test('fix verification copy exists in every language (#4829)', () => {
	const slots = (text) => (String(text).match(/\{\w+\}/g) || []).sort().join(' ');
	const en = loadCopy('en');
	const enT = templates('en');
	for (const lang of LANGS) {
		const rc = loadCopy(lang);
		const own = templates(lang);
		for (const key of KEYS) {
			const text = rc.t(key, { resolved: 1, persisted: 2, regressed: 0, neu: 1 });
			const english = en.t(key, { resolved: 1, persisted: 2, regressed: 0, neu: 1 });
			assert.ok(own[key], lang + '.' + key + ' missing');
			assert.notEqual(text, english, lang + '.' + key + ' is still English');
			assert.equal(slots(own[key]), slots(enT[key]), lang + '.' + key + ' slots drift');
			assert.ok(!/\{\w+\}/.test(text), lang + '.' + key + ' left a slot: ' + text);
		}
	}
});

test('qa-review.js paints fix verification from history.fixVerify (#4829)', () => {
	const source = fs.readFileSync(path.join(ROOT, 'js/qa-review.js'), 'utf8');
	assert.ok(source.includes('function fixVerifyBlock(history)'), 'missing fixVerifyBlock');
	assert.ok(source.includes('history.fixVerify'), 'must read fixVerify from compareRuns');
	assert.ok(source.includes('data-fix-verify-copy'), 'copy button required');
	assert.ok(source.includes("rc.t('fixVerifyCopy')"), 'copy label must use report copy');
});