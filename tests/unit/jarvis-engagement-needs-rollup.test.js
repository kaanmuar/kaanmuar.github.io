'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { rollupNeeds } = require('../../functions/jarvis-engagement');

test('engagement needs rollup leaves short lists alone (#5275)', () => {
	const raw = [
		'Engagement: the scout has not run yet; it runs every 30 minutes once engagementScout is deployed.',
		'Bluesky: paste an app password.',
		"Telegram: paste the bot's token.",
	];
	assert.deepEqual(rollupNeeds(raw), raw);
});

test('engagement needs rollup groups reconnect, held, setup, telegram and pulse (#5275)', () => {
	const raw = [
		'Engagement: X is signed out. Next Mac run restores from the vault (#4523).',
		'Engagement: LinkedIn stayed signed out after restore (vault still has cookies). Prefer harvest (#4523).',
		'Engagement: Threads poster failed (token expired). Connect it again if the sign-in expired.',
		'Engagement: Instagram is held until 2026-12-15T20:00:00Z (HTTP 429). Wait out the hold (#4523).',
		'Engagement: TikTok is held until 2026-12-15T21:00:00Z (captcha). Wait out the hold (#4523).',
		'Bluesky: paste an app password.',
		'Mastodon: needs the account.',
		'YouTube: paste a refresh token.',
		'Telegram: connect the bot under Engagement > Accounts.',
		'Telegram: add a discussion group to @qalab_live.',
		'Pulse: replies are waiting approval.',
		'Pulse: DMs backlog is growing.',
		'Engagement: the last scout run was 90 minutes ago; check engagementScout in Systems.',
		"Engagement: X, LinkedIn and Threads wait for the Mac's browser agent; on the Mac run node scripts/engagement-browser/agent.js setup (#1991).",
	];
	const out = rollupNeeds(raw);
	assert.ok(out.some((n) => /3 networks need reconnect \(X, LinkedIn and Threads\)/.test(n)));
	assert.ok(out.some((n) => /2 networks held \(Instagram and TikTok\)/.test(n)));
	assert.ok(out.some((n) => /3 accounts need credentials or connect steps/.test(n)));
	assert.ok(out.some((n) => /^Telegram: 2 setup items —/.test(n)));
	assert.ok(out.some((n) => /^Pulse: 2 items —/.test(n)));
	assert.ok(out.some((n) => /last scout run was 90 minutes ago/.test(n)));
	assert.ok(out.some((n) => /wait for the Mac's browser agent/.test(n)));
	assert.ok(out.length < raw.length);
});
