const test = require('node:test');
const assert = require('node:assert/strict');

const diff = require('../../functions/url-review-category-diff');

test('primaryType maps to schema.org types (#5189)', () => {
	assert.equal(diff.schemaFromPrimary('dentist'), 'Dentist');
	assert.equal(diff.schemaFromPrimary('hardware_store'), 'HardwareStore');
	assert.equal(diff.schemaFromPrimary('italian_restaurant'), 'ItalianRestaurant');
	assert.equal(diff.primaryLabel('hair_salon'), 'Hair Salon');
});

test('aligned when Maps category matches site JSON-LD', () => {
	assert.equal(diff.typesAlign('dentist', ['Dentist']), true);
	assert.equal(diff.typesAlign('restaurant', ['ItalianRestaurant']), true);
	assert.equal(diff.typesAlign('hardware_store', ['Store']), false);
});

test('panel strips to labels only for soft preview', () => {
	const panel = diff.panelFrom(diff.compare('dentist', ['Dentist']));
	assert.deepEqual(panel, { maps: 'Dentist', site: 'Dentist', aligned: true });
});