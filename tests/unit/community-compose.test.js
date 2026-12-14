const test = require('node:test');
const assert = require('node:assert/strict');
const compose = require('../../scripts/community-compose');

const sample = {
	key: 'auto-2026-11-20/58-u-example',
	id: 'auto-2026-11-20/58-u-example',
	batch: 'auto-2026-11-20',
	slug: '58-u-example',
	kind: 'review',
	lang: 'en',
	date: '2026-11-20',
	title: 'example.com: HSTS gap',
	text: 'The site answers over HTTPS.\n\n#QA #WebSecurity\nhttps://example.com',
	image: '',
};

test('altTitles prefixes Show HN', () => {
	const t = compose.altTitles(sample);
	assert.equal(t.hn, 'Show HN: example.com: HSTS gap');
	assert.equal(t.lobsters, 'example.com: HSTS gap');
});

test('tagPack fills qiita and lobsters', () => {
	const tags = compose.tagPack(sample);
	assert.ok(tags.qiita.length >= 1);
	assert.ok(tags.lobsters.includes('testing') || tags.lobsters.includes('web'));
	assert.ok(tags.devto.every((t) => /^[a-z0-9]+$/.test(t)));
});

test('packFor carries jp review and media brand roots', () => {
	const pack = compose.packFor(sample);
	assert.match(pack.jpReview, /JP review/);
	assert.equal(pack.media.brand.es, 'media/community-networks/es');
	assert.equal(pack.bodies.hub.includes('auto-2026-11-20'), true);
});
