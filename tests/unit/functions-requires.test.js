'use strict';
// Firebase uploads only functions/, so a require that leaves it crashes every function on load (#4723, #4761).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const FUNCTIONS = path.join(ROOT, 'functions');
// Browser modules functions also run; the copy under functions/ must match the one pages load.
const SHARED = ['qa-review-consent-proof.js', 'product-events.js'];

function sources(dir) {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		if (entry.name === 'node_modules' || entry.name.startsWith('.')) return [];
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) return sources(full);
		return entry.name.endsWith('.js') ? [full] : [];
	});
}

test('every relative require in functions/ resolves inside functions/', () => {
	const outside = [];
	for (const file of sources(FUNCTIONS)) {
		const text = fs
			.readFileSync(file, 'utf8')
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.replace(/^\s*\/\/.*$/gm, '');
		for (const m of text.matchAll(/require\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)) {
			const target = path.resolve(path.dirname(file), m[1]);
			if (!target.startsWith(FUNCTIONS + path.sep)) outside.push(path.relative(ROOT, file) + ' -> ' + m[1]);
		}
	}
	assert.deepEqual(outside, [], 'copy the module into functions/ and list it in SHARED');
});

test('shared browser modules under functions/ match their js/ copies', () => {
	for (const name of SHARED) {
		assert.equal(
			fs.readFileSync(path.join(FUNCTIONS, name), 'utf8'),
			fs.readFileSync(path.join(ROOT, 'js', name), 'utf8'),
			'functions/' + name + ' drifted from js/' + name + '; copy js/ over it'
		);
	}
});
