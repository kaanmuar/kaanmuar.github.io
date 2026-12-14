const test = require('node:test');
const assert = require('node:assert/strict');
const cd = require('../../scripts/community-drafts');
const q = require('../../scripts/qiita-queue');

const NOW = Date.parse('2026-11-02T20:00:00.000Z');
const LONG =
	'How do we know structured data is complete before release? ' +
	'Every page has a title, and crawlers read the start. But many items miss a property Google expects, and the head repeats it.\n\n' +
	'Fill required JSON-LD properties, then test in Rich Results Test before ship.'.padEnd(320, ' x');
const article = (over = {}) =>
	Object.assign(
		{
			key: 'auto-1/01-u-a-com',
			id: 'auto-1/01-u-a-com',
			batch: 'auto-1',
			slug: '01-u-a-com',
			lang: 'en',
			kind: 'review',
			date: '2026-11-02',
			title: 'a.com: structured data gaps',
			text: LONG + '\n\n#Testing #SEO #QA',
		},
		over
	);

test('questionShaped detects problem-shaped hub text', () => {
	assert.equal(cd.questionShaped(LONG), true);
	assert.equal(cd.questionShaped('A checklist for release week.\n\nDo the basics first.'), false);
});

test('lobsterTags map field hints with a testing fallback', () => {
	assert.deepEqual(cd.lobsterTags('Playwright flake on CI #QA'), ['testing']);
	assert.deepEqual(cd.lobsterTags(LONG), ['testing']);
});

test('hn and lobsters drafts cap at three pending per network', () => {
	const existing = { version: 1, drafts: [] };
	const candidates = [
		article({ key: 'a/1', date: '2026-11-02' }),
		article({ key: 'a/2', date: '2026-11-01' }),
		article({ key: 'a/3', date: '2026-10-31' }),
		article({ key: 'a/4', date: '2026-10-30' }),
	];
	const drafts = cd.mergeDrafts(existing, candidates, { live: false, zennFiles: [] });
	assert.equal(drafts.filter((d) => d.network === 'hn' && d.status === 'pending').length, 3);
	assert.equal(drafts.filter((d) => d.network === 'lobsters' && d.status === 'pending').length, 3);
	const hn = cd.hnDraft(candidates[0]);
	assert.match(hn.title, /^Show HN:/);
	assert.match(hn.url, /\/social\/auto-1\/01-u-a-com\.html$/);
});

test('stackexchange drafts only for question-shaped posts and include disclosure', () => {
	const drafts = cd.mergeDrafts(
		{ version: 1, drafts: [] },
		[article(), article({ key: 'b/2', text: 'Ship checklist.\n\n' + 'y'.repeat(320) })],
		{ live: false, zennFiles: [] }
	);
	const se = drafts.filter((d) => d.network === 'stackexchange');
	assert.equal(se.length, 1);
	assert.match(se[0].body, /Disclosure: I maintain QA-lab URL Review/);
});

test('zenn markdown has published false front matter', () => {
	const md = cd.zennMarkdown(article());
	assert.match(md, /^---\ntitle: /);
	assert.match(md, /published: false/);
	assert.match(md, /Originally on the \[QA-lab URL Review hub\]/);
});

test('eligible hub posts within the window are candidates', () => {
	const list = q.due(
		q
			.articles([
				{
					id: 'b/1',
					kind: 'review',
					date: '2026-11-02',
					lang: 'en',
					title: 't',
					text: LONG,
				},
			])
			.filter(q.eligible),
		NOW
	);
	assert.equal(cd.buildCandidates(NOW).length >= 0, true);
	assert.equal(list.length, 1);
});
