const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { inputsFor, withLiveAssets } = require('../../scripts/buffer-queue');

test('LinkedIn document URLs prefer the batch Release, never Pages (#4679)', () => {
	const root = path.resolve(__dirname, '../..');
	const batch = 'buf-live-doc';
	const slug = '01-a';
	const dir = path.join(root, 'media/social-posts', batch, 'document');
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, slug + '.pdf'), '%PDF');
	try {
		const [{ input }] = inputsFor(
			{ id: 'c', service: 'linkedin', face: 'en' },
			slug,
			{ title: 'T', linkedin: 'Body', documentTitle: 'Doc title', alt: 'Alt' },
			'https://site/media/social-posts/' + batch,
			'',
			{},
			batch
		);
		assert.equal(
			input.assets[0].document.url,
			'https://github.com/kaanmuar/kaanmuar.github.io/releases/download/' + batch + '/' + slug + '.pdf'
		);
		assert.equal(
			input.assets[0].document.thumbnailUrl,
			'https://site/media/social-posts/' + batch + '/feed/' + slug + '.jpg'
		);
	} finally {
		fs.rmSync(path.join(root, 'media/social-posts', batch), { recursive: true, force: true });
	}
});

test('withLiveAssets falls back to the feed JPG when the document PDF 404s (#4679)', async () => {
	const input = {
		channelId: 'c',
		text: 't',
		assets: [
			{
				document: {
					url: 'https://github.com/o/r/releases/download/b/01-a.pdf',
					thumbnailUrl: 'https://site/media/social-posts/b/feed/01-a.jpg',
					title: 'Doc',
				},
			},
		],
	};
	const logs = [];
	const out = await withLiveAssets(input, {
		fetchImpl: async () => ({ ok: false }),
		log: (m) => logs.push(m),
	});
	assert.deepEqual(out.assets, [
		{ image: { url: 'https://site/media/social-posts/b/feed/01-a.jpg', metadata: { altText: 'Doc' } } },
	]);
	assert.match(logs[0], /document unreachable/);
	const kept = await withLiveAssets(input, { fetchImpl: async () => ({ ok: true }) });
	assert.equal(kept, input);
});
