'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const origins = require('../../functions/url-review-origins');

test('prod list omits kaanmuar.github.io by default', () => {
	const list = origins.list({});
	assert.ok(!list.includes('https://kaanmuar.github.io'));
	assert.ok(list.includes('https://carlosandmunoz.com'));
});

test('REVIEW_ALLOW_GITHUB_IO=1 adds Pages origin', () => {
	const list = origins.list({ REVIEW_ALLOW_GITHUB_IO: '1' });
	assert.ok(list.includes('https://kaanmuar.github.io'));
});

test('FUNCTIONS_EMULATOR=true adds Pages origin', () => {
	const list = origins.list({ FUNCTIONS_EMULATOR: 'true' });
	assert.ok(list.includes('https://kaanmuar.github.io'));
});

test('pick reflects Origin when allowed', () => {
	const req = { get: (h) => (h === 'origin' ? 'https://www.carlosandmunoz.com' : '') };
	assert.equal(origins.pick(req, {}), 'https://www.carlosandmunoz.com');
});

test('pick falls back when Origin is not allowlisted', () => {
	const req = { get: (h) => (h === 'origin' ? 'https://evil.example' : '') };
	assert.equal(origins.pick(req, {}), 'https://carlosandmunoz.com');
});

test('set matches list length', () => {
	const e = { REVIEW_ALLOW_GITHUB_IO: '1' };
	assert.equal(origins.set(e).size, origins.list(e).length);
});
