const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ledger = require('../../scripts/social-ledger');
const route = require('../../scripts/face-route');
const q = require('../../scripts/qiita-queue');

const NOW = Date.parse('2026-11-02T20:00:00.000Z');
const TEXT =
	'Every page has a title, and AI answer and search crawlers may read the start page. But 162 structured data items miss a property Google expects, and the <head> of each page repeats it.\n\n' +
	'The lesson for every team: Fill the required properties of each JSON-LD type, then test it in the Rich Results Test before the next release goes out.\n' +
	'The full report: https://carlosandmunoz.com/qa-review.html?live=u-a-com&utm_source=linkedin&utm_medium=social\n\n#StructuredData #SEO #GEO #QA #QAlab';
const feedPost = (id, over = {}) =>
	Object.assign(
		{
			id,
			kind: 'review',
			date: '2026-11-02',
			lang: 'en',
			clipLang: null,
			title: 'a.com: 68.',
			text: TEXT,
			image: 'media/social-posts/auto-1/feed/01-u-a-com.jpg',
			alt: 'Card [score] 68',
		},
		over
	);
const article = (over = {}) => Object.assign(q.articles([feedPost('auto-1/01-u-a-com')])[0], over);

test('qiitaLang limits EN face to English and ES face to es/pt', () => {
	assert.equal(q.qiitaLang('en', 'en'), true);
	assert.equal(q.qiitaLang('en', 'de'), false);
	assert.equal(q.qiitaLang('es', 'es'), true);
	assert.equal(q.qiitaLang('es', 'pt'), true);
	assert.equal(q.qiitaLang('es', 'en'), false);
});

test('tags are freeform topic hashtags, up to five, else QA and Web', () => {
	assert.deepEqual(q.tags(TEXT), ['StructuredData', 'SEO', 'GEO', 'QA', 'Web']);
	assert.deepEqual(q.tags('#QAlab #A11y'), ['A11y', 'QA', 'Web']);
});

test('payload is a private Qiita item with tag objects', () => {
	const body = q.payload(article());
	assert.equal(body.private, true);
	assert.equal(body.coediting, false);
	assert.match(body.body, /First published on the \[QA-lab URL Review social hub\]/);
	assert.deepEqual(
		body.tags.map((t) => t.name),
		['StructuredData', 'SEO', 'GEO', 'QA', 'Web']
	);
});

test("each face's token comes from its own secret", () => {
	const env = { QIITA_TOKEN: 'en-tok', QIITA_TOKEN_ES: 'es-tok' };
	assert.equal(route.faceEnv('en', env).QIITA_TOKEN, 'en-tok');
	assert.equal(route.faceEnv('es', env).QIITA_TOKEN, 'es-tok');
	assert.equal(route.faceEnv('en', env).QIITA_TOKEN_ES, undefined);
});

test('the client uses Bearer auth and posts Qiita item JSON', async () => {
	const calls = [];
	const fetchImpl = async (url, init) => {
		calls.push({ url, init });
		const json = url.endsWith('/authenticated_user')
			? { id: 'qalaburlreview' }
			: { id: 'item-7', url: 'https://qiita.com/qalaburlreview/items/7' };
		return { ok: true, status: 200, json: async () => json };
	};
	const client = q.qiita({ QIITA_TOKEN: 'k' }, fetchImpl);
	assert.equal(client.ready, true);
	assert.equal(q.qiita({}).ready, false);
	assert.equal(await client.login(), 'qiita.com/qalaburlreview');
	assert.deepEqual(await client.post({ title: 't' }), {
		id: 'item-7',
		url: 'https://qiita.com/qalaburlreview/items/7',
	});
	assert.match(calls[0].init.headers.Authorization, /^Bearer k$/);
	assert.deepEqual(JSON.parse(calls[1].init.body), { title: 't' });
});

function fakeClient(recent = []) {
	const posted = [];
	return {
		posted,
		profile: 'qiita.com/qalaburlreview',
		recent: async () => recent,
		post: async (body) => {
			posted.push(body);
			return { id: posted.length, url: 'https://qiita.com/x/' + posted.length };
		},
	};
}
const gate = async () => ({ why: null });

test('a run posts one draft a day per face, newest first, and records it', async () => {
	const book = ledger.empty();
	const client = fakeClient();
	const list = [
		article({ key: 'b/01', id: 'b/01', slug: '01', date: '2026-11-01' }),
		article({ key: 'b/02', id: 'b/02', slug: '02', date: '2026-11-02' }),
	];
	const c = await q.run('en', client, list, book, { live: true, now: NOW, gate });
	assert.deepEqual([c.posted, c.waiting], [1, 1]);
	assert.equal(client.posted[0].private, true);
	assert.equal(book.posts['b/02'][0].result, 'sent');
});

test('hub feeds are read once per post id across languages', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qiita-'));
	fs.mkdirSync(path.join(root, 'assets/social'), { recursive: true });
	fs.writeFileSync(
		path.join(root, 'assets/social/feed.json'),
		JSON.stringify({ posts: [feedPost('b/01'), feedPost('evergreen/es/01', { lang: 'es' })] })
	);
	fs.writeFileSync(
		path.join(root, 'assets/social/feed-es.json'),
		JSON.stringify({ posts: [feedPost('b/01-es', { lang: 'es' }), feedPost('evergreen/es/01', { lang: 'es' })] })
	);
	assert.deepEqual(
		q.feedPosts(root).map((p) => p.id),
		['b/01', 'evergreen/es/01', 'b/01-es']
	);
});
