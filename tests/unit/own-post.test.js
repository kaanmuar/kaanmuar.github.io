'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const own = require('../../scripts/own-post');
const q = require('../../scripts/open-social-queue');

function stubBatch(root, name, withInbox) {
	const dir = path.join(root, 'media/social-posts', name);
	fs.mkdirSync(path.join(dir, 'feed'), { recursive: true });
	fs.writeFileSync(
		path.join(dir, 'captions.json'),
		JSON.stringify({
			'01-a': { x: 'Hello\n\ncarlosandmunoz.com/qa-review?live=a&utm_source=x', instagram: 'IG', lang: 'en' },
		})
	);
	fs.writeFileSync(
		path.join(dir, 'calendar.csv'),
		'Date,Time,Channel,Post,Asset\n2026-12-16,09:00,x,01-a,feed/01-a.jpg\n'
	);
	if (withInbox) {
		const inbox = path.join(root, 'media/social-posts', 'inbox-2026-12-16-zz');
		fs.mkdirSync(inbox, { recursive: true });
		fs.writeFileSync(path.join(inbox, 'captions.json'), '{}');
		fs.writeFileSync(
			path.join(inbox, 'calendar.csv'),
			'Date,Time,Channel,Post,Asset\n2026-12-16,09:00,x,01-a,feed/01-a.jpg\n'
		);
	}
}

test('ownBatches lists only own-* folders that pass open-social batch rules', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'own-post-'));
	stubBatch(root, 'own-2026-12-16-abc', true);
	stubBatch(root, 'tips-2026-10', false);
	fs.mkdirSync(path.join(root, 'media/social-posts', 'own-bad'), { recursive: true });
	assert.deepEqual(own.ownBatches(root), ['own-2026-12-16-abc']);
});

test('validateBatch rejects non-own names', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'own-post-'));
	stubBatch(root, 'inbox-2026-12-16-zz', false);
	assert.throws(() => own.validateBatch('inbox-2026-12-16-zz', root), /own-\*/);
});

test('dry-run postOwn plans open-social slots without writing the ledger', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'own-post-'));
	const batch = 'own-2026-12-16-dry';
	stubBatch(root, batch, false);
	const list = q.posts(batch, root, 'bluesky');
	assert.equal(list.length, 1);
	const ledgerPath = path.join(root, 'assets/social/open-social.json');
	fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
	fs.writeFileSync(ledgerPath, JSON.stringify({ posts: {} }) + '\n');
	const before = fs.readFileSync(ledgerPath, 'utf8');
	return own.postOwn([batch], { 'dry-run': true }, root).then((broken) => {
		assert.equal(broken, false);
		assert.equal(fs.readFileSync(ledgerPath, 'utf8'), before);
	});
});

test('bufferHint names buffer-queue with optional dry-run', () => {
	assert.match(own.bufferHint('own-2026-12-16-x', true), /--batch own-2026-12-16-x --dry-run/);
	assert.match(own.bufferHint('own-2026-12-16-x', false), /--batch own-2026-12-16-x/);
	assert.doesNotMatch(own.bufferHint('own-2026-12-16-x', false), /--dry-run/);
});
