const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const variants = require('../../scripts/tips-studio/review-variants');

const posts = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'].map((id) => ({
	id,
	fetchedAt: '2026-12-19T12:00:00Z',
}));

test('a review title keeps the score line and rotates the gap frame', () => {
	const titles = posts.map((post) => variants.gapTitle(post, 'button names'));
	assert.ok(titles.every((title) => /^\*(The gap|First fix|What slipped|Start here|The miss): button names\.\*$/.test(title)));
	assert.ok(new Set(titles).size >= 3, titles.join(' | '));
	assert.equal(variants.gapTitle(posts[0], 'button names'), variants.gapTitle(posts[0], 'button names'));
	const later = ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'].map((day) =>
		variants.gapTitle({ id: 'same', fetchedAt: day }, 'button names')
	);
	assert.ok(new Set(later).size >= 2, later.join(' | '));
});

test('card looks stay on the palette and vary across a batch', () => {
	const looks = posts.map((post) => variants.lookOf(post));
	assert.ok(looks.every((look) => variants.LOOKS.includes(look)));
	assert.ok(new Set(looks).size >= 2, looks.join(','));
});

test('clip covers and carousel slides change layout, not only the tint', () => {
	const layouts = posts.map((post) => variants.layoutOf(post));
	assert.ok(layouts.every((layout) => variants.LAYOUTS.includes(layout)));
	assert.ok(new Set(layouts).size >= 4, layouts.join(','));
	const slides = [1, 2, 3, 4].map((n) => variants.layoutOf({ id: 'u-same', fetchedAt: '2026-12-19', counter: n + ' / 4' }));
	assert.equal(new Set(slides).size, 4, slides.join(','));
});

test('a TikTok caption keeps the action, the review link, and the tags in a rotating order', () => {
	const own = 'Review your own site: https://carlosandmunoz.com/qa-review.html';
	const tags = '#QA #QAlab';
	const captions = posts.map((post) => variants.tiktokCaption(post, 'example.com: 40.', 'Fix the title.', own, tags));
	for (const caption of captions) {
		assert.ok(caption.includes('Fix the title.'));
		assert.ok(caption.includes(own));
		assert.ok(caption.includes(tags));
		assert.ok(!/\s{2,}/.test(caption));
	}
	assert.ok(new Set(captions).size >= 2, captions.join(' | '));
});

test('a stored The gap title is reframed when the batch renders', () => {
	const fs = require('node:fs');
	const os = require('node:os');
	const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'batch-')), 'batch.json');
	fs.writeFileSync(
		file,
		JSON.stringify([
			{
				id: 'u-example-com',
				host: 'example.com',
				scope: 'Requested',
				title: ['example.com: {overall}.', '*The gap: button names.*'],
				body: 'Body.',
				action: 'Name the button.',
				tags: ['A11y'],
				fetchedAt: '2026-12-19T12:00:00Z',
				pages: 2,
				overall: 61,
				areas: { SEO: 70, GEO: 64, Analytics: 40, Security: 55, Accessibility: 48, Performance: 72 },
			},
		])
	);
	process.env.AUTO_BATCH = file;
	const runs = require('../../scripts/tips-studio/runs-auto.js');
	assert.match(runs.TIPS[0].title[1], /^\*(The gap|First fix|What slipped|Start here|The miss): button names\.\*$/);
	assert.equal(runs.plainTitle(runs.TIPS[0]).startsWith('example.com: 61.'), true);
});

test('new gap frames stay in the translation glossary', () => {
	const dir = path.join(__dirname, '../../scripts/tips-studio');
	const code =
		'import json; from translate import GLOSSARY; print(json.dumps({k: sorted(v) for k, v in GLOSSARY.items() if k.endswith(":")}))';
	const glossary = JSON.parse(execFileSync('python3', ['-c', code], { cwd: dir, encoding: 'utf8' }));
	for (const frame of variants.GAP_FRAMES) {
		const label = frame('x').replace(/^\*/, '').split(':')[0] + ':';
		assert.ok(glossary[label], label);
		assert.deepEqual(glossary[label], ['de', 'es', 'fr', 'it', 'pt']);
	}
});
