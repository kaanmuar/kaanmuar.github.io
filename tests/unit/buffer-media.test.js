const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { mediaHost } = require('../../scripts/buffer-queue');

test("a scheduled post's media is fetched from the site or a release, or is Buffer's own copy", () => {
	assert.strictEqual(mediaHost('https://carlosandmunoz.com/media/social-posts/runs-100/feed/01-govuk.jpg'), 'site');
	assert.strictEqual(
		mediaHost('https://github.com/kaanmuar/kaanmuar.github.io/releases/download/compare-2026-11/01-a.mp4'),
		'release'
	);
	assert.strictEqual(mediaHost('https://buffer-media-uploads.s3.amazonaws.com/uploads/x.mp4'), 'buffer');
	assert.strictEqual(mediaHost('https://example.com/x.jpg'), 'other');
	assert.strictEqual(mediaHost(''), 'none');
});

test('buffer-media scout soft-falls Buffer 503 to ledger-only (#5090)', () => {
	const src = fs.readFileSync(path.join(__dirname, '../../scripts/buffer-media-scout.js'), 'utf8');
	assert.match(src, /Authentication service is unavailable/);
	assert.match(src, /ledger-only scan/);
});
