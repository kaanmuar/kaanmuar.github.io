'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const density = require('../../scripts/story-density');

test('adds a second instagram-story on the alternate window when a spare story card exists', () => {
	const batchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'story-density-'));
	fs.mkdirSync(path.join(batchDir, 'story'), { recursive: true });
	fs.writeFileSync(path.join(batchDir, 'story', '02-b.jpg'), 'x');
	const rows = [
		{ date: '2026-12-16', time: '09:00', channel: 'instagram-story', slug: '01-a', asset: 'story/01-a.jpg' },
		{ date: '2026-12-16', time: '11:00', channel: 'instagram', slug: '01-a', asset: 'feed/01-a.jpg' },
	];
	const captions = {
		'01-a': {},
		'02-b': {},
	};
	const extra = density.extraStoryRows(rows, { batchDir, captions });
	assert.equal(extra.length, 1);
	assert.equal(extra[0].slug, '02-b');
	assert.equal(extra[0].time, '21:00');
});

test('does not add extras when the batch already has more than twelve posts', () => {
	const batchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'story-density-'));
	const captions = {};
	for (let i = 1; i <= 13; i += 1) captions[String(i).padStart(2, '0') + '-x'] = {};
	const rows = [
		{ date: '2026-12-16', time: '09:00', channel: 'instagram-story', slug: '01-x', asset: 'story/01-x.jpg' },
	];
	assert.equal(density.extraStoryRows(rows, { batchDir, captions }).length, 0);
});
