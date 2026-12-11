#!/usr/bin/env node
/* #5047 YouTube ban ops monitor — poll the @TeamYouTube escalate thread + channel status,
   act immediately (issue comment, Telegram ping, Buffer follow-up) until restored / stopped.

     node scripts/youtube-ban-monitor.js [--dry-run] [--once]
   Env: BUFFER_API_KEY (auto-reply), GH_TOKEN + GH_REPO (issue comments), TELEGRAM_BOT_TOKEN +
   TELEGRAM_CHANNEL (urgent ping), YOUTUBE_KEY (channel list status), optional FX_STATUS_URL.

   State: assets/social/youtube-ban-monitor.json (committed by the workflow). Self-stops when
   status is restored or stopped. Not a Jarvis Learn SCOUTS id — ticket-scoped ops monitor. */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const STATE_PATH = path.join(ROOT, 'assets/social/youtube-ban-monitor.json');
const API = 'https://api.buffer.com';

const DEFAULTS = {
	ticket: 5047,
	rootStatusId: '2130801487387181349',
	rootStatusUrl: 'https://x.com/qalaburlreview/status/2130801487387181349',
	handle: 'qalaburlreview',
	channelId: 'UCf-yFKiAHooXPsRsCXFKBjg',
	channelUrl: 'https://www.youtube.com/channel/UCf-yFKiAHooXPsRsCXFKBjg',
	teamHandle: 'TeamYouTube',
	baselineReplies: 1, // our own tweet-2 reply
};

const FOLLOW_UP_FINAL =
	'Thank you for checking @TeamYouTube. Because automated spam classifiers often flag security/URL-auditing content alongside phishing, could this case be routed once to a policy specialist for a manual false-positive review of the videos and our first-party domain (carlosandmunoz.com)? If a specialist already confirmed the decision, I understand and will not follow up further.';

const FOLLOW_UP_FOLLOW =
	'@TeamYouTube Following now — happy to continue in DM with channel ID UCf-yFKiAHooXPsRsCXFKBjg, handle @qalaburlreview, and the false-positive context (educational software QA; links only to carlosandmunoz.com).';

const FOLLOW_UP_INFO =
	'@TeamYouTube Gladly. QA-lab URL Review is original educational Shorts on web QA (a11y, SEO, CSP/HSTS, broken links). Outbound links go only to our own reports on carlosandmunoz.com — never login pages, shorteners, or phishing. Bank/gov/edu domains appear only as public audit examples. Please escalate for a human review.';

function args() {
	const out = { dry: false, once: false };
	for (const a of process.argv.slice(2)) {
		if (a === '--dry-run') out.dry = true;
		else if (a === '--once') out.once = true;
	}
	return out;
}

function loadState() {
	try {
		return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
	} catch {
		return null;
	}
}

function saveState(state) {
	fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
	fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, '\t') + '\n');
}

function freshState() {
	return {
		version: 1,
		status: 'watching', // watching | restored | stopped
		ticket: DEFAULTS.ticket,
		rootStatusId: DEFAULTS.rootStatusId,
		rootStatusUrl: DEFAULTS.rootStatusUrl,
		handle: DEFAULTS.handle,
		channelId: DEFAULTS.channelId,
		teamHandle: DEFAULTS.teamHandle,
		lastReplyCount: DEFAULTS.baselineReplies,
		lastSeenAt: null,
		acted: {
			finalFollowUp: false,
			followInviteAck: false,
			infoReply: false,
			restoredNotice: false,
			staleNudge: false,
		},
		events: [],
		lastRun: null,
	};
}

async function fxTweet(statusId, fetchImpl = fetch) {
	const url = process.env.FX_STATUS_URL || 'https://api.fxtwitter.com/status/' + encodeURIComponent(statusId);
	const res = await fetchImpl(url, {
		headers: { Accept: 'application/json', 'User-Agent': 'qa-lab-youtube-ban-monitor/1' },
		signal: AbortSignal.timeout(20000),
	});
	if (!res.ok) throw new Error('fxtwitter ' + res.status);
	const json = await res.json();
	const tweet = json.tweet || json;
	return {
		id: String(tweet.id || statusId),
		replies: Number(tweet.replies || 0),
		likes: Number(tweet.likes || 0),
		text: String(tweet.text || tweet.raw_text || ''),
		url: String(tweet.url || DEFAULTS.rootStatusUrl),
	};
}

async function youtubeChannelAlive(channelId, fetchImpl = fetch) {
	const key = process.env.YOUTUBE_KEY || '';
	if (key) {
		const res = await fetchImpl(
			'https://www.googleapis.com/youtube/v3/channels?part=status,snippet&id=' +
				encodeURIComponent(channelId) +
				'&key=' +
				encodeURIComponent(key),
			{ signal: AbortSignal.timeout(20000) }
		);
		if (!res.ok) throw new Error('youtube api ' + res.status);
		const json = await res.json();
		const item = (json.items || [])[0];
		return {
			alive: Boolean(item),
			title: item && item.snippet && item.snippet.title,
			source: 'data-api',
		};
	}
	// Fallback: RSS 404 ≈ gone; 200 ≈ public again.
	const rss = await fetchImpl('https://www.youtube.com/feeds/videos.xml?channel_id=' + encodeURIComponent(channelId), {
		method: 'GET',
		redirect: 'follow',
		signal: AbortSignal.timeout(20000),
	});
	return { alive: rss.status === 200, title: null, source: 'rss', http: rss.status };
}

function classifyTeamText(text) {
	const t = String(text || '');
	if (!t.trim()) return 'unknown';
	if (/follow\s+(us|me)|send us a DM|direct message|DM us|por favor s[ií]guenos/i.test(t)) return 'follow_invite';
	if (/decision is final|no further review|will not be reviewed|appeal (was )?denied|already reviewed/i.test(t))
		return 'decision_final';
	if (/more (info|information|details)|can you (explain|clarify)|what (kind|type) of|channel (URL|ID)/i.test(t))
		return 'info_request';
	if (/restored|reinstated|back up|good news|mistake on our end/i.test(t)) return 'restored';
	if (/looking into|we('?ll| will)? (review|escalat)|escalat(e|ing)|taking a look/i.test(t)) return 'looking';
	return 'other';
}

/** Export for unit tests. */
function planActions(state, signals, now = Date.now()) {
	const actions = [];
	if (state.status === 'stopped' || state.status === 'restored') {
		return { actions, nextStatus: state.status };
	}

	if (signals.youtube && signals.youtube.alive) {
		actions.push({ type: 'restored', why: 'YouTube channel is public again (' + signals.youtube.source + ')' });
		return { actions, nextStatus: 'restored' };
	}

	const replies = signals.tweet ? signals.tweet.replies : state.lastReplyCount;
	if (Number.isFinite(replies) && replies > (state.lastReplyCount || 0)) {
		actions.push({
			type: 'new_replies',
			why: 'reply_count ' + state.lastReplyCount + ' → ' + replies,
			delta: replies - (state.lastReplyCount || 0),
			replies,
		});
		const kinds = (signals.teamTexts || []).map(classifyTeamText);
		if (kinds.includes('follow_invite') && !state.acted.followInviteAck) {
			actions.push({ type: 'buffer_follow_ack', text: FOLLOW_UP_FOLLOW });
		}
		if (kinds.includes('decision_final') && !state.acted.finalFollowUp) {
			actions.push({ type: 'buffer_final_followup', text: FOLLOW_UP_FINAL });
		}
		if (kinds.includes('info_request') && !state.acted.infoReply) {
			actions.push({ type: 'buffer_info_reply', text: FOLLOW_UP_INFO });
		}
		if (kinds.includes('restored')) {
			actions.push({ type: 'restored', why: 'TeamYouTube said restored' });
			return { actions, nextStatus: 'restored' };
		}
		if (!kinds.length || kinds.every((k) => k === 'unknown' || k === 'other' || k === 'looking')) {
			actions.push({ type: 'urgent_human', why: 'New reply activity; classify/DM may need Carlos' });
		}
	}

	const started = Date.parse(state.watchingSince || state.lastSeenAt || 0);
	const quietMs = now - (Number.isFinite(started) ? started : now);
	if (!state.acted.staleNudge && quietMs > 48 * 3600e3 && replies <= (state.lastReplyCount || 0)) {
		actions.push({ type: 'stale_nudge', why: 'No new @TeamYouTube activity for 48h' });
	}

	return { actions, nextStatus: 'watching' };
}

async function gql(query, variables, fetchImpl = fetch) {
	const res = await fetchImpl(API, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: 'Bearer ' + process.env.BUFFER_API_KEY,
		},
		body: JSON.stringify({ query, variables }),
		signal: AbortSignal.timeout(30000),
	});
	const json = await res.json().catch(() => ({}));
	if (!res.ok || json.errors) {
		throw new Error('Buffer ' + res.status + ': ' + JSON.stringify(json.errors || json).slice(0, 400));
	}
	return json.data;
}

async function twitterChannelId(fetchImpl = fetch) {
	const orgs = (await gql('query { account { organizations { id } } }', {}, fetchImpl)).account.organizations;
	for (const org of orgs) {
		const data = await gql(
			'query($o: OrganizationId!) { channels(input: { organizationId: $o }) { id name service isQueuePaused } }',
			{ o: org.id },
			fetchImpl
		);
		const hit =
			data.channels.find((c) => c.service === 'twitter' && /qalaburlreview/i.test(c.name || '')) ||
			data.channels.find((c) => c.service === 'twitter' && !c.isQueuePaused);
		if (hit) return hit.id;
	}
	throw new Error('no twitter Buffer channel');
}

async function bufferShareNow(text, fetchImpl = fetch) {
	const channelId = await twitterChannelId(fetchImpl);
	const input = {
		channelId,
		schedulingType: 'automatic',
		mode: 'shareNow',
		text,
		assets: [],
	};
	const r = (
		await gql(
			'mutation($input: CreatePostInput!) { createPost(input: $input) { ... on PostActionSuccess { post { id status externalLink text } } ... on MutationError { message } } }',
			{ input },
			fetchImpl
		)
	).createPost;
	if (!r.post) throw new Error(r.message || 'Buffer createPost failed');
	return r.post;
}

async function ghComment(ticket, body, { dry, fetchImpl = fetch } = {}) {
	const repo = process.env.GH_REPO || 'kaanmuar/kaanmuar.github.io';
	const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
	if (!token) {
		console.log('skip gh comment: no GH_TOKEN');
		return null;
	}
	if (dry) {
		console.log('dry gh comment #' + ticket + ':', body.slice(0, 160));
		return { dry: true };
	}
	const res = await fetchImpl('https://api.github.com/repos/' + repo + '/issues/' + ticket + '/comments', {
		method: 'POST',
		headers: {
			Accept: 'application/vnd.github+json',
			Authorization: 'Bearer ' + token,
			'User-Agent': 'qa-lab-youtube-ban-monitor',
		},
		body: JSON.stringify({ body }),
		signal: AbortSignal.timeout(30000),
	});
	if (!res.ok) throw new Error('gh comment ' + res.status + ' ' + (await res.text()).slice(0, 200));
	return res.json();
}

async function telegramPing(text, { dry, fetchImpl = fetch } = {}) {
	const token = process.env.TELEGRAM_BOT_TOKEN;
	const chat = process.env.TELEGRAM_CHANNEL;
	if (!token || !chat) {
		console.log('skip telegram: missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHANNEL');
		return null;
	}
	if (dry) {
		console.log('dry telegram:', text.slice(0, 160));
		return { dry: true };
	}
	const res = await fetchImpl('https://api.telegram.org/bot' + token + '/sendMessage', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ chat_id: chat, text: text.slice(0, 3500), disable_web_page_preview: true }),
		signal: AbortSignal.timeout(20000),
	});
	const json = await res.json().catch(() => ({}));
	if (!res.ok || json.ok === false)
		throw new Error('telegram ' + res.status + ' ' + JSON.stringify(json).slice(0, 200));
	return json;
}

/** Best-effort conversation scrape (Playwright). Returns [{handle,text,statusUrl}]. */
async function scrapeThread(url) {
	try {
		require('./playwright-sandbox');
		const { chromium } = require('playwright');
		const browser = await chromium.launch({
			headless: true,
			channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
		});
		try {
			const page = await browser.newPage();
			await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
			await page.waitForTimeout(5000);
			return await page.locator('article[data-testid="tweet"]').evaluateAll((arts) =>
				arts.map((a) => {
					const user = a.querySelector('[data-testid="User-Name"]');
					const text = a.querySelector('[data-testid="tweetText"]');
					const link = a.querySelector('a[href*="/status/"]');
					const hrefs = user ? [...user.querySelectorAll('a')].map((x) => x.getAttribute('href') || '') : [];
					const handle = (hrefs.find((h) => /^\/[^/]+$/.test(h)) || '').replace(/^\//, '');
					return {
						handle,
						text: (text && text.innerText) || '',
						statusUrl: link ? String(link.href).split('?')[0] : '',
					};
				})
			);
		} finally {
			await browser.close();
		}
	} catch (error) {
		console.log('scrape skip:', String(error.message || error).slice(0, 200));
		return [];
	}
}

async function run(opts = {}) {
	const dry = !!opts.dry;
	const fetchImpl = opts.fetchImpl || fetch;
	let state = loadState() || freshState();
	if (!state.watchingSince) state.watchingSince = new Date().toISOString();
	if (state.status === 'stopped') {
		console.log(JSON.stringify({ ok: true, skipped: true, status: state.status }));
		return { state, skipped: true };
	}

	const signals = { tweet: null, youtube: null, teamTexts: [], articles: [] };
	signals.tweet = await fxTweet(state.rootStatusId, fetchImpl);
	signals.youtube = await youtubeChannelAlive(state.channelId, fetchImpl);

	if (signals.tweet.replies > (state.lastReplyCount || 0)) {
		signals.articles = await scrapeThread(state.rootStatusUrl);
		signals.teamTexts = signals.articles
			.filter((a) => String(a.handle || '').toLowerCase() === String(state.teamHandle || 'teamyoutube').toLowerCase())
			.map((a) => a.text);
	}

	const planned = planActions(state, signals);
	const results = [];

	for (const action of planned.actions) {
		if (action.type === 'new_replies' || action.type === 'urgent_human' || action.type === 'stale_nudge') {
			const body = [
				'## YouTube ban monitor',
				'',
				'**Signal:** ' + action.why,
				'**Thread:** ' + state.rootStatusUrl,
				'**Reply count:** ' + (signals.tweet && signals.tweet.replies),
				'**Channel alive:** ' + Boolean(signals.youtube && signals.youtube.alive),
				signals.teamTexts.length ? '**TeamYouTube texts:**\n' + signals.teamTexts.map((t) => '> ' + t).join('\n') : '',
				action.type === 'urgent_human'
					? '\nIf they asked to Follow → Follow `@TeamYouTube` from `@qalaburlreview` and paste DM from `tmp/youtube-ban-appeal/READY-TO-POST.md` §B.'
					: '',
			]
				.filter(Boolean)
				.join('\n');
			results.push({ action: action.type, gh: await ghComment(state.ticket, body, { dry, fetchImpl }) });
			results.push({
				action: action.type + ':tg',
				tg: await telegramPing('YouTube ban monitor: ' + action.why + '\n' + state.rootStatusUrl, { dry, fetchImpl }),
			});
			if (action.type === 'stale_nudge') state.acted.staleNudge = true;
		}
		if (
			action.type === 'buffer_follow_ack' ||
			action.type === 'buffer_final_followup' ||
			action.type === 'buffer_info_reply'
		) {
			if (!process.env.BUFFER_API_KEY) {
				results.push({ action: action.type, error: 'no BUFFER_API_KEY' });
			} else if (dry) {
				console.log('dry buffer', action.type, action.text.slice(0, 100));
				results.push({ action: action.type, dry: true });
			} else {
				const post = await bufferShareNow(action.text, fetchImpl);
				results.push({ action: action.type, post });
			}
			if (action.type === 'buffer_follow_ack') state.acted.followInviteAck = true;
			if (action.type === 'buffer_final_followup') state.acted.finalFollowUp = true;
			if (action.type === 'buffer_info_reply') state.acted.infoReply = true;
		}
		if (action.type === 'restored') {
			const body =
				'## YouTube ban monitor — channel looks restored\n\n' +
				action.why +
				'\n\n' +
				state.channelUrl +
				'\n\nStopping the monitor.';
			results.push({ action: 'restored', gh: await ghComment(state.ticket, body, { dry, fetchImpl }) });
			results.push({
				action: 'restored:tg',
				tg: await telegramPing('YouTube ban monitor: channel restored. ' + state.channelUrl, { dry, fetchImpl }),
			});
			state.acted.restoredNotice = true;
		}
	}

	if (signals.tweet && Number.isFinite(signals.tweet.replies)) state.lastReplyCount = signals.tweet.replies;
	state.status = planned.nextStatus;
	state.lastSeenAt = new Date().toISOString();
	state.lastRun = {
		at: state.lastSeenAt,
		tweet: signals.tweet,
		youtube: signals.youtube,
		actions: planned.actions.map((a) => a.type),
		results: results.map((r) => ({ action: r.action, ok: !r.error, error: r.error || undefined })),
	};
	state.events = (state.events || [])
		.concat(
			planned.actions.map((a) => ({
				at: state.lastSeenAt,
				type: a.type,
				why: a.why || '',
			}))
		)
		.slice(-40);

	if (!dry) saveState(state);
	const out = {
		ok: true,
		dry,
		status: state.status,
		actions: planned.actions,
		results,
		tweet: signals.tweet,
		youtube: signals.youtube,
	};
	console.log(JSON.stringify(out, null, 2));
	return { state, ...out };
}

if (require.main === module) {
	run(args()).catch((err) => {
		console.error(err.message || err);
		process.exit(1);
	});
}

module.exports = {
	DEFAULTS,
	STATE_PATH,
	classifyTeamText,
	planActions,
	freshState,
	loadState,
	saveState,
	run,
	FOLLOW_UP_FINAL,
	FOLLOW_UP_FOLLOW,
	FOLLOW_UP_INFO,
};
