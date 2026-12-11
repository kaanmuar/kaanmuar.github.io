'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const origins = require('../../functions/url-review-origins');

const SITE = 'https://' + 'carlosandmunoz.com';
const SITE_WWW = 'https://' + 'www.carlosandmunoz.com';
const PRODUCT = 'https://' + 'qalabreview.com';
const PRODUCT_WWW = 'https://' + 'www.qalabreview.com';
const PAGES = 'https://' + 'kaanmuar.github.io';

test('prod list omits GitHub Pages host by default', () => {
	const list = new Set(origins.list({}));
	assert.equal(list.has(PAGES), false);
	assert.equal(list.has(SITE), true);
	assert.equal(list.has(PRODUCT), true);
	assert.equal(list.has(PRODUCT_WWW), true);
});

test('REVIEW_ALLOW_GITHUB_IO=1 adds Pages origin', () => {
	const list = new Set(origins.list({ REVIEW_ALLOW_GITHUB_IO: '1' }));
	assert.equal(list.has(PAGES), true);
});

test('FUNCTIONS_EMULATOR=true adds Pages origin', () => {
	const list = new Set(origins.list({ FUNCTIONS_EMULATOR: 'true' }));
	assert.equal(list.has(PAGES), true);
});

test('pick reflects Origin when allowed', () => {
	const req = { get: (h) => (h === 'origin' ? SITE_WWW : '') };
	assert.equal(origins.pick(req, {}), SITE_WWW);
});

test('pick falls back when Origin is not allowlisted', () => {
	const req = { get: (h) => (h === 'origin' ? 'https://evil.example' : '') };
	assert.equal(origins.pick(req, {}), PRODUCT);
});

test('set matches list length', () => {
	const e = { REVIEW_ALLOW_GITHUB_IO: '1' };
	assert.equal(origins.set(e).size, origins.list(e).length);
});
