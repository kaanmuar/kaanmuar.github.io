'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const lib = require('../../scripts/api-key-referrer-audit-lib.js');

const FIX = path.join(__dirname, '..', 'fixtures', 'api-key-referrer-audit');

test('normalizeReferrer adds scheme and wildcard', () => {
	assert.equal(lib.normalizeReferrer('carlosandmunoz.com'), 'https://carlosandmunoz.com/*');
	assert.equal(lib.normalizeReferrer('http://127.0.0.1:8765/*'), 'http://127.0.0.1:8765/*');
});

test('patternAllows matches port-specific wildcards', () => {
	assert.equal(lib.patternAllows('http://127.0.0.1:8765/*', 'http://127.0.0.1:8765/qa-review.html'), true);
	assert.equal(lib.patternAllows('http://127.0.0.1/*', 'http://127.0.0.1:8765/qa-review.html'), false);
	assert.equal(lib.patternAllows('https://carlosandmunoz.com/*', 'https://www.carlosandmunoz.com/x'), false);
});

test('auditBrowserKey fails when referrers missing', () => {
	const key = JSON.parse(fs.readFileSync(path.join(FIX, 'browser-unrestricted.json'), 'utf8'));
	const out = lib.auditBrowserKey(key);
	assert.equal(out.ok, false);
	assert.ok(out.missing.length > 0);
});

test('auditKeyRing passes fixture allowlist', () => {
	const keys = JSON.parse(fs.readFileSync(path.join(FIX, 'gcloud-keys.json'), 'utf8'));
	const report = lib.auditKeyRing(keys);
	assert.equal(report.ok, true);
	assert.equal(report.browser.missing.length, 0);
	assert.equal(report.gemini.ok, true);
	assert.equal(report.android.ok, true);
});

test('manualRestrictionSteps mentions Gemini server-only', () => {
	const text = lib.manualRestrictionSteps();
	assert.match(text, /generativelanguage/);
	assert.match(text, /HTTP referrer/);
});