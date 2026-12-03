const test = require('node:test');
const assert = require('node:assert/strict');
const { selectPagesFiles } = require('../../scripts/build-pages');

test('the Pages artifact keeps a hub page the rebuild wrote but the pull request did not commit', () => {
	const tracked = ['index.html', 'qa-review-social-es.html', 'social/pick/ai-search.html', 'sitemap-social.xml'];
	const untracked = [
		'social/pick/ai-search-es.html',
		'assets/social/thumbs/ai-search-es.webp',
		'scripts/build-pages.js',
		'functions/index.js',
		'notes.md',
	];
	const files = selectPagesFiles(tracked, untracked);
	assert.ok(files.includes('social/pick/ai-search-es.html'));
	assert.ok(files.includes('assets/social/thumbs/ai-search-es.webp'));
	assert.equal(files.includes('scripts/build-pages.js'), false);
	assert.equal(files.includes('functions/index.js'), false);
	assert.equal(files.includes('notes.md'), false);
	assert.equal(files.filter((file) => file === 'qa-review-social-es.html').length, 1);
});

test('an untracked file outside the hub stays out even when it sits in a published directory', () => {
	const files = selectPagesFiles(
		['css/site-look.css'],
		['css/scratch.css', 'assets/social/edits.json', 'media/social-posts/x/captions.json']
	);
	assert.deepEqual(files, ['css/site-look.css']);
});

test('the living feature deck under presentation/ ships on Pages (#4117)', () => {
	const files = selectPagesFiles(
		['presentation/index.html', 'presentation/deck.css', 'presentation/faces/bulk.svg', 'scripts/feature-deck/changes.js'],
		[]
	);
	assert.ok(files.includes('presentation/index.html'));
	assert.ok(files.includes('presentation/deck.css'));
	assert.ok(files.includes('presentation/faces/bulk.svg'));
	assert.equal(files.includes('scripts/feature-deck/changes.js'), false);
});

test('carousel, loop, story, and document stay out of Pages; feed stays for the hub (#4639 / #4643)', () => {
	const files = selectPagesFiles(
		[
			'media/social-posts/auto-2026-11-19/feed/01-a.jpg',
			'media/social-posts/auto-2026-11-19/story/01-a.jpg',
			'media/social-posts/auto-2026-11-19/document/01-a.pdf',
			'media/social-posts/auto-2026-11-19/carousel/01-a-01.jpg',
			'media/social-posts/auto-2026-11-19/loop/01-a.mp4',
			'media/calendar.csv',
		],
		[]
	);
	assert.ok(files.includes('media/social-posts/auto-2026-11-19/feed/01-a.jpg'));
	assert.ok(files.includes('media/calendar.csv'));
	assert.equal(files.includes('media/social-posts/auto-2026-11-19/document/01-a.pdf'), false);
	assert.equal(files.includes('media/social-posts/auto-2026-11-19/story/01-a.jpg'), false);
	assert.equal(files.includes('media/social-posts/auto-2026-11-19/carousel/01-a-01.jpg'), false);
	assert.equal(files.includes('media/social-posts/auto-2026-11-19/loop/01-a.mp4'), false);
});
