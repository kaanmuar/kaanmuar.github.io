const test = require('node:test');
const assert = require('node:assert/strict');
const Th = require('../../functions/engagement-threads.js');

test('credFrom needs a token and prefers private over env', () => {
	assert.equal(Th.credFrom({}, {}), null);
	assert.equal(Th.credFrom({ token: 'threads-token-aaaaaaaa' }, {}).token, 'threads-token-aaaaaaaa');
	assert.equal(Th.credFrom({}, { THREADS_TOKEN: 'env-token-bbbbbbbb' }).token, 'env-token-bbbbbbbb');
	assert.equal(Th.credFrom({ token: 'priv' }, { THREADS_TOKEN: 'env' }).token, 'priv');
});

test('repliesInbox maps Graph replies into engagement posts', () => {
	const posts = Th.repliesInbox('qaurlreview', [
		{
			id: 'r1',
			text: 'Nice tip',
			username: 'ana',
			timestamp: '2026-12-10T12:00:00+0000',
			permalink: 'https://www.threads.com/@ana/post/r1',
		},
	]);
	assert.equal(posts.length, 1);
	assert.equal(posts[0].network, 'threads');
	assert.equal(posts[0].via, 'api');
	assert.equal(posts[0].author.handle, 'ana');
	assert.match(posts[0].text, /Nice/);
});

test('threadsClient inbox with mocked fetch', async () => {
	const fetchImpl = async (url, opts) => {
		const u = String(url);
		if (u.includes('/me?') || /\/me$/.test(u.split('?')[0])) {
			return { ok: true, json: async () => ({ id: '99', username: 'qaurlreview', name: 'QA' }) };
		}
		if (u.includes('/me/replies')) {
			return {
				ok: true,
				json: async () => ({
					data: [
						{
							id: 'r1',
							text: 'Hi',
							username: 'bob',
							timestamp: '2026-12-10T13:00:00+0000',
							permalink: 'https://www.threads.com/@bob/post/r1',
						},
					],
				}),
			};
		}
		if (u.includes('/r1/replies')) return { ok: true, json: async () => ({ data: [] }) };
		return { ok: true, json: async () => ({}) };
	};
	const client = await Th.threadsClient({ token: 'threads-token-aaaaaaaa' }, fetchImpl);
	assert.equal(client.account, '@qaurlreview');
	const inbox = await client.inbox();
	assert.equal(inbox.length, 1);
	assert.equal(inbox[0].id, 'r1');
	const under = await client.under({ id: 'r1' });
	assert.ok(Array.isArray(under));
});
