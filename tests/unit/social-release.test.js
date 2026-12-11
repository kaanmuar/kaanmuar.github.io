const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const release = require('../../scripts/social-release');

test('release asset names are flat so gh release create can attach them (#4643)', () => {
	assert.equal(release.assetName.clip('01-a'), '01-a.mp4');
	assert.equal(release.assetName.document('01-a'), '01-a.pdf');
	assert.equal(release.assetName.story('01-a'), 'story-01-a.jpg');
	assert.equal(release.assetName.loop('01-a'), 'loop-01-a.mp4');
	assert.equal(release.assetName.carousel('01-a', 3), 'carousel-01-a-03.jpg');
});

test('release URLs prefer CLIP_BASE and otherwise the batch download URL', () => {
	const prev = process.env.CLIP_BASE;
	delete process.env.CLIP_BASE;
	assert.equal(
		release.url('auto-2026-12-03', 'document', '01-a'),
		'https://github.com/kaanmuar/kaanmuar.github.io/releases/download/auto-2026-12-03/01-a.pdf'
	);
	process.env.CLIP_BASE = 'https://github.com/o/r/releases/download/b';
	assert.equal(release.url('b', 'loop', '01-a'), 'https://github.com/o/r/releases/download/b/loop-01-a.mp4');
	if (prev === undefined) delete process.env.CLIP_BASE;
	else process.env.CLIP_BASE = prev;
});

test('releaseFiles lists local clip and document paths with flat names', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'social-release-'));
	const batch = 'b1';
	const dir = path.join(root, 'media/social-posts', batch);
	fs.mkdirSync(path.join(dir, 'clip'), { recursive: true });
	fs.mkdirSync(path.join(dir, 'document'), { recursive: true });
	fs.writeFileSync(path.join(dir, 'clip', '01-a.mp4'), 'x');
	fs.writeFileSync(path.join(dir, 'document', '01-a.pdf'), 'y');
	try {
		const rows = release.releaseFiles(batch, root);
		assert.deepEqual(rows.map((r) => r.name).sort(), ['01-a.mp4', '01-a.pdf']);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('stageReleaseFiles copies under flat basenames so clip and loop do not collide (#4728)', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'social-release-'));
	const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'social-stage-'));
	const batch = 'b1';
	const dir = path.join(root, 'media/social-posts', batch);
	fs.mkdirSync(path.join(dir, 'clip'), { recursive: true });
	fs.mkdirSync(path.join(dir, 'loop'), { recursive: true });
	fs.writeFileSync(path.join(dir, 'clip', '01-a.mp4'), 'clip');
	fs.writeFileSync(path.join(dir, 'loop', '01-a.mp4'), 'loop');
	try {
		const staged = release.stageReleaseFiles(batch, stage, root);
		assert.deepEqual(staged.map((f) => path.basename(f)).sort(), ['01-a.mp4', 'loop-01-a.mp4']);
		assert.equal(fs.readFileSync(path.join(stage, '01-a.mp4'), 'utf8'), 'clip');
		assert.equal(fs.readFileSync(path.join(stage, 'loop-01-a.mp4'), 'utf8'), 'loop');
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
		fs.rmSync(stage, { recursive: true, force: true });
	}
});
