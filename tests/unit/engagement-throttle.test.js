const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../../functions/engagement-throttle.js');
const E = require('../../functions/engagement.js');

const NOW = Date.parse('2026-12-10T20:00:00Z');

test('suspended hard-trips 24h; bare 403 soft-trips 2h', () => {
	const hard = T.onFailure({}, 'account suspended', NOW);
	assert.equal(hard.hard, true);
	assert.equal(T.blockReason(hard, NOW), 'throttled_hard');
	const soft = T.onFailure({}, 'HTTP 403 forbidden', NOW);
	assert.equal(soft.hard, false);
	assert.equal(T.blockReason(soft, NOW), 'throttled');
	const opened = T.maybeOpenProbe(soft, NOW + T.SOFT_COOLDOWN_MS + 1);
	assert.equal(T.blockReason(opened, NOW + T.SOFT_COOLDOWN_MS + 1), 'throttle_probe');
});

test('soft trip after 5/5 failures in the window', () => {
	let s = {};
	for (let i = 0; i < 5; i += 1) s = T.onFailure(s, 'timeout', NOW + i * 1000);
	assert.equal(T.blockReason(s, NOW + 5000), 'throttled');
	assert.equal(s.hard, false);
});

test('success clears soft window when ok catches fails', () => {
	let s = T.onFailure({}, 'timeout', NOW);
	s = T.onFailure(s, 'timeout', NOW + 1000);
	s = T.onSuccess(s, NOW + 2000);
	s = T.onSuccess(s, NOW + 3000);
	assert.equal(T.blockReason(s, NOW + 4000), '');
});

test('decide marks actions throttled when health is tripped', () => {
	const health = {
		mastodon: T.onFailure({}, '403 forbidden', NOW),
	};
	const conf = E.settings({ live: true, caps: { like: 95, repost: 24, follow: 24, reply: 19 } });
	const used = {};
	const post = {
		network: 'mastodon',
		id: '1',
		url: 'https://x.social/1',
		author: { handle: 'a@x.social' },
		text: 'playwright test automation seo',
		lang: 'en',
		createdAt: new Date(NOW - 3600000).toISOString(),
		isReply: false,
		metrics: { likes: 10, replies: 2, reposts: 1, views: 100 },
		score: 10,
	};
	const scored = Object.assign({}, post, E.score(post, NOW));
	const d = E.decide(scored, { worth: 0.9, reply: 'nice', lang: 'en' }, conf, used, NOW, new Set(), new Set(), null, health);
	assert.equal(d.actions.like.status, 'throttled');
	assert.ok(!d.actions.like || d.actions.like.status !== 'planned');
});

test('defaults lift global like/repost/follow and hold IG follow at 10', () => {
	const s = E.settings(null);
	assert.deepEqual(s.caps, { like: 95, repost: 24, follow: 24, reply: 19, join: 2 });
	assert.equal(s.perRun, 12);
	assert.equal(E.DISCOVERY_BUDGET, 12);
	assert.equal(E.NETWORKS.instagram.caps.follow, 10);
});
