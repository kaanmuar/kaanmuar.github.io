'use strict';
/*
 * Jarvis social hub (#1420): the queue per channel from the Buffer, Facebook, open-social (Bluesky, Mastodon, Threads, Instagram),
 * Telegram and Reddit ledgers (each Live Reports batch, #2549, and the campaign posts, #2606), the field-sweep
 * proposals still waiting for a decision, approving or dismissing one in socialHub/live the way the hub
 * editor does, and starting the posting workflows now instead of at their nightly slot.
 */
const Admin = require('./social-hub-admin');

const WORKFLOWS = [
	{ file: 'buffer-batch.yml', name: 'Buffer', inputs: { mode: 'retry' } },
	// Remedia stranded LinkedIn documents after Pages-light (#4679 / #4681); batch list comes from buffer-media scout or a manual dispatch.
	{ file: 'buffer-media-scout.yml', name: 'Buffer media scout', inputs: { dry_run: false } },
	{ file: 'facebook-page.yml', name: 'Facebook Page' },
	{ file: 'open-social.yml', name: 'Bluesky, Mastodon, Threads, Instagram and Telegram' },
	// The Reddit app's upload after each batch (#2549); the app posts in r/QALabLiveReports on its own daily task, and
	// the campaign posts bundled with the upload on its 30-minute task (#2606). The same workflow's ledger job reads the
	// app's logs into assets/social/reddit.json (#2571). Post now leaves it alone: watch only.
	{ file: 'reddit-live.yml', name: 'Reddit app (r/QALabLiveReports)', watch: true },
];

// Channels that also post once per Live Reports batch; the hub's CHANNELS lists them too since they take the campaign
// posts (#2606), so a key here only keeps its row.
const LIVE_CHANNELS = [
	['telegram', 'Telegram'],
	['reddit', 'Reddit'],
];

const NUMBERS = ['impressions', 'views', 'likes', 'comments'];

/** Every channel in calendar order, with what is scheduled next, what went out last and what failed in the window, and
 * the summed numbers (metrics.json posts, #2602) of the posts it sent in the window. */
function byChannel(books, now, since, metrics) {
	const rows = {};
	const posts = (metrics && metrics.posts) || {};
	Admin.CHANNELS.concat(LIVE_CHANNELS).forEach(([key, name]) => {
		rows[key] = { channel: key, name, scheduled: 0, sent: 0, failed: 0, next: [], last: null, numbers: {} };
	});
	books.forEach((book) => {
		Object.keys((book && book.posts) || {}).forEach((post) => {
			(book.posts[post] || []).forEach((r) => {
				const at = Date.parse(r.at || '');
				const row = rows[r.channel];
				if (!row || !Number.isFinite(at) || r.result === 'moved') return;
				if (at > now && r.result !== 'failed') {
					row.scheduled += 1;
					row.next.push({ at: r.at, post });
				} else if (at >= since && r.result === 'sent') {
					row.sent += 1;
					const got = (posts[post] || {})[r.channel] || {};
					NUMBERS.forEach((k) => {
						if (Number(got[k]) > 0) row.numbers[k] = (row.numbers[k] || 0) + Number(got[k]);
					});
					if (!row.last || at > Date.parse(row.last.at)) row.last = { at: r.at, post, url: r.url || '' };
				} else if (at >= since && r.result === 'failed') row.failed += 1;
			});
		});
	});
	return Object.values(rows).map((row) =>
		Object.assign(row, { next: row.next.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(0, 3) })
	);
}

function state(doc) {
	try {
		return Admin.clean(JSON.parse((doc && doc.json) || '{}'));
	} catch (error) {
		return Admin.empty();
	}
}

const SITE = 'https://carlosandmunoz.com/';

/** A proposal's card image as an https URL the page, the app and a push can each load (#2248); the sweep round-up's
 * card is site-relative. Anything else (http, data:, unparsable) is "": the proposal shows without a card. */
function cardImage(image) {
	const src = String(image || '').trim();
	if (!src || src.length > 1000) return '';
	try {
		const url = new URL(src, SITE);
		return url.protocol === 'https:' ? url.href : '';
	} catch (error) {
		return '';
	}
}

/** Undecided proposals, best first. */
function pending(proposals, live, limit) {
	return Admin.pendingProposals(proposals, live)
		.sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0))
		.slice(0, limit || 12)
		.map((p) => ({
			id: p.id,
			title: p.title,
			url: p.url,
			source: p.source,
			author: p.author || '',
			date: p.date || '',
			topic: p.topic || '',
			lang: p.lang || 'en',
			summary: String(p.summary || '').slice(0, 400),
			why: p.why || '',
			image: cardImage(p.image),
			score: p.score,
		}));
}

/** The next socialHub/live state: dismissed records the decision; approved also adds the hub item, as the editor's Add form does. */
function decide(live, proposal, decision, today) {
	if (!Admin.PROPOSAL_ID.test((proposal && proposal.id) || ''))
		throw new Error('That proposal is no longer in the list.');
	if (decision !== 'approved' && decision !== 'dismissed') throw new Error('Decide approved or dismissed.');
	const next = Admin.clean(live);
	if (decision === 'approved') {
		const draft = Admin.proposalDraft(proposal, today);
		const item = Admin.cleanItem(Object.assign({ id: Admin.newId(draft.title, next.items) }, draft));
		if (!item) throw new Error('That proposal has no title to publish.');
		next.items.push(item);
	}
	next.decisions = Object.assign({}, next.decisions, { [proposal.id]: decision });
	return Admin.clean(next);
}

const TELEGRAM_SETUP =
	'Add the TELEGRAM_BOT_TOKEN repo secret and the TELEGRAM_CHANNEL repo variable (@qalab_live); scripts/social-metrics.js reads the count each morning in auto-live-reports.yml.';

/**
 * The Telegram channel's members from the metrics ledger (#2570): the count now, its change since the range began
 * (against the last daily point on or before the range start, else the oldest point), the points in the range, and a
 * need line when there is no count or the last run skipped or failed.
 */
function telegramMembers(metrics, since) {
	const t = metrics && metrics.channels && metrics.channels.telegram;
	if (!t || !Number.isFinite(Number(t.members))) {
		const why =
			t && t.error
				? 'the Bot API refused it (' + String(t.error).slice(0, 200) + '). The bot must be an admin of the channel.'
				: t && t.skipped
					? 'the daily social numbers skipped it (' + t.skipped + '). ' + TELEGRAM_SETUP
					: 'the daily social numbers have no member count for the channel yet. ' + TELEGRAM_SETUP;
		return { members: null, change: null, need: 'Telegram members: ' + why };
	}
	const stale = t.error
		? 'the last run failed (' + String(t.error).slice(0, 200) + '). The bot must be an admin of the channel.'
		: t.skipped
			? 'the last run skipped it (' + t.skipped + '). ' + TELEGRAM_SETUP
			: '';
	return Object.assign(inRange(t, since), {
		need: stale
			? 'Telegram members: showing the count from ' + String(t.at || '').slice(0, 10) + ' because ' + stale
			: '',
	});
}

// A { chat, members, at, history } count: the change since the range began, against the last daily point on or before
// the range start, else the oldest point.
function inRange(t, since) {
	const history = (Array.isArray(t.history) ? t.history : [])
		.filter((p) => p && typeof p.date === 'string' && Number.isFinite(Number(p.members)))
		.map((p) => ({ date: p.date, members: Number(p.members) }))
		.sort((a, b) => a.date.localeCompare(b.date));
	const start = new Date(since).toISOString().slice(0, 10);
	const before = history.filter((p) => p.date <= start);
	const from = before.length ? before[before.length - 1] : history[0];
	const latest = history[history.length - 1];
	const members = Number(t.members);
	return {
		channel: t.chat || '',
		members,
		at: t.at || '',
		change: from && latest && from.date < latest.date ? members - from.members : null,
		from: from && latest && from.date < latest.date ? from : null,
		history: history.filter((p) => p.date >= start),
	};
}

const REDDIT_SETUP =
	'The Reddit app (reddit/live-reports) logs the count on its 16:20 UTC daily task, and the ledger job in reddit-live.yml reads it with the DEVVIT_TOKEN secret into assets/social/reddit.json.';
const REDDIT_STALE_MS = 2 * 24 * 3600000;

/** The subreddit's members from the Reddit ledger's members (#2571), in the same shape as telegramMembers. */
function redditMembers(book, since, now) {
	const r = book && book.members;
	if (!r || !Number.isFinite(Number(r.members)))
		return {
			members: null,
			change: null,
			need: 'Reddit members: the Reddit ledger has no member count yet. ' + REDDIT_SETUP,
		};
	const old = Number.isFinite(now) && Date.parse(r.at || '') < now - REDDIT_STALE_MS;
	return Object.assign(inRange(r, since), {
		need: old
			? 'Reddit members: showing the count from ' +
				String(r.at || '').slice(0, 10) +
				', more than two days old. ' +
				REDDIT_SETUP
			: '',
	});
}

/** Reply velocity on our posts from ledgers + metrics (#3559). Mirrors scripts/social-reply-velocity.js for Cloud Functions. */
function firstSentAt(entries) {
	const times = (entries || [])
		.filter((e) => e && e.result === 'sent' && e.at)
		.map((e) => Date.parse(e.at))
		.filter(Number.isFinite);
	return times.length ? Math.min(...times) : 0;
}

function commentsOf(metricsPost) {
	let n = 0;
	Object.values(metricsPost || {}).forEach((row) => {
		n += Number(row && row.comments) || 0;
	});
	return n;
}

function replyVelocity(books, metrics, now, opts) {
	const o = opts || {};
	const within = Number(o.hours) > 0 ? Number(o.hours) : 24;
	const at = Number.isFinite(Number(now)) ? Number(now) : Date.now();
	const posts = (metrics && metrics.posts) || {};
	const byKey = {};
	(books || []).forEach((book) => {
		Object.keys((book && book.posts) || {}).forEach((key) => {
			const sent = firstSentAt(book.posts[key]);
			if (!sent) return;
			if (!byKey[key] || sent < byKey[key]) byKey[key] = sent;
		});
	});
	const rows = Object.keys(byKey)
		.map((key) => {
			const sentAt = byKey[key];
			const hours = (at - sentAt) / 3600000;
			const comments = commentsOf(posts[key]);
			const h = Math.max(0.25, Math.min(hours, within));
			const velocity = Math.round((comments / Math.pow(h, 0.8)) * 100) / 100;
			return {
				key,
				sentAt: new Date(sentAt).toISOString(),
				hours: Math.round(hours * 10) / 10,
				comments,
				velocity,
				early: hours <= within && comments > 0,
			};
		})
		.filter((row) => row.hours >= 0)
		.sort((a, b) => b.velocity - a.velocity || b.comments - a.comments);
	const limit = Number(o.limit) > 0 ? Number(o.limit) : 8;
	return { withinHours: within, hot: rows.filter((r) => r.early).slice(0, limit), top: rows.slice(0, limit) };
}

module.exports = {
	WORKFLOWS,
	LIVE_CHANNELS,
	byChannel,
	state,
	cardImage,
	pending,
	decide,
	telegramMembers,
	redditMembers,
	replyVelocity,
};
