'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../../workers/edge-og/src/index.js');

test('PRODUCT_SOFT_CUTOVER defaults on; 0 and false turn the legacy 301 off (#5164)', async () => {
	const { productSoftCutoverOn } = await load();
	assert.equal(productSoftCutoverOn({}), true);
	assert.equal(productSoftCutoverOn(undefined), true);
	assert.equal(productSoftCutoverOn({ PRODUCT_SOFT_CUTOVER: '' }), true);
	assert.equal(productSoftCutoverOn({ PRODUCT_SOFT_CUTOVER: '1' }), true);
	assert.equal(productSoftCutoverOn({ PRODUCT_SOFT_CUTOVER: '0' }), false);
	assert.equal(productSoftCutoverOn({ PRODUCT_SOFT_CUTOVER: 'false' }), false);
	assert.equal(productSoftCutoverOn({ PRODUCT_SOFT_CUTOVER: 'FALSE' }), false);
});

test('edge-og soft 301 sends qa-review and book to qalabreview unless rolled back', async () => {
	const prev = globalThis.fetch;
	const { default: worker } = await load();
	let proxied = 0;
	globalThis.fetch = async () => {
		proxied += 1;
		return new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } });
	};
	try {
		const review = await worker.fetch(new Request('https://carlosandmunoz.com/qa-review.html?utm=1'), {});
		assert.equal(review.status, 301);
		assert.equal(review.headers.get('location'), 'https://qalabreview.com/qa-review.html?utm=1');

		const book = await worker.fetch(new Request('https://carlosandmunoz.com/book.html'), {});
		assert.equal(book.headers.get('location'), 'https://qalabreview.com/book.html');

		const oauth = await worker.fetch(new Request('https://carlosandmunoz.com/qa-review.html?code=abc&state=s1'), {});
		assert.equal(oauth.status, 200);
		assert.equal(proxied, 1);

		const proxyUa = await worker.fetch(
			new Request('https://carlosandmunoz.com/qa-review.html', {
				headers: { 'User-Agent': 'qalabreview-proxy' },
			}),
			{}
		);
		assert.equal(proxyUa.status, 200);
		assert.equal(proxied, 2);

		const rolledBack = await worker.fetch(new Request('https://carlosandmunoz.com/qa-review.html'), {
			PRODUCT_SOFT_CUTOVER: '0',
		});
		assert.equal(rolledBack.status, 200);
		assert.equal(proxied, 3);
	} finally {
		globalThis.fetch = prev;
	}
});
