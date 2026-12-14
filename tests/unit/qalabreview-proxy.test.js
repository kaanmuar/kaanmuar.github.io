'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../../qalabreview/src/proxy.js');

test('product HTML, book, and asset prefixes are proxied (#5148)', async () => {
	const { isProductPath } = await load();
	assert.equal(isProductPath('/qa-review.html'), true);
	assert.equal(isProductPath('/qa-review-es.html'), true);
	assert.equal(isProductPath('/qa-review-pay-pt.html'), true);
	assert.equal(isProductPath('/qa-review-account.html'), true);
	assert.equal(isProductPath('/book.html'), true);
	assert.equal(isProductPath('/live.html'), true);
	assert.equal(isProductPath('/social/auto-1.html'), true);
	assert.equal(isProductPath('/js/qa-review-auth.js'), true);
	assert.equal(isProductPath('/css/qa-review-run.css'), true);
	assert.equal(isProductPath('/assets/qa-review-logo.png'), true);
	assert.equal(isProductPath('/vendor/three/build/three.module.js'), true);
	assert.equal(isProductPath('/en'), false);
	assert.equal(isProductPath('/en/agencies'), false);
	assert.equal(isProductPath('/yt'), false);
});
