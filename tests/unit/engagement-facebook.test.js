const test = require('node:test');
const assert = require('node:assert/strict');
const Fb = require('../../functions/engagement-facebook.js');
const N = require('../../scripts/engagement-browser/networks.js');

test('credFrom prefers private token over env and needs a token', () => {
	assert.equal(Fb.credFrom({}, {}), null);
	assert.equal(Fb.credFrom({ token: 'page-token-aaaaaaaa' }, {}).token, 'page-token-aaaaaaaa');
	assert.equal(Fb.credFrom({}, { FACEBOOK_PAGE_TOKEN: 'env-token-bbbbbbbb' }).token, 'env-token-bbbbbbbb');
	assert.equal(Fb.credFrom({ token: 'priv' }, { FACEBOOK_PAGE_TOKEN: 'env' }).token, 'priv');
});

test('commentsFromFeed maps Graph feed comments and skips the Page own comments', () => {
	const posts = Fb.commentsFromFeed(
		'qalaburlreview',
		{
			data: [
				{
					id: 'page_1',
					message: 'Our tip',
					comments: {
						data: [
							{
								id: 'c_1',
								message: 'Nice a11y tip',
								created_time: '2026-12-10T12:00:00+0000',
								from: { id: 'u1', name: 'Ana' },
								like_count: 2,
								user_likes: false,
							},
							{
								id: 'c_own',
								message: 'Thanks',
								created_time: '2026-12-10T12:01:00+0000',
								from: { id: '1384763784723160', name: 'QA-lab' },
								like_count: 0,
								user_likes: false,
							},
						],
					},
				},
			],
		},
		'1384763784723160'
	);
	assert.equal(posts.length, 1);
	assert.equal(posts[0].network, 'facebook');
	assert.equal(posts[0].via, 'api');
	assert.equal(posts[0].on, 'page_1');
	assert.equal(posts[0].author.name, 'Ana');
	assert.match(posts[0].text, /a11y/);
});

test('xSearchUrls tries Latest before Top and includes a clean query', () => {
	const urls = N.xSearchUrls('web accessibility');
	assert.equal(urls.length, 3);
	assert.match(urls[0], /f=live/);
	assert.ok(!urls[0].includes('filter'));
	assert.match(urls[1], /filter/);
	assert.match(urls[1], /f=live/);
	assert.match(urls[2], /f=top/);
});

test('xHomeFilter fail-closed, stopwords, multi-match, cap, and discovery flags', () => {
	assert.deepEqual(N.xHomeFilter([{ text: 'hello world' }], ''), []);
	assert.deepEqual(N.xHomeFilter([{ text: 'the and for' }], 'the and for'), []);
	const one = N.xHomeFilter(
		[
			{ text: 'Great accessibility tips today', id: '1' },
			{ text: 'unrelated cooking', id: '2' },
		],
		'accessibility'
	);
	assert.equal(one.length, 1);
	assert.equal(one[0].via, 'home-fallback');
	assert.equal(one[0].discoveryOnly, true);
	const listed = N.xHomeFilter([{ text: 'accessibility tip', id: '9' }], 'accessibility', 'list-fallback');
	assert.equal(listed[0].via, 'list-fallback');
	const multi = N.xHomeFilter(
		[
			{ text: 'core web vitals guide', id: 'a' },
			{ text: 'only vitals here', id: 'b' },
			{ text: 'core web vitals and lighthouse', id: 'c' },
		],
		'core web vitals'
	);
	// "web" kept; need 2 of {core,web,vitals}
	assert.ok(multi.every((p) => p.id !== 'b'));
	assert.ok(multi.length >= 1);
	const many = N.xHomeFilter(
		Array.from({ length: 30 }, (_, i) => ({ text: 'accessibility note ' + i, id: String(i) })),
		'accessibility'
	);
	assert.equal(many.length, 20);
});

test('facebookClient inbox/like/reply/under with mocked fetch; fatal oauth', async () => {
	const calls = [];
	const fetchImpl = async (url, opts) => {
		calls.push({ url: String(url), method: (opts && opts.method) || 'GET', body: opts && opts.body });
		const u = String(url);
		if (u.includes('/feed')) {
			return {
				ok: true,
				json: async () => ({
					data: [
						{
							id: 'page_1',
							message: 'Tip',
							created_time: '2026-12-10T12:00:00+0000',
							comments: {
								data: [
									{
										id: 'c_1',
										message: 'Hi',
										created_time: '2026-12-10T13:00:00+0000',
										from: { id: 'u1', name: 'Ana' },
										like_count: 0,
										user_likes: false,
									},
									{
										id: 'c_own',
										message: 'Thanks',
										created_time: '2026-12-10T13:01:00+0000',
										from: { id: '1384763784723160', name: 'QA' },
									},
								],
							},
						},
					],
				}),
			};
		}
		if (u.includes('/c_1/likes')) return { ok: true, json: async () => ({ success: true }) };
		if (u.includes('/c_1/comments') && (opts && opts.method) === 'POST')
			return { ok: true, json: async () => ({ id: 'r_1' }) };
		if (u.includes('/c_1/comments'))
			return { ok: true, json: async () => ({ data: [{ id: 'r_old', from: { id: '1384763784723160' } }] }) };
		if (u.includes('/page_1')) return { ok: true, json: async () => ({ id: 'page_1', message: 'Tip' }) };
		if (u.includes('oauth-fail')) {
			return { ok: false, status: 400, json: async () => ({ error: { message: 'OAuthException (#190) invalid' } }) };
		}
		if (u.includes('/1384763784723160'))
			return { ok: true, json: async () => ({ id: '1384763784723160', name: 'QA-lab', username: 'qalaburlreview' }) };
		return { ok: true, json: async () => ({}) };
	};
	const client = await Fb.facebookClient(
		{ token: 'page-token-aaaaaaaa', pageId: '1384763784723160', page: 'qalaburlreview' },
		fetchImpl
	);
	assert.match(client.account, /qalaburlreview/);
	const inbox = await client.inbox();
	assert.equal(inbox.length, 1);
	assert.equal(inbox[0].id, 'c_1');
	await client.like({ id: 'c_1' });
	assert.ok(calls.some((c) => c.method === 'POST' && c.url.includes('/likes')));
	const rep = await client.reply({ id: 'c_1' }, 'Thanks Ana');
	assert.equal(rep.id, 'r_1');
	const detail = await client.detail({ id: 'c_1', on: 'page_1' });
	assert.equal(detail.answered, true);
	const under = await client.under({ id: 'c_1' });
	assert.ok(Array.isArray(under));

	await assert.rejects(
		() => Fb.graph(fetchImpl, 'tok', '/oauth-fail', null, 'GET'),
		(err) => err.fatal === true
	);
});
