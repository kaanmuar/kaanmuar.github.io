'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const tg = require('../../scripts/engagement-browser/telegram-stories');

function tmp() {
	return fs.mkdtempSync(path.join(os.tmpdir(), 'tg-stories-'));
}

test('pickStoryReleases keeps auto/problem-seeds/blow-push tags that have story assets', () => {
	const picked = tg.pickStoryReleases([
		{ tag: 'jarvis-android-v1', assets: [{ name: 'app.apk' }] },
		{ tag: 'auto-2026-12-17', assets: [{ name: '01.mp4' }, { name: 'story-01-u-x.jpg' }] },
		{ tag: 'problem-seeds-2026-12b', assets: [{ name: '01.mp4' }] },
		{ tag: 'blow-push-free-first-2026-12', assets: [{ name: 'story-01-free.jpg' }] },
	]);
	assert.deepEqual(
		picked.map((p) => p.tag),
		['auto-2026-12-17', 'blow-push-free-first-2026-12']
	);
	assert.equal(picked[0].assets.length, 1);
});

test('listLocalStoryJpgs walks newest batches and skips posted names', () => {
	const root = tmp();
	const a = path.join(root, 'media/social-posts/auto-2026-12-16/story');
	const b = path.join(root, 'media/social-posts/auto-2026-12-17/story');
	fs.mkdirSync(a, { recursive: true });
	fs.mkdirSync(b, { recursive: true });
	fs.writeFileSync(path.join(a, '01-old.jpg'), 'a');
	fs.writeFileSync(path.join(b, '01-new.jpg'), 'b');
	fs.writeFileSync(path.join(b, '02-new.jpg'), 'c');
	const all = tg.listLocalStoryJpgs([root], { limit: 10 });
	assert.equal(all.length, 3);
	assert.ok(all[0].includes('auto-2026-12-17'));
	const skipped = tg.listLocalStoryJpgs([root], { skip: new Set(['01-new.jpg']), limit: 10 });
	assert.equal(skipped.length, 2);
	assert.ok(!skipped.some((f) => f.endsWith('01-new.jpg')));
});

test('listCachedStoryJpgs reads story-*.jpg and skips posted', () => {
	const cache = tmp();
	fs.writeFileSync(path.join(cache, 'story-01-a.jpg'), 'a');
	fs.writeFileSync(path.join(cache, 'readme.txt'), 'no');
	fs.writeFileSync(path.join(cache, 'story-02-b.jpg'), 'b');
	assert.equal(tg.listCachedStoryJpgs(cache).length, 2);
	assert.equal(tg.listCachedStoryJpgs(cache, { skip: new Set(['01-a.jpg']) }).length, 1);
});

test('downloadReleaseStories copies wanted assets into the cache', () => {
	const cache = tmp();
	const batch = path.join(cache, 'auto-2026-12-17');
	fs.mkdirSync(batch, { recursive: true });
	fs.writeFileSync(path.join(batch, 'story-01-u-x.jpg'), 'img');
	fs.writeFileSync(path.join(batch, 'story-02-u-y.jpg'), 'img2');
	const got = tg.downloadReleaseStories(1, {
		cacheDir: cache,
		listReleases: () => [
			{
				tag: 'auto-2026-12-17',
				assets: [{ name: 'story-01-u-x.jpg' }, { name: 'story-02-u-y.jpg' }],
			},
		],
		download: () => {},
	});
	assert.equal(got.length, 1);
	assert.equal(path.basename(got[0]), 'story-01-u-x.jpg');
	assert.ok(fs.existsSync(path.join(cache, 'story-01-u-x.jpg')));
});

test('resolveStoryJpgs prefers local media then cache then releases', () => {
	const root = tmp();
	const cache = tmp();
	const postedFile = path.join(tmp(), 'posted.json');
	const storyDir = path.join(root, 'media/social-posts/auto-2026-12-17/story');
	fs.mkdirSync(storyDir, { recursive: true });
	fs.writeFileSync(path.join(storyDir, '01-local.jpg'), 'local');

	const local = tg.resolveStoryJpgs(1, {
		roots: [root],
		cacheDir: cache,
		postedFile,
		listReleases: () => {
			throw new Error('should not hit releases when local exists');
		},
	});
	assert.equal(local.length, 1);
	assert.ok(local[0].endsWith('01-local.jpg'));

	fs.rmSync(storyDir, { recursive: true, force: true });
	fs.writeFileSync(path.join(cache, 'story-cached.jpg'), 'c');
	const cached = tg.resolveStoryJpgs(1, {
		roots: [root],
		cacheDir: cache,
		postedFile,
		listReleases: () => {
			throw new Error('should not hit releases when cache exists');
		},
	});
	assert.equal(path.basename(cached[0]), 'story-cached.jpg');

	fs.unlinkSync(path.join(cache, 'story-cached.jpg'));
	const batch = path.join(cache, 'auto-2026-12-16');
	fs.mkdirSync(batch, { recursive: true });
	fs.writeFileSync(path.join(batch, 'story-from-release.jpg'), 'r');
	const released = tg.resolveStoryJpgs(1, {
		roots: [root],
		cacheDir: cache,
		postedFile,
		listReleases: () => [{ tag: 'auto-2026-12-16', assets: [{ name: 'story-from-release.jpg' }] }],
		download: () => {},
	});
	assert.equal(path.basename(released[0]), 'story-from-release.jpg');
});

test('markPosted and readPosted round-trip', () => {
	const file = path.join(tmp(), 'posted.json');
	tg.markPosted('story-01.jpg', { targets: [{ key: 'channel' }] }, file);
	const all = tg.readPosted(file);
	assert.equal(all['story-01.jpg'].targets[0].key, 'channel');
	assert.ok(all['story-01.jpg'].at);
});
