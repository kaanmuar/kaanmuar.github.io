const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { canonicalEmail } = require('../../functions/url-review-email-canonical');

describe('canonicalEmail (#5301)', () => {
	test('lowercases and trims', () => {
		assert.equal(canonicalEmail('  Ana@Example.ORG '), 'ana@example.org');
	});

	test('strips plus tags on every host', () => {
		assert.equal(canonicalEmail('carlos+1@platzi.com'), 'carlos@platzi.com');
		assert.equal(canonicalEmail('carlos+student@platzi.com'), 'carlos@platzi.com');
		assert.equal(canonicalEmail('a+b+c@school.edu'), 'a@school.edu');
	});

	test('Gmail drops dots and maps googlemail', () => {
		assert.equal(canonicalEmail('k.a.a.n.m.u.a.r@gmail.com'), 'kaanmuar@gmail.com');
		assert.equal(canonicalEmail('kaanmuar+free@gmail.com'), 'kaanmuar@gmail.com');
		assert.equal(canonicalEmail('K.Aanmuar+x@googlemail.com'), 'kaanmuar@gmail.com');
	});

	test('non-Gmail keeps dots in the local part', () => {
		assert.equal(canonicalEmail('first.last@platzi.com'), 'first.last@platzi.com');
		assert.equal(canonicalEmail('first.last+1@platzi.com'), 'first.last@platzi.com');
	});

	test('rejects empty or broken addresses', () => {
		assert.equal(canonicalEmail(''), '');
		assert.equal(canonicalEmail('no-at'), '');
		assert.equal(canonicalEmail('+only@x.com'), '');
		assert.equal(canonicalEmail('a..b@x.com'), '');
	});
});
