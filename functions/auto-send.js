'use strict';
/*
 * Sends without a tap (#5470, Carlos 2026-12-29: "just do it, give me a daily report"): invites, replies, profile
 * messages and DMs that were queued as "waiting" are approved here, and the daily report lists each one that went out.
 *
 *   active(conf, send, now)   true when nothing waits for Carlos: engagement live, not paused, outreach-send on "auto".
 *                             His ways to stop it: pause engagement, live off, or outreach_send.alwaysApprove.
 *   release(deps, conf, decide)  approves waiting replies and DMs, best score first, inside outreach-send's daily cap
 *                             per network and kind. What is over the cap stays waiting and goes the next day or expires.
 *   sends(deps, from, to)     every send in the window: { at, what, network, who, where, how, by, text, url, status, error }
 *   lines(list)               the report's text, one block per send
 *
 * Never released: trending-tag scout drafts (noPost). Threads Gemini flagged (political, argument, drama, promo) are
 * dropped before a draft exists (engagement.js flagged), so none reach this queue.
 */
const E = require('./engagement');
const Send = require('./outreach-send');

const SCOUT_CAMPAIGN = 'scout-trend';
const INVITES = ['report-reply', 'telegram-group-invite', 'telegram-bot-add', 'students'];
const QUERY_MAX = 500;
const LINES_MAX = 150;

const clip = (v, n) =>
	String(v == null ? '' : v)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, n);
const netName = (network) => (E.NETWORKS[network] || {}).name || network || '?';

function active(conf, send, now) {
	return !!conf && conf.live === true && conf.paused !== true && Send.modeOf(send, { now }) === 'auto';
}

/** The cap a reply counts against: company trials keep their own, invites have one apart from field replies. */
function kindOf(doc) {
	if (((doc || {}).report || {}).offerKind === 'trial') return 'company';
	return INVITES.includes((doc || {}).campaign) ? 'invite' : 'reply';
}

async function waiting(db, action) {
	const snap = await db
		.collection('engagement_posts')
		.where('actions.' + action + '.status', '==', 'waiting')
		.limit(QUERY_MAX)
		.get();
	return snap.docs.map((d) => Object.assign({ key: d.id }, d.data()));
}

/** decide(deps, body, by) is jarvis-engagement's, so posting, the Mac queue and the counters match a tapped Approve. */
async function release(deps, conf, decide) {
	const { db, now } = deps;
	const out = { released: 0, capped: 0, failed: 0, errors: [] };
	const send = await Send.readSend(db, now);
	if (!active(conf, send, now)) return Object.assign(out, { off: true });
	const full = new Set();
	for (const action of ['reply', 'dm']) {
		const docs = (await waiting(db, action))
			.filter((d) => d.campaign !== SCOUT_CAMPAIGN && d.noPost !== true)
			.filter((d) => action !== 'reply' || conf.autoReplies !== false || kindOf(d) !== 'reply')
			.filter((d) => !(Date.parse(d.actions[action].expiresAt || '') < now))
			.sort((a, b) => (b.score || 0) - (a.score || 0) || String(a.key).localeCompare(String(b.key)));
		for (const d of docs) {
			// The Mac takes a DM's cap when it sends it (engagement-mac.js dmTasks), so only replies take one here.
			if (action === 'reply') {
				const kind = kindOf(d);
				const slot = d.network + ':' + kind;
				if (full.has(slot) || !(await Send.useCap(db, { network: d.network, kind, now, settings: send })).ok) {
					full.add(slot);
					out.capped += 1;
					continue;
				}
			}
			try {
				const body = { key: d.key, decision: 'approve' };
				await decide(deps, action === 'dm' ? Object.assign(body, { what: 'dm' }) : body, 'auto');
				out.released += 1;
			} catch (error) {
				out.failed += 1;
				if (out.errors.length < 5) out.errors.push(d.network + ': ' + clip(error.message || error, 160));
			}
		}
	}
	return out;
}

const WHAT = {
	'telegram-group-invite': 'Group invite',
	'telegram-bot-add': 'Bot invite',
	students: 'Student invite',
	'owner-tags': 'Owner mention',
};
function whatOf(doc, action) {
	if (action === 'dm') return 'DM with a trial pass';
	if (action === 'edit') return 'Caption edit with a mention';
	if (((doc.report || {}).offerKind || '') === 'trial') return 'Company trial message';
	if (doc.campaign === 'report-reply') return 'Report invite';
	if (WHAT[doc.campaign]) return WHAT[doc.campaign];
	return doc.chain ? 'Answer to a comment' : 'Reply';
}

const HOW = { mac: "the Mac's browser", api: 'the API', devvit: 'the Reddit app' };

function sendRow(doc, action, status) {
	const x = doc.actions[action];
	const a = doc.author || {};
	const who = [clip(a.name, 80), a.handle ? '@' + clip(a.handle, 80).replace(/^@/, '') : ''].filter(Boolean);
	const by = x.auto || x.by === 'auto' || x.decidedBy === 'auto' ? 'Jarvis' : clip(x.by, 80) || 'Jarvis';
	return {
		at: x.postedAt || x.sentAt || x.decidedAt || '',
		what: whatOf(doc, action),
		network: doc.network || '',
		who: Array.from(new Set(who)).join(' ') || '?',
		where: clip(doc.url, 500),
		how: action === 'dm' ? HOW.mac : HOW[E.carrier(doc)] || '',
		by,
		text: clip(x.draft, 400),
		url: clip(x.url, 500),
		status,
		error: status === 'failed' ? clip(x.error, 200) : '',
	};
}

/** One source of the report; a failing one is named in the report instead of hiding the rest. */
async function part(name, errors, read) {
	try {
		return await read();
	} catch (error) {
		errors.push(name + ': ' + clip(error.message || error, 160));
		return [];
	}
}

async function sends(deps, from, to) {
	const { db } = deps;
	const errors = [];
	const inside = (at) => String(at || '') >= from && String(at || '') < to;
	const since = async (col, field) =>
		(await db.collection(col).where(field, '>=', from).limit(QUERY_MAX).get()).docs.map((d) => d.data());
	const engaged = (action, field) =>
		part(action, errors, async () =>
			(await since('engagement_posts', 'actions.' + action + '.' + field)).map((d) => sendRow(d, action, 'sent'))
		);
	const failed = (action) =>
		part('failed ' + action, errors, async () =>
			(
				await db
					.collection('engagement_posts')
					.where('actions.' + action + '.status', '==', 'failed')
					.limit(QUERY_MAX)
					.get()
			).docs.map((d) => sendRow(d.data(), action, 'failed'))
		);
	const joins = part('joins', errors, async () =>
		(await since('engagement_joins', 'joinedAt')).map((g) => ({
			at: g.joinedAt,
			what: 'Joined a group',
			network: g.network || '',
			who: clip(g.name || g.title || g.handle, 120) || '?',
			where: clip(g.url, 500),
			how: HOW.mac,
			by: 'Jarvis',
			text: '',
			url: clip(g.url, 500),
			status: 'sent',
			error: '',
		}))
	);
	const notices = part('owner emails', errors, async () =>
		(await since('url_review_owner_notice_log', 'sentAt')).map((n) => ({
			at: n.sentAt,
			what: 'Email to a site owner',
			network: 'email',
			who: clip(n.email, 120) || '?',
			where: clip(n.host || n.domain, 200),
			how: 'email',
			by: n.by === 'sendOwnerNotices' ? 'Jarvis' : clip(n.by, 80) || 'Jarvis',
			text: '',
			url: clip(n.sourceUrl, 500),
			status: 'sent',
			error: '',
		}))
	);
	const own = part('own posts', errors, async () => {
		const res = await deps.fetch(String(deps.site || '').replace(/\/?$/, '/') + 'assets/social/buffer.json', {
			cache: 'no-store',
			signal: AbortSignal.timeout(15000),
		});
		if (!res.ok) throw new Error('buffer.json answered ' + res.status);
		const book = await res.json();
		return Object.entries(book.posts || {}).flatMap(([name, rows]) =>
			(Array.isArray(rows) ? rows : [])
				.filter((r) => r && (r.result === 'sent' || r.result === 'failed'))
				.map((r) => ({
					at: r.at,
					what: 'Post on our channel',
					network: r.channel || '',
					who: clip(r.profile, 80) || '?',
					where: clip(name, 200),
					how: 'Buffer',
					by: 'Jarvis',
					text: '',
					url: clip(r.url, 500),
					status: r.result,
					error: r.result === 'failed' ? clip(r.reason || r.error, 200) : '',
				}))
		);
	});
	const all = await Promise.all([
		engaged('reply', 'postedAt'),
		engaged('edit', 'postedAt'),
		engaged('dm', 'sentAt'),
		failed('reply'),
		failed('dm'),
		joins,
		notices,
		own,
	]);
	return {
		list: all
			.flat()
			.filter((x) => inside(x.at))
			.sort((a, b) => String(a.at).localeCompare(String(b.at))),
		errors,
	};
}

function clock(iso) {
	return new Date(iso).toLocaleString('en-GB', {
		timeZone: 'America/Bogota',
		day: '2-digit',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit',
		hour12: false,
	});
}

/** "3 Report invite, 2 Reply, 1 failed" */
function summary(list) {
	const n = {};
	list.filter((x) => x.status === 'sent').forEach((x) => (n[x.what] = (n[x.what] || 0) + 1));
	const failed = list.filter((x) => x.status === 'failed').length;
	return (
		Object.entries(n)
			.sort((a, b) => b[1] - a[1])
			.map(([k, v]) => k + ' ' + v)
			.concat(failed ? ['failed ' + failed] : [])
			.join(' · ') || 'nothing'
	);
}

function lines(list, errors) {
	const out = ['WHAT WENT OUT (' + summary(list) + '), Bogotá time:'];
	list.slice(0, LINES_MAX).forEach((x) => {
		out.push(
			'- ' + clock(x.at) + ' · ' + x.what + ' · ' + (x.network === 'email' ? 'Email' : netName(x.network)),
			'  Who: ' + x.who,
			...(x.where ? ['  Where: ' + x.where] : []),
			'  How: ' + [x.how, 'sent by ' + x.by].filter(Boolean).join(', '),
			...(x.text ? ['  Said: ' + x.text] : []),
			x.status === 'failed'
				? '  Result: failed' + (x.error ? ', ' + x.error : '')
				: '  Result: sent' + (x.url && x.url !== x.where ? ', ' + x.url : '')
		);
	});
	if (list.length > LINES_MAX) out.push('- and ' + (list.length - LINES_MAX) + ' more, in Jarvis > Engagement');
	(errors || []).forEach((e) => out.push('- Could not read ' + e));
	return out;
}

module.exports = { active, kindOf, release, sends, summary, lines, clock };
