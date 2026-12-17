'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ig = require('../../scripts/engagement-browser/instagram-highlights');

test('titleFor maps each compare language and refuses unknown / overlong', () => {
	assert.equal(ig.titleFor('es'), 'Comparar ES');
	assert.equal(ig.titleFor('EN'), 'Compare EN');
	assert.equal(ig.titleFor('pt').length <= ig.TITLE_MAX, true);
	assert.throws(() => ig.titleFor('xx'), /Unknown compare language/);
});

test('trayItems normalizes highlight tray payloads', () => {
	const trays = ig.trayItems({
		tray: [
			{ id: 'highlight:111', title: 'Comparar ES', media_count: 2 },
			{ pk: 222, title: ' Compare EN ', items: [{}, {}] },
		],
	});
	assert.deepEqual(trays, [
		{ id: '111', title: 'Comparar ES', mediaCount: 2 },
		{ id: '222', title: 'Compare EN', mediaCount: 2 },
	]);
});

test('trayItems reads GraphQL highlights.edges', () => {
	const trays = ig.trayItems({
		data: {
			highlights: {
				edges: [{ node: { id: 'highlight:99', title: 'Comparar ES', media_count: 1 } }],
			},
		},
	});
	assert.deepEqual(trays, [{ id: '99', title: 'Comparar ES', mediaCount: 1 }]);
});

test('mediaKeys appends userPk for create/edit_reel', () => {
	assert.deepEqual(ig.mediaKeys(['111', '222_9'], '9'), ['111_9', '222_9']);
});

test('isHtmlPayload detects Instagram HTML shells', () => {
	assert.equal(ig.isHtmlPayload('<!DOCTYPE html>'), true);
	assert.equal(ig.isHtmlPayload({ 0: '<', 1: '!', 2: 'D' }), true);
	assert.equal(ig.isHtmlPayload({ reel: { id: '1' } }), false);
});

test('markSynced and readSynced round-trip', () => {
	const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ig-hl-')), 'synced.json');
	ig.markSynced('es:123', { title: 'Comparar ES' }, file);
	const all = ig.readSynced(file);
	assert.equal(all['es:123'].title, 'Comparar ES');
	assert.ok(all['es:123'].at);
});

test('TRAYS covers all six hub languages', () => {
	assert.deepEqual(Object.keys(ig.TRAYS).sort(), ['de', 'en', 'es', 'fr', 'it', 'pt']);
});

test('compareStorySends picks instagram-story sends from compare batches', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ig-hl-ledger-'));
	const batch = 'compare-2026-01';
	fs.mkdirSync(path.join(root, 'assets/social'), { recursive: true });
	fs.mkdirSync(path.join(root, 'media/social-posts', batch), { recursive: true });
	fs.writeFileSync(
		path.join(root, 'media/social-posts', batch, 'captions.json'),
		JSON.stringify({ 'acme-vs-us': { lang: 'es' }, 'other-vs-us': { lang: 'en' } })
	);
	fs.writeFileSync(
		path.join(root, 'assets/social/open-social.json'),
		JSON.stringify({
			posts: {
				[batch + '/acme-vs-us']: [
					{ channel: 'instagram-story', result: 'sent', id: '111', at: '2026-01-02T00:00:00Z' },
					{ channel: 'instagram', result: 'sent', id: 'feed-only' },
				],
				[batch + '/other-vs-us']: [
					{ channel: 'instagram-story', result: 'sent', id: '222', at: '2026-01-01T00:00:00Z' },
				],
				'promo-2026/foo': [{ channel: 'instagram-story', result: 'sent', id: '999' }],
			},
		})
	);
	const sends = ig.compareStorySends({ root });
	assert.deepEqual(
		sends.map((s) => s.mediaId),
		['222', '111']
	);
	assert.equal(sends[0].lang, 'en');
	assert.equal(sends[1].lang, 'es');
});

test('pickTrayForTitle prefers canonical ids over duplicates', () => {
	const trays = [
		{ id: '111', title: 'Consejos' },
		{ id: '18077732663566703', title: 'Consejos' },
	];
	assert.equal(ig.pickTrayForTitle(trays, 'Consejos', ['18077732663566703']).id, '18077732663566703');
	assert.equal(ig.pickTrayForTitle(trays, 'Missing'), null);
});

