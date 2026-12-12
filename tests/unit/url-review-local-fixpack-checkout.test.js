'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const urlReview = require('../../functions/url-review-core');
const offers = require('../../functions/url-review-offers');

test('local-fixpack is a flat 9 USD addon purpose (#5201)', () => {
	assert.equal(urlReview.LOCAL_FIXPACK_CENTS, 900);
	const priced = urlReview.priceForLocalFixPack();
	assert.deepEqual(priced, { usd: 9, cents: 900, count: 1, frameworks: [], layers: [] });
	const charged = urlReview.chargedUsd({ purpose: 'local-fixpack', priceUsd: 9, listUsd: 9 });
	assert.equal(charged.usd, 9);
	assert.equal(urlReview.productName('local-fixpack', []), 'QA-lab URL Review Local fix pack');
	assert.ok(offers.ADDONS.indexOf('local-fixpack') !== -1);
});

test('mayAttachLocalFixPack unlocks on paid report or local-fixpack addon', () => {
	assert.equal(urlReview.mayAttachLocalFixPack({ paid: false, addons: [] }), false);
	assert.equal(urlReview.mayAttachLocalFixPack({ paid: false, addons: ['fixlist'] }), false);
	assert.equal(urlReview.mayAttachLocalFixPack({ paid: false, addons: ['local-fixpack'] }), true);
	assert.equal(urlReview.mayAttachLocalFixPack({ paid: true, addons: [] }), true);
});