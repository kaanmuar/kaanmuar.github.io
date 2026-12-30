'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../../functions/auto-send');
const E = require('../../functions/engagement');

const NOW = Date.parse('2026-12-30T01:30:00Z');
const at = (h) => new Date(NOW + h * 3600000).toISOString();
const get = (o, path) => path.split('.').reduce((v, k) => (v == null ? undefined : v[k]), o);

function fakeDb(cols) {
	const col = (name) => (cols[name] = cols[name] || {});
	const ref = (name, id) => ({
		get: async () => ({ exists: !!col(name)[id], id, data: () => col(name)[id] }),
		set: async (row) => void (col(name)[id] = row),
	});
	return {
		cols,
		collection: (name) => ({
			doc: (id) => ref(name, id),
			where: (field, op, value) => ({
				limit: () => ({
					get: async () => ({
						docs: Object.entries(col(name))
							.filter(([, d]) => {
								const v = get(d, field);
								return op === '==' ? v === value : v !== undefined && v >= value;
							})
							.map(([id, d]) => ({ id, data: () => d })),
					}),
				}),
			}),
		}),
		runTransaction: async (fn) => fn({ get: (r) => r.get(), set: (r, row) => r.set(row) }),
	};
}

const LIVE = { live: true, paused: false, autoReplies: true };
const AUTO = { launchAt: '2026-11-10T00:00:00Z', caps: { telegram: 2, bluesky: 1 } };
const post = (network, score, extra) =>
	Object.assign({ network, score, actions: { reply: { status: 'waiting', draft: 'Hi', expiresAt: at(5) } } }, extra);
const db = (posts, send) => fakeDb({ engagement_posts: posts, jarvis_settings: { outreach_send: send || AUTO } });

async function run(posts, conf, send) {
	const tapped = [];
	const out = await A.release({ db: db(posts, send), now: NOW }, conf || LIVE, async (deps, body, by) => {
		tapped.push(body.key + (body.what ? ':' + body.what : '') + ' ' + by);
	});
	return { out, tapped };
}

test('invites, replies and DMs that never carried trendSafe go out without a tap (#5470)', async () => {
	const { out, tapped } = await run({
		inv: post('telegram', 5, { campaign: 'telegram-group-invite' }),
		rep: post('bluesky', 9),
		dm: { network: 'x', score: 1, actions: { dm: { status: 'waiting', draft: 'Hi', expiresAt: at(5) } } },
	});
	assert.deepEqual(tapped, ['rep auto', 'inv auto', 'dm:dm auto']);
	assert.equal(out.released, 3);
});

test('the daily cap holds: the best scores go, the rest stay waiting; invites do not use up replies', async () => {
	const { out, tapped } = await run({
		a: post('bluesky', 1),
		b: post('bluesky', 8),
		c: post('bluesky', 3, { campaign: 'report-reply' }),
	});
	assert.deepEqual(tapped, ['b auto', 'c auto']);
	assert.equal(out.capped, 1);
});

test('pause, a dry run and alwaysApprove each stop it; scout drafts and expired ones never go', async () => {
	const one = { a: post('bluesky', 1) };
	assert.equal((await run(one, Object.assign({}, LIVE, { paused: true }))).tapped.length, 0);
	assert.equal((await run(one, Object.assign({}, LIVE, { live: false }))).tapped.length, 0);
	assert.equal((await run(one, LIVE, Object.assign({ alwaysApprove: true }, AUTO))).tapped.length, 0);
	const old = post('bluesky', 1);
	old.actions.reply.expiresAt = at(-1);
	const kept = { s: post('bluesky', 9, { campaign: 'scout-trend' }), n: post('bluesky', 9, { noPost: true }), old };
	assert.equal((await run(kept)).tapped.length, 0);
});

test('one refused post does not stop the others', async () => {
	const got = await A.release(
		{ db: db({ a: post('telegram', 9), b: post('telegram', 1) }), now: NOW },
		LIVE,
		async (deps, body) => {
			if (body.key === 'a') throw new Error('gone');
		}
	);
	assert.equal(got.released, 1);
	assert.deepEqual(got.errors, ['telegram: gone']);
});

test('the report says who, where, when, how and the result, and names a source it could not read', async () => {
	const sent = post('bluesky', 1, {
		campaign: 'report-reply',
		url: 'https://bsky.app/p/1',
		author: { name: 'Ana', handle: 'ana.dev' },
	});
	Object.assign(sent.actions.reply, { status: 'posted', postedAt: at(-2), url: 'https://bsky.app/p/2', auto: true });
	const bad = post('x', 1, { url: 'https://x.com/p/3', author: { handle: 'bo' } });
	Object.assign(bad.actions.reply, { status: 'failed', decidedAt: at(-1), by: 'auto', error: 'HTTP 403' });
	const early = post('x', 1, {});
	Object.assign(early.actions.reply, { status: 'posted', postedAt: at(-30) });
	const store = fakeDb({
		engagement_posts: { sent, bad, early },
		url_review_owner_notice_log: {
			n: { sentAt: at(-3), email: 'hi@shop.co', host: 'shop.co', by: 'sendOwnerNotices' },
		},
	});
	const deps = { db: store, now: NOW, site: 'https://example.test/', fetch: async () => ({ ok: false, status: 503 }) };
	const got = await A.sends(deps, at(-24), at(0));
	assert.deepEqual(
		got.list.map((x) => x.what + ' ' + x.status),
		['Email to a site owner sent', 'Report invite sent', 'Reply failed']
	);
	const text = A.lines(got.list, got.errors).join('\n');
	for (const want of [
		'Who: Ana @ana.dev',
		'Where: https://bsky.app/p/1',
		'29 Dec, 18:30',
		'sent by Jarvis',
		'Said: Hi',
		'Result: sent, https://bsky.app/p/2',
		'Result: failed, HTTP 403',
		'Could not read own posts: buffer.json answered 503',
	])
		assert.ok(text.includes(want), want + '\n' + text);
});

test('posts on our own channels come from the Buffer ledger, and the mail and push carry the list', async () => {
	const book = {
		posts: { cap: [{ channel: 'linkedin', profile: 'qalab', at: at(-1), result: 'sent', url: 'https://l/1' }] },
	};
	const deps = {
		db: fakeDb({}),
		now: NOW,
		site: 'https://example.test',
		fetch: async () => ({ ok: true, json: async () => book }),
	};
	const r = E.report('daily', [], [], [], NOW);
	r.from = r.to = '2026-12-29';
	r.sends = await A.sends(deps, at(-24), at(0));
	assert.equal(r.sends.list.length, 1);
	assert.ok(E.reportMail(r).body.startsWith('WHAT WENT OUT (Post on our channel 1)'));
	assert.equal(E.reportPush(r).title, 'Went out today: 1 sends');
	assert.equal(E.reportPush(r).quiet, false);
});
