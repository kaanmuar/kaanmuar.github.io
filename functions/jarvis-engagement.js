'use strict';
/*
 * Jarvis > Engagement (#1988): the scout run, the reports, and what the tab and the app read and change.
 *
 *   engagement_posts/<network>_<hash>  each post in our field the scout kept: metrics, score, Gemini's read, the plan
 *   engagement_daily/<YYYY-MM-DD>      counters per Bogotá day (read, candidates, actions, the reply funnel, topics)
 *   engagement_runs/<ISO>              one per scout run
 *   engagement_reports/<period>-<day>  the daily, weekly and monthly reports as sent
 *   engagement_issues/<day>            the weekly report-reply results ticket opened for the week ending that day (#2471)
 *   jarvis_settings/engagement         pause, live (or a dry run), caps, thresholds, competitors, own handles
 *   engagement_private/*               the accounts the poster acts as (functions/engagement-act.js)
 *
 * deps: { db, fetch, env, now, inc (n => FieldValue.increment(n)), push (msg => Promise), mail (msg => Promise),
 *         keys ({ clientId, secret }: the Google OAuth client YouTube refreshes through), openIssue (resultsTicket only) }
 */
const E = require('./engagement');
const Sources = require('./engagement-sources');
const Act = require('./engagement-act');
const R = require('./engagement-reports');
const P = require('./engagement-profiles');
const Joins = require('./engagement-joins');
const Offer = require('./url-review-domain-offer');
const OwnerTags = require('./owner-tags');
const Snapshot = require('./jarvis-snapshot');
const jarvisLog = require('./jarvis-log');
const Trials = require('./chain-trials');
const Send = require('./outreach-send');
const FieldSweep = require('./engagement-field-sweep');

const Gemini = require('./gemini');

const STALE = 75 * 60 * 1000;
const PUSH_PER_RUN = 5;
const CHAIN_AI = 20;
const DAY = 24 * 3600000;
const CACHE_DAYS = [1, 7, 30, 90, 365];

const settingsRef = (db) => db.collection('jarvis_settings').doc('engagement');

async function readSettings(db) {
	const snap = await settingsRef(db).get();
	return E.settings(snap.exists ? snap.data() : null);
}

/** Nested plain counters as Firestore increments, for a merge set. */
function increments(map, inc) {
	const out = {};
	Object.entries(map).forEach(([k, v]) => {
		if (typeof v === 'number') {
			if (v) out[k] = inc(v);
		} else if (v && typeof v === 'object') {
			const sub = increments(v, inc);
			if (Object.keys(sub).length) out[k] = sub;
		}
	});
	return out;
}

async function geminiJson(fetchImpl, env, prompt) {
	const started = Date.now();
	const what = String(prompt || '')
		.replace(/\s+/g, ' ')
		.slice(0, 120);
	try {
		const { text, via } = await geminiJsonCall(fetchImpl, env, prompt);
		await jarvisLog.log(null, {
			source: 'gemini',
			level: 'info',
			text:
				Gemini.label(via) + ' (engagement) ok in ' + (Date.now() - started) + ' ms, ' + text.length + ' chars: ' + what,
		});
		return text;
	} catch (error) {
		await jarvisLog.log(null, {
			source: 'gemini',
			level: 'error',
			text:
				'Gemini (engagement) failed in ' +
				(Date.now() - started) +
				' ms: ' +
				String(error.message || error).slice(0, 140) +
				' · ' +
				what,
		});
		throw error;
	}
}

async function geminiJsonCall(fetchImpl, env, prompt) {
	const { data, via } = await Gemini.generate(
		fetchImpl,
		env,
		{
			contents: [{ role: 'user', parts: [{ text: prompt }] }],
			generationConfig: {
				temperature: 0.6,
				maxOutputTokens: 8192,
				responseMimeType: 'application/json',
				thinkingConfig: { thinkingLevel: 'low' },
			},
		},
		{ timeoutMs: 90000 }
	);
	return { text: Gemini.text(data), via };
}

/** Waiting replies past their 6 hours, and waiting DMs past theirs (#3137), become expired. */
async function expire(deps) {
	const { db, now, inc } = deps;
	let n = 0;
	for (const [action, counter] of [
		['reply', 'expired'],
		['dm', 'dm_expired'],
	]) {
		const snap = await db
			.collection('engagement_posts')
			.where('actions.' + action + '.status', '==', 'waiting')
			.limit(200)
			.get();
		const old = snap.docs.filter((d) => Date.parse(((d.data().actions || {})[action] || {}).expiresAt) < now);
		for (const d of old) {
			await d.ref.update({ ['actions.' + action + '.status']: 'expired', updatedAt: new Date(now).toISOString() });
			await db
				.collection('engagement_daily')
				.doc(E.bogotaDay(now))
				.set(increments({ n: { [d.data().network]: { [counter]: 1 } } }, inc), { merge: true });
		}
		n += old.length;
	}
	return n;
}

/**
 * Warn Carlos before waiting engagement decisions expire (#4579): field replies and trial DMs.
 * CST windows via E.expiryWarnAt: overnight (1–8am Chicago) → previous night 20:00; otherwise ≥1h before.
 * One summary push per kind per scout run; marks actions.<kind>.expiryWarnedAt so each fires once.
 */
async function warnExpiring(deps) {
	const { db, now, push } = deps;
	if (!push) return { warned: 0, replies: 0, dms: 0 };
	const at = new Date(now).toISOString();
	let warned = 0;
	const out = { warned: 0, replies: 0, dms: 0, overnight: false, networks: {} };
	for (const [action, label, tag] of [
		['reply', 'replies', 'jarvis-engage-expiry-warn'],
		['dm', 'DMs', 'jarvis-engage-dm-expiry-warn'],
	]) {
		const snap = await db
			.collection('engagement_posts')
			.where('actions.' + action + '.status', '==', 'waiting')
			.limit(200)
			.get();
		const due = snap.docs
			.map((d) => ({ ref: d.ref, key: d.id, doc: Object.assign({ key: d.id }, d.data()) }))
			.filter((row) => E.needsExpiryWarn((row.doc.actions || {})[action], now));
		if (!due.length) continue;
		const byNet = {};
		due.forEach((row) => {
			const net = row.doc.network || '?';
			byNet[net] = (byNet[net] || 0) + 1;
			out.networks[net] = (out.networks[net] || 0) + 1;
		});
		const counts = Object.keys(byNet)
			.sort()
			.map((k) => ((E.NETWORKS[k] || {}).name || k) + ' ' + byNet[k])
			.join(' · ');
		const overnight = due.some((row) => {
			const h = E.chicagoParts(Date.parse(((row.doc.actions || {})[action] || {}).expiresAt || '')).hour;
			return h >= 1 && h <= 8;
		});
		if (overnight) out.overnight = true;
		const n = due.length;
		const word = action === 'dm' ? (n === 1 ? 'DM' : 'DMs') : n === 1 ? 'reply' : 'replies';
		await push({
			kind: 'engagement',
			title: overnight
				? n + ' ' + word + ' expire overnight — approve tonight'
				: n + ' ' + word + ' expire within an hour',
			body: counts + '. Open Engagement → Approve All, or approve each draft.',
			lines: due.slice(0, 5).map((row) => {
				const r = (row.doc.actions || {})[action] || {};
				const name = (E.NETWORKS[row.doc.network] || {}).name || row.doc.network;
				return name + ': ' + String(r.draft || row.doc.about || row.doc.title || '').slice(0, 100);
			}),
			tab: 'products:engagement',
			tag,
			ref:
				'engagement-expiry-' +
				action +
				':' +
				due
					.map((row) => row.key)
					.slice(0, 8)
					.join(','),
		}).catch(() => null);
		for (const row of due) {
			await row.ref.update({ ['actions.' + action + '.expiryWarnedAt']: at, updatedAt: at });
		}
		warned += n;
		if (action === 'reply') out.replies = n;
		else out.dms = n;
	}
	out.warned = warned;
	return out;
}

/** Authors already planned for a follow in the last 30 days, as "network:handle". */
async function followed(db, now) {
	const snap = await db
		.collection('engagement_posts')
		.where('actions.follow.status', '==', 'planned')
		.limit(1000)
		.get();
	const since = new Date(now - 30 * DAY).toISOString();
	return new Set(
		snap.docs
			.map((d) => d.data())
			.filter((d) => d.seenAt >= since)
			.map((d) => d.network + ':' + String((d.author || {}).handle || '').toLowerCase())
	);
}

/** Conversations we already answered or have an answer waiting or approved in, as E.threadKey. */
async function repliedThreads(db) {
	const snap = await db
		.collection('engagement_posts')
		.where('actions.reply.status', 'in', ['waiting', 'approved', 'posted', 'replied'])
		.limit(2000)
		.get();
	return new Set(snap.docs.map((d) => E.threadKey(d.data())));
}

/** Today's planned actions per network, for the caps. */
function usedToday(daily) {
	const used = {};
	Object.entries((daily && daily.n) || {}).forEach(([net, n]) => {
		used[net] = {
			like: n.like || 0,
			repost: n.repost || 0,
			follow: n.follow || 0,
			reply: n.drafted || 0,
			join: (n.join_done || 0) + (n.join_dry || 0),
		};
	});
	return used;
}

/**
 * Trend-safe replies (#3814, engagement-trends.js autoReply) go out on their own in a live run, once outreach-send says
 * "auto" (after the first days of approval) and within the network's daily reply cap; the rest wait for Carlos.
 */
async function autoApprove(deps, conf, docs, now) {
	const safe = docs.filter(
		(d) => d.actions.reply && d.actions.reply.status === 'waiting' && d.actions.reply.trendSafe === true
	);
	if (!safe.length || !conf.live) return 0;
	const send = await Send.readSend(deps.db, now);
	let n = 0;
	for (const d of safe.sort((a, b) => b.score - a.score)) {
		if (Send.modeOf(send, { network: d.network, kind: 'reply', now }) !== 'auto') break;
		if (!(await Send.useCap(deps.db, { network: d.network, kind: 'reply', now, settings: send })).ok) continue;
		Object.assign(d.actions.reply, {
			status: 'approved',
			auto: true,
			decidedAt: new Date(now).toISOString(),
			by: 'auto',
		});
		n += 1;
	}
	return n;
}

/**
 * Posts read this run, from the cloud readers or the Mac's browser (functions/engagement-mac.js): kept when in our
 * field, scored, read by Gemini, planned, stored and counted, and the best waiting replies pushed to Carlos.
 * read: posts read per network; errors: per network.
 */
async function takeIn(deps, conf, posts, read, errors) {
	const { db, now, env, inc } = deps;
	const seen = new Map();
	posts.forEach((p) => {
		const s = E.score(p, now);
		// A post trending hard is read even with no field keyword in it (#3814); Gemini and the guards decide whether we answer.
		if (!s.relevance && !E.Trends.viral(p, s)) return;
		const key = E.keyOf(p.network, p.id);
		if (!seen.has(key) || seen.get(key).score < s.score) seen.set(key, Object.assign({ key }, p, s));
	});
	const candidates = Array.from(seen.values());
	const trends = E.Trends.trendingNow(candidates);
	const refs = candidates.map((p) => db.collection('engagement_posts').doc(p.key));
	const known = refs.length ? await db.getAll(...refs) : [];
	const fresh = [];
	const stale = [];
	const risen = [];
	candidates.forEach((p, i) => {
		if (!known[i].exists) fresh.push(p);
		else if (E.rises(known[i].data(), p, conf, now)) risen.push({ post: p, doc: known[i].data() });
		else stale.push(p);
	});

	let ai = {};
	let aiError = '';
	const asked = E.forAi(fresh.concat(risen.filter((r) => E.askAgain(r.doc, conf)).map((r) => r.post)), conf, now);
	if (asked.length && Gemini.ready(env)) {
		try {
			ai = E.parseAi(await geminiJson(deps.fetch, env, E.aiPrompt(asked)), asked);
		} catch (error) {
			aiError = String(error.message || error).slice(0, 200);
		}
	}

	const day = E.bogotaDay(now);
	const dailyRef = db.collection('engagement_daily').doc(day);
	const dailySnap = await dailyRef.get();
	const used = usedToday(dailySnap.exists ? dailySnap.data() : null);
	const follows = await followed(db, now).catch(() => new Set());
	const replied = await repliedThreads(db);
	const plan = (p, read) => {
		const d = E.decide(p, read, conf, used, now, follows, replied, trends);
		if (d.actions.follow && d.actions.follow.status === 'planned')
			follows.add(p.network + ':' + String((p.author || {}).handle || '').toLowerCase());
		if (d.actions.reply && d.actions.reply.status === 'waiting') replied.add(E.threadKey(p));
		return Object.assign({ key: p.key }, E.postDoc(p, read, d, now));
	};
	const docs = fresh.map((p) => plan(p, ai[p.key]));
	const again = risen.map(({ post, doc }) => {
		const d = plan(post, ai[post.key] || E.storedAi(doc));
		return Object.assign(d, { seenAt: doc.seenAt, day: doc.day, decidedAgainAt: new Date(now).toISOString() });
	});

	await autoApprove(deps, conf, docs.concat(again), now);

	const writes = docs
		.map((d) => ({ ref: db.collection('engagement_posts').doc(d.key), data: d, set: true }))
		.concat(again.map((d) => ({ ref: db.collection('engagement_posts').doc(d.key), data: d, set: true })))
		.concat(
			stale.map((p) => ({
				ref: db.collection('engagement_posts').doc(p.key),
				data: { metrics: p.metrics, trend: p.trend, score: p.score, updatedAt: new Date(now).toISOString() },
			}))
		);
	for (let i = 0; i < writes.length; i += 400) {
		const batch = db.batch();
		writes.slice(i, i + 400).forEach((w) => (w.set ? batch.set(w.ref, w.data) : batch.update(w.ref, w.data)));
		await batch.commit();
	}

	const counters = E.rollup(read, docs, { errors: Object.keys(errors || {}).length }, again);
	await dailyRef.set(Object.assign({ day }, increments(counters, inc)), { merge: true });

	const decided = docs.concat(again);
	const waiting = decided
		.filter((d) => d.actions.reply && d.actions.reply.status === 'waiting')
		.sort((a, b) => b.score - a.score);
	let pushed = 0;
	if (!conf.paused && deps.push)
		for (const d of waiting.slice(0, PUSH_PER_RUN)) {
			await deps.push(E.replyPush(d)).catch(() => null);
			pushed += 1;
		}
	const soft = require('./telegram-monitor').tallySoftPull(decided);
	return {
		candidates: candidates.length,
		fresh: fresh.length,
		updated: stale.length,
		risen: again.length,
		asked: asked.length,
		aiError,
		engaged: decided.filter((d) => d.verdict === 'engage').length,
		drafted: waiting.length,
		pushed,
		// Soft-pull snapshot for this scout pass (#5133); meta-scout chip + Jarvis monitor advance.
		telegramSoftPull: {
			pullWaiting: soft.pull.waiting,
			pullPosted: soft.pull.posted,
			listenPosted: soft.listen.posted,
			spamSkipped: soft.avoid.skipped,
			field: soft.field,
			qalab: soft.pull.qalab,
		},
	};
}

/**
 * Comment chains (#2421): comments under the replies we posted, and on our own posts and clips (#2447), that we have
 * not liked or answered. Gemini reads each with what we wrote; a like is planned (carried out on the next runs like the scout's own) and an answer
 * waits for Carlos. A comment stays unread until Gemini answers for it, so a failing read is tried again next run.
 */
async function followChains(deps, conf) {
	const { db } = deps;
	const out = { checked: 0, chained: 0, liked: 0, drafted: 0, pushed: 0, aiError: '', errors: {} };
	if (conf.paused) return out;
	const chains = await Act.pendingChains(deps);
	const handled = async (keys) => {
		const snaps = keys.length ? await db.getAll(...keys.map((k) => db.collection('engagement_posts').doc(k))) : [];
		return new Set(keys.filter((k, i) => snaps[i].exists && !E.reopens(snaps[i].data())));
	};
	const inbox = await Act.pendingInbox(deps, handled).catch((error) => ({
		found: [],
		checked: 0,
		errors: { inbox: String(error.message || error).slice(0, 200) },
	}));
	Object.assign(out, {
		checked: chains.checked + inbox.checked,
		errors: Object.assign({}, chains.errors, inbox.errors),
	});
	return takeChains(deps, conf, chains.found.concat(inbox.found), out);
}

/**
 * Comments found ([{ parent, comments }]) into chain posts: read by Gemini, a like planned, an answer drafted and pushed.
 * The person behind each (#3137, functions/chain-trials.js) sets how far the answer may invite them, is touched in the
 * outreach ledger, and a nice comment under their own post earns a 2-day pass with a DM for Carlos. An answer that
 * expired unanswered is drafted once more while the person is friendly, and the thread keeps being read past the
 * chain days while they are active.
 */
async function takeChains(deps, conf, found, into) {
	const { db, now, env, inc } = deps;
	const out = into || { checked: 0, chained: 0, liked: 0, drafted: 0, pushed: 0, aiError: '', errors: {} };
	Object.assign(out, { offers: out.offers || 0, touched: out.touched || 0 });
	if (conf.paused) return out;
	const byKey = new Map();
	found.forEach(({ parent, comments }) =>
		comments.forEach((c) => {
			const key = E.keyOf(c.network, c.id);
			if (!byKey.has(key)) byKey.set(key, Object.assign({ key, parent }, c));
		})
	);
	const all = Array.from(byKey.values());
	const known = all.length ? await db.getAll(...all.map((c) => db.collection('engagement_posts').doc(c.key))) : [];
	const again = new Set();
	const fresh = all
		.filter((c, i) => {
			if (!known[i].exists || E.reopens(known[i].data())) return true;
			if (Trials.owed(known[i].data(), conf)) {
				again.add(c.key);
				return true;
			}
			return false;
		})
		.slice(0, CHAIN_AI);
	if (!fresh.length) return out;
	if (!Gemini.ready(env))
		return Object.assign(out, { aiError: 'Gemini is not configured, so comments on our replies wait unread.' });
	const L = Trials.ledger(deps);
	const persons = await Trials.people(db, L, fresh).catch((error) => {
		out.errors.ledger = String(error.message || error).slice(0, 200);
		return new Map();
	});
	fresh.forEach((c) => Object.assign(c, Trials.ladderFor(c, (persons.get(c.key) || {}).doc, conf.trials, now)));
	let ai;
	try {
		ai = E.parseAi(await geminiJson(deps.fetch, env, E.chainPrompt(fresh)), fresh);
	} catch (error) {
		return Object.assign(out, { aiError: String(error.message || error).slice(0, 200) });
	}

	const docs = fresh
		.filter((c) => ai[c.key])
		.map((c) =>
			Object.assign(
				{ key: c.key },
				E.chainDoc(c, c.parent, E.chainDecide(c, ai[c.key], conf, now), ai[c.key], now),
				again.has(c.key) ? { redrafted: true } : {}
			)
		);
	if (!docs.length) return out;
	const send = await Send.readSend(db, now);
	// After the first days of approval (outreach-send.js), a live run sends answers on its own within the network's daily cap.
	for (const d of docs) {
		const r = d.actions.reply;
		if (
			!r ||
			r.status !== 'waiting' ||
			!conf.live ||
			Send.modeOf(send, { network: d.network, kind: 'reply', now }) !== 'auto'
		)
			continue;
		if ((await Send.useCap(db, { network: d.network, kind: 'reply', now, settings: send })).ok)
			Object.assign(r, { status: 'approved', auto: true, decidedAt: new Date(now).toISOString(), by: 'auto' });
	}
	const offers = await Trials.offers(
		deps,
		conf,
		L,
		fresh,
		docs,
		persons,
		(prompt) => geminiJson(deps.fetch, env, prompt),
		send
	);
	const batch = db.batch();
	docs.forEach((d) => batch.set(db.collection('engagement_posts').doc(d.key), d));
	await batch.commit();
	const touched = await Trials.touchAll(deps, L, fresh, docs, persons, offers.made);
	Object.assign(out, { offers: out.offers + offers.offers, touched: out.touched + touched.touched });
	if (offers.errors.length || touched.errors.length)
		out.errors.ledger = offers.errors.concat(touched.errors).join('; ').slice(0, 400);
	const days = Trials.trialSettings(conf.trials).activeDays;
	for (const c of fresh) {
		const d = docs.find((x) => x.key === c.key);
		if (d && c.parent.key && ['nice', 'neutral'].includes(d.tone))
			await db
				.collection('engagement_posts')
				.doc(c.parent.key)
				.update({ chainUntil: new Date(now + days * DAY).toISOString() })
				.catch(() => null);
	}
	const n = {};
	docs.forEach((d) => {
		const x = (n[d.network] = n[d.network] || {});
		x.chained = (x.chained || 0) + 1;
		if ((d.actions.like || {}).status === 'planned') {
			x.like = (x.like || 0) + 1;
			out.liked += 1;
		}
		if ((d.actions.reply || {}).status === 'waiting') {
			x.drafted = (x.drafted || 0) + 1;
			out.drafted += 1;
		}
		if (d.actions.dm) x.offer = (x.offer || 0) + 1;
	});
	out.chained = docs.length;
	await db
		.collection('engagement_daily')
		.doc(E.bogotaDay(now))
		.set(Object.assign({ day: E.bogotaDay(now) }, increments({ n }, inc)), { merge: true });
	if (deps.push) {
		for (const d of docs.filter((x) => (x.actions.reply || {}).status === 'waiting').slice(0, PUSH_PER_RUN)) {
			await deps.push(E.replyPush(d)).catch(() => null);
			out.pushed += 1;
		}
		for (const d of docs.filter((x) => (x.actions.dm || {}).status === 'waiting')) {
			await deps.push(Trials.dmPush(d, (E.NETWORKS[d.network] || {}).name)).catch(() => null);
			out.pushed += 1;
		}
	}
	return out;
}

const LIVE_INDEX = 'https://carlosandmunoz.com/assets/live-reports/index.json';
let liveCache = { at: 0, list: [] };

async function liveTargets(deps) {
	if (liveCache.list.length && deps.now - liveCache.at < 3600000) return liveCache.list;
	const res = await deps.fetch(LIVE_INDEX, { signal: AbortSignal.timeout(15000) });
	if (!res.ok) throw new Error('The Live Reports index answered ' + res.status);
	liveCache = { at: deps.now, list: R.targets(await res.json()) };
	return liveCache.list;
}

/** Hosts answered with a report reply in the gap (waiting, approved or out), or already replied to in that conversation. */
async function repliedSites(db, hosts, now) {
	return new Set((await R.answeredHosts(db, hosts, now, R.ANSWERED.concat('replied'))).keys());
}

/** Hosts whose owner had our mail in the gap (R.SITE_GAP unless gap): owner notices, cold-email uploads, and do-not-contact at any time. */
async function contactedSites(db, hosts, now, gap) {
	const since = new Date(now - (gap || R.SITE_GAP)).toISOString();
	const want = new Set(hosts);
	const out = new Map();
	for (let i = 0; i < hosts.length; i += 30) {
		const snap = await db
			.collection('url_review_owner_notice_log')
			.where('host', 'in', hosts.slice(i, i + 30))
			.limit(300)
			.get()
			.catch(() => ({ docs: [] }));
		snap.docs
			.map((d) => d.data())
			.filter((d) => String(d.sentAt || '') >= since)
			.forEach((d) => out.set(R.bare(d.host), 'owner notice'));
	}
	const sync = await db
		.collection('jarvis_settings')
		.doc('marketing_sync')
		.get()
		.catch(() => null);
	const rows = (sync && sync.exists && (sync.data().leads || {}).rows) || [];
	rows
		.filter((r) => want.has(R.bare(r.host)) && String(r.uploaded || '') >= since.slice(0, 10))
		.forEach((r) => out.set(R.bare(r.host), 'cold email'));
	const dnc = (sync && sync.exists && (sync.data().dnc || {}).items) || [];
	dnc.forEach((x) => {
		const v = R.bare(String(x.value || '').replace(/^.*@/, ''));
		if (want.has(v)) out.set(v, 'do not contact');
	});
	return out;
}

/** A link past R.LONG_LINK through TinyURL; the long one when TinyURL does not answer. */
async function shortLink(fetchImpl, link) {
	if (link.length <= R.LONG_LINK) return link;
	const res = await fetchImpl('https://tinyurl.com/api-create.php?url=' + encodeURIComponent(link), {
		signal: AbortSignal.timeout(8000),
	}).catch(() => null);
	const text = res && res.ok ? String(await res.text()).trim() : '';
	return /^https:\/\/tinyurl\.com\/\S+$/.test(text) ? text : link;
}

/**
 * This slot's sites to look for, skipping those answered or emailed in the gap: { sites, recent, contacted }. again:
 * sites whose score a re-run moved (rerunPass), looked for first and past the gap, unless their owner had our mail.
 */
async function reportSites(deps, again) {
	const { db, now } = deps;
	const all = await liveTargets(deps);
	const first = again || [];
	const ahead = R.pick(all, Math.floor(now / Sources.SLOT), null, R.PER_RUN * 3).filter(
		(t) => !first.some((a) => a.host === t.host)
	);
	const hosts = first.concat(ahead).map((t) => t.host);
	const [recent, contacted] = await Promise.all([repliedSites(db, hosts, now), contactedSites(db, hosts, now)]);
	first.forEach((t) => recent.delete(t.host));
	return {
		sites: first
			.filter((t) => !contacted.has(t.host))
			.concat(R.pick(ahead, 0, new Set([...recent, ...contacted.keys()]), R.PER_RUN)),
		recent,
		contacted,
	};
}

/**
 * Soft invites into our Telegram discussion group (#4467): live-report cards that name a public Telegram handle get a
 * Jarvis draft with the group invite link. The bot cannot force-add or cold-DM.
 */
async function telegramInvitePass(deps, conf) {
	const Invites = require('./telegram-invites');
	const tgApi = require('./telegram-api');
	const out = { candidates: 0, queued: 0, skipped: 0, error: '' };
	if (conf && conf.paused) return out;
	const { db, now, fetch: fetchImpl } = deps;
	const res = await fetchImpl(LIVE_INDEX, { signal: AbortSignal.timeout(15000) });
	if (!res.ok) throw new Error('The Live Reports index answered ' + res.status);
	const index = await res.json();
	const reports = (index && index.reports) || [];
	out.candidates = Invites.candidatesFromReports(reports).length;
	if (!out.candidates) return out;
	const snap = await db.collection('engagement_private').doc('telegram').get();
	const saved = snap.exists ? snap.data() || {} : {};
	let link = String(saved.groupInviteLink || '').trim();
	if (!link && saved.token && saved.group && saved.admin) {
		const tg = tgApi.createApi(saved.token, { fetchImpl, timeoutMs: 15000, retries: 2 });
		const ensured = await Invites.ensureGroupInviteLink(tg, saved);
		link = ensured.link || '';
		if (link) await db.collection('engagement_private').doc('telegram').set({ groupInviteLink: link }, { merge: true });
		if (ensured.error) out.error = ensured.error;
	}
	if (!link) {
		out.error = out.error || 'no discussion-group invite link (reconnect Telegram in Jarvis as admin)';
		return out;
	}
	const queued = await Invites.queueInvites(deps, reports, link);
	out.queued = queued.queued;
	out.skipped = queued.skipped;
	if (queued.errors && queued.errors.length) out.error = queued.errors.slice(0, 3).join('; ');
	if (deps.push && queued.queued)
		await deps
			.push({
				title: 'Telegram group invites',
				body:
					queued.queued +
					' soft invite' +
					(queued.queued === 1 ? '' : 's') +
					' from Live Reports wait in Engagement (discussion group).',
			})
			.catch(() => null);
	return out;
}

/**
 * Report replies (#2465): this slot's Live Reports are looked for on the networks, and each post that names one, or
 * fits its niche or a problem its report found (#2468), is read by Gemini, decided (functions/engagement-reports.js), stored with campaign "report-reply", counted under
 * engagement_daily report, and its invite pushed to Carlos. again: as reportSites.
 */
async function reportPass(deps, conf, creds, again) {
	const { now, env } = deps;
	const out = { searched: 0, read: 0, matched: 0, drafted: 0, pushed: 0, aiError: '', errors: {} };
	if (conf.paused) return out;
	const look = await reportSites(deps, again);
	out.searched = look.sites.length;
	if (!look.sites.length) return out;
	const m = creds && creds.mastodon;
	const loose = R.looseQueries(look.sites);
	const found = await Sources.search(
		{
			fetch: deps.fetch,
			now,
			env: Object.assign(
				{},
				withAccounts(env, creds),
				m && m.token ? { MASTODON_SEARCH_URL: m.base, MASTODON_SEARCH_TOKEN: m.token } : {}
			),
		},
		look.sites.flatMap(R.queries).concat(loose.map((l) => l.q))
	);
	out.errors = found.errors;
	out.read = Object.values(found.read).reduce((a, b) => a + b, 0);
	return Object.assign(
		out,
		await takeReports(deps, conf, Object.assign({ searched: look.sites.length, loose }, look), found)
	);
}

/**
 * The Mac's posts for site queries (#2467, functions/engagement-mac.js): the Live Reports those queries name, with the
 * sites answered or emailed in the gap held back by R.decide, then the report pass's read, decide and store.
 * read: posts read per network. searched stays 0, since the cloud's pass counts this slot's sites.
 */
async function macReports(deps, conf, posts, read) {
	const out = { matched: 0, drafted: 0, pushed: 0, aiError: '' };
	if (conf.paused || !posts.length) return out;
	const want = new Set(posts.map((p) => String(p.query || '').toLowerCase()).filter(Boolean));
	const sites = (await liveTargets(deps))
		.filter((t) => R.queries(t).some((q) => want.has(q.toLowerCase())))
		.slice(0, R.PER_RUN * 3);
	if (!sites.length) return out;
	const hosts = sites.map((t) => t.host);
	const [recent, contacted] = await Promise.all([
		repliedSites(deps.db, hosts, deps.now),
		contactedSites(deps.db, hosts, deps.now),
	]);
	return Object.assign(
		out,
		await takeReports(deps, conf, { sites, recent, contacted, searched: 0 }, { posts, read: read || {}, errors: {} })
	);
}

/** Posts found for sites (found: { posts, read, errors }), the sites' look ({ sites, loose, recent, contacted, searched }) into report-reply posts. */
async function takeReports(deps, conf, look, found) {
	const { db, now, env, inc } = deps;
	const { sites, recent, contacted } = look;
	const loose = look.loose || [];
	const out = { matched: 0, drafted: 0, pushed: 0, aiError: '' };
	const byKey = new Map();
	found.posts.forEach((p) => {
		const hit = R.siteOf(p, sites) || R.looseOf(p, loose);
		const key = E.keyOf(p.network, p.id);
		if (hit && !byKey.has(key))
			byKey.set(
				key,
				Object.assign({ key, target: hit.target, match: hit.match, problem: hit.problem || '' }, p, E.score(p, now))
			);
	});
	const posts = Array.from(byKey.values());
	const known = posts.length ? await db.getAll(...posts.map((p) => db.collection('engagement_posts').doc(p.key))) : [];
	const fresh = posts.filter((p, i) => !known[i].exists).slice(0, conf.perRun);
	if (!fresh.length) return out;

	let ai = {};
	const ask = fresh.filter(
		(p) => !E.guard(p, Object.assign({}, conf, { maxAgeHours: Math.max(conf.maxAgeHours, R.MAX_AGE_HOURS) }), now)
	);
	if (ask.length && Gemini.ready(env)) {
		try {
			ai = R.parse(await geminiJson(deps.fetch, env, R.prompt(ask)), ask);
		} catch (error) {
			out.aiError = String(error.message || error).slice(0, 200);
		}
	}
	const links = {};
	for (const p of fresh) {
		const a = ai[p.key];
		if (a && a.reply)
			links[p.key] = await shortLink(
				deps.fetch,
				R.linkFor(p.target, p.network, a.lang || String(p.lang || '').slice(0, 2), p.key)
			);
	}
	const day = E.bogotaDay(now);
	const dailyRef = db.collection('engagement_daily').doc(day);
	const dailySnap = await dailyRef.get();
	const ctx = { recent, contacted, replied: await repliedThreads(db), links };
	const used = usedToday(dailySnap.exists ? dailySnap.data() : null);
	const docs = fresh.map((p) => {
		const d = R.decide(p, ai[p.key], p.target, conf, used, now, ctx);
		if (d.actions.reply && d.actions.reply.status === 'waiting') ctx.replied.add(E.threadKey(p));
		return Object.assign({ key: p.key }, R.doc(p, ai[p.key], p.target, p.match, d, links[p.key], now));
	});
	const batch = db.batch();
	docs.forEach((d) => batch.set(db.collection('engagement_posts').doc(d.key), d));
	await batch.commit();
	const counters = E.rollup(found.read, docs, { errors: Object.keys(found.errors).length });
	delete counters.runs;
	delete counters.runErrors;
	await dailyRef.set(
		Object.assign({ day }, increments(Object.assign(counters, { report: R.rollup(look.searched, docs) }), inc)),
		{ merge: true }
	);
	const waiting = docs.filter((d) => (d.actions.reply || {}).status === 'waiting');
	Object.assign(out, { matched: docs.length, drafted: waiting.length });
	if (deps.push)
		for (const d of waiting.slice(0, PUSH_PER_RUN)) {
			await deps.push(E.replyPush(d)).catch(() => null);
			out.pushed += 1;
		}
	return out;
}

/**
 * Re-runs (#2469): posted report replies whose site's Live Report score moved since get a follow-up with the new card
 * under our reply, waiting for Carlos, within the daily reply caps and R.RERUN_PER_RUN. Sites with no reply to go back
 * under come back as again, for reportPass to look for new posts once. Sites whose owner had our mail wait.
 */
async function rerunPass(deps, conf) {
	const { db, now, inc } = deps;
	const out = { changed: 0, drafted: 0, pushed: 0, again: [] };
	if (conf.paused) return out;
	const all = await liveTargets(deps);
	const snap = await db.collection('engagement_posts').where('actions.reply.status', '==', 'posted').limit(2000).get();
	const moved = R.reruns(
		snap.docs.map((d) => ({ key: d.id, doc: d.data() })),
		all,
		now
	);
	out.changed = moved.length;
	if (!moved.length) return out;
	const contacted = await contactedSites(db, [...new Set(moved.map((x) => x.target.host))], now);
	const day = E.bogotaDay(now);
	const dailyRef = db.collection('engagement_daily').doc(day);
	const dailySnap = await dailyRef.get();
	const used = usedToday(dailySnap.exists ? dailySnap.data() : null);
	const at = new Date(now).toISOString();
	const open = moved.filter((m) => !contacted.has(m.target.host));
	const docs = [];
	const marks = [];
	const drafted = new Set();
	for (const x of open.filter((m) => m.back)) {
		const net = E.NETWORKS[x.doc.network] || {};
		const n = (used[x.doc.network] || {}).reply || 0;
		const own = (net.caps || {}).reply;
		if (docs.length >= R.RERUN_PER_RUN || n >= Math.min(conf.caps.reply, own === undefined ? Infinity : own)) continue;
		used[x.doc.network] = Object.assign({}, used[x.doc.network], { reply: n + 1 });
		const r = x.doc.actions.reply;
		const lang = E.LANGS.includes(r.lang || x.doc.lang) ? r.lang || x.doc.lang : 'en';
		const key = E.keyOf(x.doc.network, 'rerun:' + x.key + ':' + x.target.score);
		const link = await shortLink(deps.fetch, R.linkFor(x.target, x.doc.network, lang, key));
		docs.push(
			Object.assign(
				{ key },
				R.rerunDoc(x, x.target, x.was, R.rerunText(x.target, x.was, lang, link, x.doc.network), lang, link, now)
			)
		);
		marks.push({ key: x.key, rerun: { score: x.target.score, key, at } });
		drafted.add(x.target.host);
	}
	const backHosts = new Set(open.filter((m) => m.back).map((m) => m.target.host));
	const seen = new Set();
	out.again = open
		.filter((x) => !backHosts.has(x.target.host) && !seen.has(x.target.host) && seen.add(x.target.host))
		.map((x) => x.target)
		.slice(0, R.RERUN_PER_RUN);
	const searched = new Set(out.again.map((t) => t.host));
	open
		.filter((x) => !x.back && (drafted.has(x.target.host) || searched.has(x.target.host)))
		.forEach((x) => marks.push({ key: x.key, rerun: { score: x.target.score, key: '', at } }));
	if (!docs.length && !marks.length) return out;
	const batch = db.batch();
	docs.forEach((d) => batch.set(db.collection('engagement_posts').doc(d.key), d));
	marks.forEach((m) =>
		batch.update(db.collection('engagement_posts').doc(m.key), { 'report.rerun': m.rerun, updatedAt: at })
	);
	await batch.commit();
	out.drafted = docs.length;
	if (docs.length) {
		const { n } = E.rollup({}, [], {}, docs);
		await dailyRef.set(
			Object.assign({ day }, increments({ n, report: { drafted: docs.length, reruns: docs.length } }, inc)),
			{ merge: true }
		);
	}
	if (deps.push)
		for (const d of docs.slice(0, PUSH_PER_RUN)) {
			await deps.push(E.replyPush(d)).catch(() => null);
			out.pushed += 1;
		}
	return out;
}

/** A profile's recent posts (Bluesky, Mastodon, YouTube); see engagement-profiles.profilePosts. */
const profilePosts = (f, p) => P.profilePosts(f, p);

/** The site's homepage HTML, or "" when it does not answer with a page. */
async function homepage(f, host) {
	const res = await f('https://' + host + '/', {
		headers: {
			accept: 'text/html',
			'user-agent': 'Mozilla/5.0 (compatible; QA-lab URL Review; +https://carlosandmunoz.com/qa-review.html)',
		},
		redirect: 'follow',
		signal: AbortSignal.timeout(12000),
	}).catch(() => null);
	if (!res || !res.ok || !/html/i.test(res.headers.get('content-type') || '')) return '';
	return String(await res.text()).slice(0, 800000);
}

/** Addresses that paid a review; a company whose domain is among them is done with the campaign. */
async function paidEmails(db) {
	const snap = await db
		.collection('url_reviews')
		.where('paid', '==', true)
		.select('email')
		.limit(3000)
		.get()
		.catch(() => ({ docs: [] }));
	return snap.docs.map((d) => String(d.data().email || '')).filter(Boolean);
}

/** Whether the offer code was redeemed. */
async function offerUsed(db, code) {
	const snap = await db
		.collection('url_review_coupons')
		.doc(code)
		.get()
		.catch(() => null);
	return !!(snap && snap.exists && Number(snap.data().uses || 0) > 0);
}

const NO_PROFILES_DAYS = 30;

/**
 * Profile campaign (#2615, functions/engagement-profiles.js): this slot's Live Reports whose company is due a touch
 * get one message per profile found on their homepage, in the touch's tone, with the card or link and their domain
 * offer, waiting for Carlos. Stored with campaign "report-reply" and match "profile", counted under
 * engagement_daily report.profiles, and pushed.
 */
async function profilePass(deps, conf) {
	const { db, now, env, inc } = deps;
	const at = new Date(now).toISOString();
	const out = { checked: 0, sites: 0, profiles: 0, drafted: 0, pushed: 0, aiError: '', errors: {} };
	if (conf.paused || conf.profiles === false) return out;
	const ahead = R.pick(await liveTargets(deps), Math.floor(now / Sources.SLOT), null, P.PER_RUN * 4);
	if (!ahead.length) return out;
	const hosts = ahead.map((t) => t.host);
	const [snaps, answered, contacted, paid] = await Promise.all([
		db.getAll(...hosts.map((h) => db.collection(P.COLLECTION).doc(h))),
		R.answeredHosts(db, hosts, now),
		contactedSites(db, hosts, now, P.WEEK),
		paidEmails(db),
	]);
	const ledgers = Object.fromEntries(snaps.map((s, i) => [hosts[i], s.exists ? s.data() : null]));
	const batch = db.batch();
	const picked = [];
	for (const t of ahead) {
		if (picked.length >= P.PER_RUN) break;
		out.checked += 1;
		const led = ledgers[t.host];
		if (led && led.noProfilesAt && now - Date.parse(led.noProfilesAt) < NO_PROFILES_DAYS * DAY) continue;
		const why = contacted.get(t.host);
		const hasPaid =
			paid.some((e) => P.sameDomain(e, t.host)) || (!!(led && led.code) && (await offerUsed(db, led.code)));
		if (hasPaid && led && !led.stopped)
			batch.set(db.collection(P.COLLECTION).doc(t.host), { stopped: 'paid', updatedAt: at }, { merge: true });
		const d = P.due(led, now, {
			paid: hasPaid,
			stop: why === 'do not contact',
			lastContact: why ? now : Date.parse(answered.get(t.host) || '') || 0,
		});
		if (d.ok) picked.push({ t, led, touch: d.touch });
	}

	const items = [];
	const minted = {};
	for (const { t, led, touch } of picked) {
		const profiles = P.profilesOf(await homepage(deps.fetch, t.host), 'https://' + t.host + '/');
		if (!profiles.length) {
			batch.set(
				db.collection(P.COLLECTION).doc(t.host),
				{ host: t.host, profiles: [], noProfilesAt: at, updatedAt: at },
				{ merge: true }
			);
			continue;
		}
		out.sites += 1;
		out.profiles += profiles.length;
		let code = led && led.code;
		if (!code) {
			const m = Offer.mint(t.host, now);
			code = m.code;
			minted[t.host] = m;
		}
		for (const pr of profiles) {
			let post = null;
			if (P.API_NETS.includes(pr.network)) {
				const calm = Object.assign({}, conf, { maxAgeHours: P.FRESH_DAYS * 24 });
				try {
					post = P.latestOf(await profilePosts(deps.fetch, pr), now, (x) => !E.guard(x, calm, now));
				} catch (error) {
					out.errors[pr.network] = String(error.message || error).slice(0, 160);
				}
			}
			const lang =
				post && E.LANGS.includes(String(post.lang || '').slice(0, 2)) ? String(post.lang).slice(0, 2) : t.lang;
			items.push({
				key: E.keyOf(pr.network, 'profile:' + t.host + ':' + touch + ':' + (post ? post.id : pr.url)),
				network: pr.network,
				mode: post ? 'reply' : 'latest',
				post,
				profile: pr,
				target: t,
				touch,
				tone: P.toneOf(touch),
				lang,
				offer: { code, percent: Offer.PERCENT, days: Offer.WINDOW_DAYS },
				profiles,
			});
		}
	}
	const known = items.length ? await db.getAll(...items.map((i) => db.collection('engagement_posts').doc(i.key))) : [];
	const fresh = items.filter((i, n) => !known[n].exists);
	let texts = {};
	if (fresh.length && Gemini.ready(env)) {
		try {
			texts = P.parse(await geminiJson(deps.fetch, env, P.prompt(fresh)), fresh);
		} catch (error) {
			out.aiError = String(error.message || error).slice(0, 200);
		}
	}
	const docs = [];
	for (const i of fresh.filter((x) => texts[x.key])) {
		const link = await shortLink(deps.fetch, P.linkFor(i.target, i.network, i.lang, i.key, i.offer.code));
		docs.push(Object.assign({ key: i.key }, P.doc(i, texts[i.key], link, now)));
	}
	docs.forEach((d) => batch.set(db.collection('engagement_posts').doc(d.key), d));
	const touched = new Map();
	docs.forEach((d) => touched.set(d.report.host, (touched.get(d.report.host) || []).concat(d.key)));
	for (const { t, led, touch } of picked.filter((p) => touched.has(p.t.host))) {
		const m = minted[t.host];
		if (m) batch.set(db.collection('url_review_coupons').doc(m.code), m.coupon);
		const profiles = (fresh.find((i) => i.target.host === t.host) || {}).profiles || [];
		batch.set(
			db.collection(P.COLLECTION).doc(t.host),
			P.ledgerPatch(led, t.host, profiles, m ? m.code : led.code, touch, touched.get(t.host), now),
			{ merge: true }
		);
	}
	await batch.commit();
	out.drafted = docs.length;
	if (docs.length)
		await db
			.collection('engagement_daily')
			.doc(E.bogotaDay(now))
			.set(increments({ report: { profiles: docs.length, drafted: docs.length } }, inc), { merge: true });
	if (deps.push)
		for (const d of docs.slice(0, PUSH_PER_RUN)) {
			await deps.push(E.replyPush(d)).catch(() => null);
			out.pushed += 1;
		}
	return out;
}

/** One scout run. Returns the run document. */
async function scout(deps) {
	const { db, now, env } = deps;
	const started = Date.now();
	const conf = await readSettings(db);
	const expired = await expire(deps).catch(() => 0);
	const expiryWarn = await warnExpiring(deps).catch(() => ({ warned: 0 }));
	const creds = await Act.readCreds(db).catch(() => ({}));
	const site = (deps.site || env.SITE || 'https://carlosandmunoz.com/').replace(/\/?$/, '/');
	const [read, sweep] = await Promise.all([
		Sources.readAll({ fetch: deps.fetch, env: withAccounts(env, creds), now, settings: conf }),
		FieldSweep.recentPosts(deps.fetch, site, now).catch(() => ({ posts: [], count: 0, tender: 0 })),
	]);
	if (sweep.posts && sweep.posts.length) {
		read.posts.push(...sweep.posts);
		read.read.fieldsweep = (read.read.fieldsweep || 0) + sweep.posts.length;
	}
	const took = await takeIn(deps, conf, read.posts, read.read, read.errors);
	let reruns;
	try {
		reruns = await rerunPass(deps, conf);
	} catch (error) {
		reruns = { changed: 0, drafted: 0, pushed: 0, again: [], error: String(error.message || error).slice(0, 200) };
	}
	let reports;
	try {
		reports = await reportPass(deps, conf, creds, reruns.again);
	} catch (error) {
		reports = {
			searched: 0,
			matched: 0,
			drafted: 0,
			pushed: 0,
			aiError: '',
			errors: {},
			error: String(error.message || error).slice(0, 200),
		};
	}
	let profiles;
	try {
		profiles = await profilePass(deps, conf);
	} catch (error) {
		profiles = {
			checked: 0,
			sites: 0,
			profiles: 0,
			drafted: 0,
			pushed: 0,
			aiError: '',
			errors: {},
			error: String(error.message || error).slice(0, 200),
		};
	}
	let telegramInvites;
	try {
		telegramInvites = await telegramInvitePass(deps, conf);
	} catch (error) {
		telegramInvites = {
			candidates: 0,
			queued: 0,
			skipped: 0,
			error: String(error.message || error).slice(0, 200),
		};
	}

	let acted = {};
	let actError = '';
	let promoted = 0;
	try {
		promoted = await promoteCopies(db, now);
	} catch (error) {
		/* next scout retries */
	}
	try {
		acted = await Act.carryOut(deps, conf);
	} catch (error) {
		actError = String(error.message || error).slice(0, 200);
	}
	const sum = (k) => Object.values(acted).reduce((a, x) => a + (x[k] || 0), 0);
	let chains;
	try {
		chains = await followChains(deps, conf);
	} catch (error) {
		chains = {
			chained: 0,
			liked: 0,
			drafted: 0,
			pushed: 0,
			aiError: String(error.message || error).slice(0, 200),
			errors: {},
		};
	}

	const run = {
		at: new Date(now).toISOString(),
		ms: Date.now() - started,
		paused: conf.paused,
		live: conf.live,
		read: read.read,
		errors: read.errors,
		skipped: read.skipped,
		candidates: took.candidates,
		fresh: took.fresh,
		updated: took.updated,
		risen: took.risen,
		asked: took.asked,
		aiError: took.aiError,
		engaged: took.engaged,
		drafted: took.drafted,
		pushed: took.pushed,
		expired,
		expiryWarned: (expiryWarn && expiryWarn.warned) || 0,
		done: sum('done'),
		dry: sum('dry'),
		missed: sum('missed'),
		posted: sum('posted'),
		already: sum('already'),
		actFailed: sum('failed'),
		promoted,
		acted,
		actError,
		reports: {
			searched: reports.searched,
			read: reports.read || 0,
			matched: reports.matched,
			drafted: reports.drafted,
			pushed: reports.pushed,
			aiError: reports.aiError,
			errors: reports.errors,
			error: reports.error || '',
		},
		profiles: {
			checked: profiles.checked,
			sites: profiles.sites,
			profiles: profiles.profiles,
			drafted: profiles.drafted,
			pushed: profiles.pushed,
			aiError: profiles.aiError,
			errors: profiles.errors,
			error: profiles.error || '',
		},
		telegramInvites: {
			candidates: telegramInvites.candidates || 0,
			queued: telegramInvites.queued || 0,
			skipped: telegramInvites.skipped || 0,
			error: telegramInvites.error || '',
		},
		telegramSoftPull: took.telegramSoftPull || {
			pullWaiting: 0,
			pullPosted: 0,
			listenPosted: 0,
			spamSkipped: 0,
			field: 0,
			qalab: 0,
		},
		reruns: {
			changed: reruns.changed,
			drafted: reruns.drafted,
			pushed: reruns.pushed,
			again: reruns.again.map((t) => t.host),
			error: reruns.error || '',
		},
		chains: {
			checked: chains.checked || 0,
			chained: chains.chained,
			liked: chains.liked,
			drafted: chains.drafted,
			pushed: chains.pushed,
			aiError: chains.aiError,
			errors: chains.errors,
		},
		fieldSweep: { count: sweep.count || 0, tender: sweep.tender || 0, at: sweep.at || '' },
	};
	await db.collection('engagement_runs').doc(run.at).set(run);
	await clearCache(db);
	return run;
}

const actNote = (r) => {
	const errs = Object.entries(r.acted || {})
		.filter(([, x]) => x.error)
		.map(([k, x]) => k + ': ' + x.error);
	return (
		(r.done || r.posted ? '; done ' + (r.done || 0) + ', replies posted ' + (r.posted || 0) : '') +
		(r.dry ? '; dry run ' + r.dry : '') +
		(r.actFailed ? '; ' + r.actFailed + ' actions failed' : '') +
		(errs.length ? '; poster: ' + errs.join('; ') : '') +
		(r.actError ? '; poster: ' + r.actError : '') +
		(r.already ? '; ' + r.already + ' replies not sent, we had already answered' : '') +
		reportNote(r.reports) +
		rerunNote(r.reruns, r.reports) +
		chainNote(r.chains)
	);
};
const rerunNote = (x, reports) => {
	if (!x) return '';
	return (
		(x.drafted ? '; ' + x.drafted + " follow-ups with a re-run's new score drafted" : '') +
		((x.again || []).length ? '; looked again for posts on ' + x.again.join(', ') : '') +
		(x.error && x.error !== (reports || {}).error ? '; re-runs: ' + x.error : '')
	);
};
const reportNote = (x) => {
	if (!x) return '';
	const errs = Object.entries(x.errors || {})
		.map(([k, v]) => k + ': ' + v)
		.concat(x.error ? [x.error] : [])
		.concat(x.aiError ? ['Gemini: ' + x.aiError] : []);
	return (
		(x.searched
			? '; report replies: ' +
				x.searched +
				' sites looked for, ' +
				x.matched +
				' posts about them or their niche, ' +
				x.drafted +
				' invites drafted'
			: '') + (errs.length ? '; report replies: ' + errs.join('; ') : '')
	);
};
const chainNote = (c) => {
	if (!c) return '';
	const errs = Object.entries(c.errors || {}).map(([k, v]) => k + ': ' + v);
	return (
		(c.chained
			? '; ' +
				c.chained +
				' new comments on our replies (' +
				c.liked +
				' to like, ' +
				c.drafted +
				' answers drafted' +
				(c.offers ? ', ' + c.offers + ' 2-day passes offered' : '') +
				')'
			: '') +
		(c.aiError ? '; comment chains: ' + c.aiError : '') +
		(errs.length ? '; comment chains: ' + errs.join('; ') : '')
	);
};
const runNote = (r) =>
	Object.values(r.read).reduce((a, b) => a + b, 0) +
	' read, ' +
	r.fresh +
	' new in field, ' +
	r.engaged +
	' to engage, ' +
	r.drafted +
	' replies drafted' +
	actNote(r) +
	(Object.keys(r.errors).length ? '; failed: ' + Object.keys(r.errors).join(', ') : '') +
	(r.aiError ? '; Gemini: ' + r.aiError : '') +
	(r.paused ? '; paused' : '');

/** The scout reads Bluesky as the connected account when there is no BLUESKY_* secret. */
function withAccounts(env, creds) {
	const b = (creds || {}).bluesky;
	if (!b || (env && env.BLUESKY_HANDLE && env.BLUESKY_APP_PASSWORD)) return env || {};
	return Object.assign({}, env, { BLUESKY_HANDLE: b.handle, BLUESKY_APP_PASSWORD: b.password });
}

async function clearCache(db) {
	const cache = db.collection('jarvis_cache');
	await Promise.all(
		CACHE_DAYS.map((d) =>
			cache
				.doc('engagement-' + d)
				.delete()
				.catch(() => null)
		).concat(Snapshot.drop(db, ['external']))
	);
}

const dayList = (to, n) =>
	Array.from({ length: n }, (_, i) => E.bogotaDay(Date.parse(to + 'T12:00:00Z') - (n - 1 - i) * DAY));

async function dailies(db, days) {
	if (!days.length) return [];
	const snaps = await db.getAll(...days.map((d) => db.collection('engagement_daily').doc(d)));
	return snaps.filter((s) => s.exists).map((s) => Object.assign({ day: s.id }, s.data()));
}

async function topPosts(db, fromDay, toDay, limit) {
	const from = new Date(Date.parse(fromDay + 'T05:00:00Z')).toISOString();
	const to = new Date(Date.parse(toDay + 'T05:00:00Z') + DAY).toISOString();
	const snap = await db
		.collection('engagement_posts')
		.where('seenAt', '>=', from)
		.where('seenAt', '<', to)
		.orderBy('seenAt', 'desc')
		.limit(1500)
		.get();
	return snap.docs
		.map((d) => Object.assign({ key: d.id }, d.data()))
		.filter((d) => d.verdict !== 'skip' && !d.chain)
		.sort((a, b) => b.score - a.score)
		.slice(0, limit || 15);
}

/** The window a report covers: daily is today, weekly the last 7 days, monthly the calendar month before. */
function windowOf(period, now) {
	const today = E.bogotaDay(now);
	if (period === 'monthly') {
		const d = new Date(Date.parse(today + 'T12:00:00Z'));
		const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0, 12));
		const before = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), 0, 12));
		return {
			days: dayList(last.toISOString().slice(0, 10), last.getUTCDate()),
			prior: dayList(before.toISOString().slice(0, 10), before.getUTCDate()),
		};
	}
	const n = period === 'weekly' ? 7 : 1;
	return { days: dayList(today, n), prior: dayList(E.bogotaDay(Date.parse(today + 'T12:00:00Z') - n * DAY), n) };
}

async function buildReport(db, period, now) {
	const w = windowOf(period, now);
	const [cur, prev, top] = await Promise.all([
		dailies(db, w.days),
		dailies(db, w.prior),
		topPosts(db, w.days[0], w.days[w.days.length - 1], 15),
	]);
	const r = E.report(period, cur, prev, top, now);
	r.from = w.days[0];
	r.to = w.days[w.days.length - 1];
	return r;
}

/** Builds, stores, mails and pushes one report. */
async function sendReport(deps, period) {
	const { db, now } = deps;
	const r = await buildReport(db, period, now);
	await db
		.collection('engagement_reports')
		.doc(period + '-' + r.to)
		.set({ period, at: r.at, from: r.from, to: r.to, json: JSON.stringify(r).slice(0, 800000) });
	const mail = E.reportMail(r);
	const sent = deps.mail ? await deps.mail(mail) : false;
	if (deps.push) await deps.push(E.reportPush(r)).catch(() => null);
	return { period, from: r.from, to: r.to, sent: sent !== false, subject: mail.subject };
}

/**
 * The weekly results ticket for the report replies (#2471), once per week: deps.openIssue({ title, body, labels, parent })
 * files it on the board and answers { number, html_url }; deps.social reads the link results (jarvis-outreach socialResults).
 */
async function resultsTicket(deps) {
	const { db, now } = deps;
	const r = await buildReport(db, 'weekly', now);
	const social = await (deps.social || require('./jarvis-outreach').socialResults)({ db, now, days: 7 });
	const issue = R.resultsIssue(r, social);
	if (!issue) return { opened: false, note: 'no report reply and no click on one from ' + r.from + ' to ' + r.to };
	const ref = db.collection('engagement_issues').doc(r.to);
	try {
		await ref.create({ at: new Date(now).toISOString(), from: r.from, to: r.to, title: issue.title, issue: null });
	} catch (error) {
		if (error.code === 6) return { opened: false, note: 'the ticket for the week to ' + r.to + ' is already open' };
		throw error;
	}
	try {
		const out = await deps.openIssue(issue);
		await ref.update({ issue: out.number, url: out.html_url });
		return { opened: true, number: out.number, url: out.html_url, note: 'opened #' + out.number };
	} catch (error) {
		await ref.delete().catch(() => null);
		throw error;
	}
}

/** Approve, edit or dismiss a waiting DM with a 2-day pass (#3137); the Mac's browser sends an approved one. */
async function decideDm(deps, key, body, by) {
	const { db, now, inc } = deps;
	const ref = db.collection('engagement_posts').doc(key);
	const out = await db.runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		if (!snap.exists) throw new Error('That post is gone.');
		const doc = snap.data();
		const d = Trials.decideDm(doc, String(body.decision || ''), body.text, String(by || ''), now);
		tx.update(ref, { 'actions.dm': d.dm, updatedAt: new Date(now).toISOString() });
		return { network: doc.network, d };
	});
	await db
		.collection('engagement_daily')
		.doc(E.bogotaDay(now))
		.set(increments({ n: { [out.network]: { [out.d.counter]: 1 } } }, inc), { merge: true });
	await clearCache(db);
	const name = (E.NETWORKS[out.network] || {}).name || out.network;
	if (out.d.dm.status === 'dismissed')
		return { key, status: 'dismissed', message: 'Dismissed; the pass stays unused.' };
	return {
		key,
		status: 'approved',
		message:
			(out.d.counter === 'dm_edited' ? 'Your version is approved' : 'Approved') +
			"; the Mac's browser sends the DM on " +
			name +
			" on its next run, within today's DM cap.",
	};
}

/**
 * Profile-campaign messages Carlos already approved as a clipboard copy (#3461 → #2615): turn them into approved so
 * the next scout (API) or Mac run posts them under the profile's latest post.
 */
async function promoteCopies(db, now) {
	const snap = await db.collection('engagement_posts').where('actions.reply.status', '==', 'copy').limit(50).get();
	if (!snap.docs.length) return 0;
	const at = new Date(now).toISOString();
	const batch = db.batch();
	snap.docs.forEach((d) =>
		batch.update(d.ref, { 'actions.reply.status': 'approved', 'actions.reply.promotedAt': at, updatedAt: at })
	);
	await batch.commit();
	return snap.docs.length;
}

const SCOUT_SITE = 'https://carlosandmunoz.com';
// scout-<tag>-<network>-YYYY-MM-DD from scripts/scout-trending-drafts.js (#3814).
const SCOUT_ID = /^scout-[a-z0-9]{1,40}-[a-z]{1,20}-\d{4}-\d{2}-\d{2}$/;
const SCOUT_CAMPAIGN = 'scout-trend';
const SCOUT_TTL_MS = 3 * DAY;

/** A scout-drafts.json row as an engagement waiting brief. noPost stays true; Approve never posts. */
function scoutBrief(row, now) {
	const created = Date.parse(row.createdAt) || now;
	const tag = String(row.tag || '').slice(0, 40);
	// The real thread the draft would answer (Mastodon only, read from the public tag timeline); https links only.
	const th = row.thread && /^https:\/\//.test(String(row.thread.url || '')) ? row.thread : null;
	return {
		key: row.id,
		network: row.network,
		url: th ? String(th.url).slice(0, 500) : '',
		author: th
			? { handle: String(th.author || '').slice(0, 80), name: String(th.author || '').slice(0, 80) }
			: { handle: '#' + tag, name: '#' + tag },
		title: th ? 'Thread under #' + tag : 'Trending #' + tag,
		text: th ? String(th.excerpt || '').slice(0, 600) : String(row.draft || '').slice(0, 600),
		lang: row.lang || 'en',
		topic: row.topic || '',
		words: [],
		score: Number(row.score) || 0,
		trend: null,
		metrics: { likes: th ? Number(th.likes) || 0 : 0, replies: th ? Number(th.replies) || 0 : 0, reposts: 0, views: 0 },
		about: th
			? 'Trending-tag draft under a real thread · review only · never posts on its own'
			: 'Trending-tag draft · review only · never posts on its own',
		why: 'Ride #' + tag,
		sentiment: '',
		worth: null,
		verdict: 'engage',
		skip: '',
		actions: {
			reply: {
				status: 'waiting',
				draft: String(row.draft || ''),
				expiresAt: new Date(created + SCOUT_TTL_MS).toISOString(),
				noPost: true,
			},
		},
		seenAt: row.createdAt || new Date(now).toISOString(),
		createdAt: row.createdAt || new Date(now).toISOString(),
		chain: null,
		campaign: SCOUT_CAMPAIGN,
		report: null,
		noPost: true,
		kind: SCOUT_CAMPAIGN,
		tag,
	};
}

/** Undecided draft rows from the live scout-drafts.json (#3814). Missing file → []. */
async function loadScoutDrafts(fetchImpl, decisions, now) {
	if (!fetchImpl) return [];
	try {
		const res = await fetchImpl(SCOUT_SITE + '/assets/social/scout-drafts.json?t=' + encodeURIComponent(now), {
			signal: AbortSignal.timeout(10000),
			cache: 'no-store',
		});
		if (!res.ok) return [];
		const data = await res.json();
		const decided = decisions || {};
		return (Array.isArray(data) ? data : [])
			.filter(
				(r) => r && r.status === 'draft' && r.noPost === true && SCOUT_ID.test(String(r.id || '')) && !decided[r.id]
			)
			.map((r) => scoutBrief(r, now))
			.sort((a, b) => b.score - a.score || String(a.key).localeCompare(String(b.key)));
	} catch (error) {
		return [];
	}
}

/**
 * Approve/edit/dismiss a trending-tag scout draft (#3814). Writes only to jarvis_settings/scout-drafts.
 * Never calls a network, never sets trendSafe, never posts.
 */
async function decideScout(deps, body, by) {
	const { db, now } = deps;
	const key = String((body && (body.key || body.id)) || '');
	if (!SCOUT_ID.test(key)) throw new Error('That is not a scout trend draft.');
	const decision = String((body && body.decision) || '');
	if (!/^(approve|edit|dismiss)$/.test(decision)) throw new Error('Decide approve, edit or dismiss.');
	const status = decision === 'dismiss' ? 'dismissed' : 'approved';
	const text = String((body && body.text) || '')
		.trim()
		.slice(0, 2000);
	const ref = db.collection('jarvis_settings').doc('scout-drafts');
	await db.runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		const cur = snap.exists ? snap.data() : {};
		const next = Object.assign({}, cur.decisions || {});
		next[key] = {
			status,
			draft: status === 'approved' ? text : '',
			at: new Date(now).toISOString(),
			by: String(by || '').slice(0, 80),
		};
		const keys = Object.keys(next)
			.sort((a, b) => String((next[b] && next[b].at) || '').localeCompare(String((next[a] && next[a].at) || '')))
			.slice(0, 500);
		const decisions = {};
		keys.forEach((k) => {
			decisions[k] = next[k];
		});
		tx.set(ref, { decisions, updatedAt: new Date(now).toISOString() }, { merge: true });
	});
	await clearCache(db);
	if (status === 'dismissed') return { key, status: 'dismissed', message: 'Dismissed. Nothing was posted.' };
	return {
		key,
		status: 'approved',
		message: 'Saved. Nothing was posted (trending-tag draft stays noPost).',
	};
}

/**
 * Approve every waiting field reply and/or trial DM, or only those on one network (#4579).
 * body.what: "reply" (default) | "dm" | "all". Skips scout trend drafts (noPost) for replies.
 * Reuses decide() per key so posting / Mac queue / daily counters stay the same as a single Approve.
 */
async function decideAll(deps, body, by) {
	const { db, now } = deps;
	const network = String((body && body.network) || 'all')
		.trim()
		.toLowerCase();
	const what = String((body && body.what) || 'reply')
		.trim()
		.toLowerCase();
	if (network && network !== 'all' && !E.NETWORKS[network]) throw new Error('Unknown network: ' + network);
	if (!['reply', 'dm', 'all'].includes(what)) throw new Error('Approve replies, DMs, or all.');
	const kinds = what === 'all' ? ['reply', 'dm'] : [what];
	const results = [];
	for (const action of kinds) {
		const snap = await db
			.collection('engagement_posts')
			.where('actions.' + action + '.status', '==', 'waiting')
			.limit(200)
			.get();
		const docs = snap.docs
			.map((d) => Object.assign({ key: d.id }, d.data()))
			.filter((d) => action !== 'reply' || (d.campaign !== SCOUT_CAMPAIGN && d.noPost !== true))
			.filter((d) => network === 'all' || !network || d.network === network)
			.filter((d) => {
				const exp = Date.parse(((d.actions || {})[action] || {}).expiresAt || '');
				return !Number.isFinite(exp) || exp >= now;
			})
			.sort((a, b) => (b.score || 0) - (a.score || 0) || String(a.key).localeCompare(String(b.key)));
		for (const d of docs) {
			try {
				const payload =
					action === 'dm' ? { key: d.key, decision: 'approve', what: 'dm' } : { key: d.key, decision: 'approve' };
				const out = await decide(deps, payload, by);
				results.push({ key: d.key, network: d.network, what: action, ok: true, status: out.status });
			} catch (error) {
				results.push({
					key: d.key,
					network: d.network,
					what: action,
					ok: false,
					error: String((error && error.message) || error).slice(0, 160),
				});
			}
		}
	}
	const approved = results.filter((r) => r.ok).length;
	const failed = results.filter((r) => !r.ok).length;
	const label = network && network !== 'all' ? (E.NETWORKS[network] || {}).name || network : 'every network';
	const kindLabel = what === 'dm' ? 'DM' : what === 'all' ? 'reply/DM' : 'field reply';
	const message = !results.length
		? 'No waiting ' + kindLabel + (network && network !== 'all' ? ' on ' + label : '') + '.'
		: approved
			? 'Approved ' + approved + ' on ' + label + (failed ? ' (' + failed + ' could not be approved).' : '.')
			: 'None approved (' + failed + ' failed).';
	return { approved, failed, total: results.length, network: network || 'all', what, results, message };
}

/** Approve, edit or dismiss a waiting reply, or a waiting DM (what: "dm"). Approve always queues or sends; never copies to paste (#3461). Scout trend drafts (#3814) only record a decision and never post. */
async function decide(deps, body, by) {
	const { db, now, inc } = deps;
	const key = String((body && (body.key || body.id)) || '');
	if (SCOUT_ID.test(key)) return decideScout(deps, body, by);
	if (!/^[a-z]+_[a-f0-9]{20}$/.test(key)) throw new Error('That is not a post of the engagement list.');
	if (body.what === 'dm') return decideDm(deps, key, body, by);
	const ref = db.collection('engagement_posts').doc(key);
	const out = await db.runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		if (!snap.exists) throw new Error('That post is gone.');
		const doc = snap.data();
		const d = E.decideReply(doc, String(body.decision || ''), body.text, String(by || ''), now);
		tx.update(ref, { 'actions.reply': d.reply, updatedAt: new Date(now).toISOString() });
		return {
			network: doc.network,
			via: doc.via || '',
			invite: doc.campaign === R.CAMPAIGN,
			d,
			latest: P.needsLatest(doc),
			profile: (doc.report || {}).profile || doc.url || '',
		};
	});
	await db
		.collection('engagement_daily')
		.doc(E.bogotaDay(now))
		.set(
			increments(
				Object.assign(
					{ n: { [out.network]: { [out.d.counter]: 1 } }, decided: 1, decideMs: out.d.waited },
					out.invite ? { report: { [out.d.counter]: 1 } } : {}
				),
				inc
			),
			{ merge: true }
		);
	const net = E.NETWORKS[out.network] || {};
	const name = net.name || out.network;
	if (out.d.counter === 'dismissed') {
		await clearCache(db);
		return { key, status: 'dismissed', message: 'Dismissed.' };
	}
	const said = out.d.counter === 'edited' ? 'Your version is approved' : 'Approved';
	const carrier = E.carrier(Object.assign({ network: out.network }, out.via ? { via: out.via } : {}));
	if (carrier === 'devvit') {
		await clearCache(db);
		return {
			key,
			status: 'approved',
			message: said + '; the Reddit app posts it with its next hourly upload, usually within two hours.',
		};
	}
	if (carrier === 'mac') {
		await clearCache(db);
		return {
			key,
			status: 'approved',
			message:
				said +
				"; the Mac's browser agent posts it on " +
				name +
				(out.latest ? ' under their latest post' : '') +
				' on its next run (every 30 minutes, 7:00 to 22:00).',
		};
	}
	if ((await readSettings(db)).paused) {
		await clearCache(db);
		return {
			key,
			status: 'approved',
			message: said + '; engagement is paused, so it goes out on ' + name + ' when you resume.',
		};
	}
	const sent = await Act.replyNow(deps, key).catch((error) => ({ status: 'approved', error: error.message }));
	await clearCache(db);
	if (sent.status === 'posted')
		return { key, status: 'posted', url: sent.url || '', message: 'Posted on ' + name + '.' };
	if (sent.status === 'replied')
		return {
			key,
			status: 'replied',
			url: sent.url || '',
			message: 'Not posted: we had already replied there on ' + name + '.',
		};
	if (sent.status === 'failed') return { key, status: 'failed', message: 'Not posted on ' + name + ': ' + sent.error };
	return {
		key,
		status: 'approved',
		message:
			said +
			'; ' +
			name +
			' did not take it yet (' +
			(sent.error || 'not sent') +
			'), so the next scout run tries again.',
	};
}

/** Jarvis > Engagement > Accounts: save Bluesky's app password or Telegram's bot token, start Connect YouTube or Mastodon, or disconnect. */
async function connect(deps, body, redirect) {
	const network = String((body && body.network) || '');
	let out;
	if (body && body.disconnect) out = await Act.disconnect(deps.db, network);
	else if (network === 'bluesky') out = await Act.saveBluesky(deps, body);
	else if (network === 'telegram') out = await Act.saveTelegram(deps, body);
	else out = Object.assign({ network }, await Act.connectUrl(deps, network, redirect, deps.keys || {}));
	await clearCache(deps.db);
	return out;
}

async function saveSettings(db, body, by, now) {
	const cur = await readSettings(db);
	const next = E.settingsPatch(cur, body);
	if (next.live !== cur.live) next.liveAt = new Date(now).toISOString();
	next.updatedAt = new Date(now).toISOString();
	next.by = String(by || '');
	await settingsRef(db).set(next);
	await clearCache(db);
	return { settings: next };
}

const WORDS = { like: 'likes', repost: 'reposts', follow: 'follows', reply: 'replies' };
// Telegram and Reddit act in two places (#2614): our own posts through the bot and the Reddit app, the field through the Mac.
const FIELD = {
	telegram: 'reactions, forwards to @qalab_live, replies and joins in the field',
	reddit: 'upvotes, crossposts, follows, comments and joins in the field',
};
const joinAnd = (list) =>
	list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list.join('');
const STAGE = Object.assign(
	Object.fromEntries(
		Object.entries(E.NETWORKS)
			.filter(([, n]) => n.browser)
			.map(([k, n]) => [k, joinAnd((n.only || Object.keys(WORDS)).map((a) => WORDS[a]))])
	),
	{
		bluesky: 'likes, reposts, follows and replies',
		mastodon: 'likes, boosts, follows and replies',
		youtube: 'likes, subscribes and comments',
		telegram: "reactions and replies under our channel's posts",
		reddit: "replies under our subreddit's posts",
		hn: 'LIVE outreach; trends only; human submit from community-drafts.json; day pack community-daily.json (#5184)',
		devto:
			'LIVE outreach; trends only; articles via DEVTO_API_KEY + devto-queue; day pack community-daily.json (#2326/#5184)',
		lobsters:
			'LIVE outreach; trends only; human submit from community-drafts.json; day pack community-daily.json (#5184)',
		qiita:
			'LIVE outreach; trends only; private drafts via QIITA_TOKEN + qiita-queue; day pack community-daily.json (#5184)',
		stackexchange:
			'LIVE outreach; trends only; human answer outlines in community-drafts.json; day pack community-daily.json (#5184)',
		zenn: 'LIVE outreach; trends only; markdown drafts in assets/social/zenn-drafts/; day pack community-daily.json (#5184)',
		fieldsweep: 'field sweep proposals, read only',
	}
);
const MAC_STALE = 2 * 3600000;
// reddit-engagement.yml syncs every hour (functions/engagement-reddit.js).
const REDDIT_STALE = 3 * 3600000;
const AGENT = 'node scripts/engagement-browser/agent.js';

const brief = (d) => ({
	key: d.key,
	network: d.network,
	url: d.url,
	author: d.author || {},
	title: d.title || '',
	text: String(d.text || '').slice(0, 600),
	lang: d.lang,
	topic: d.topic,
	words: d.words || [],
	score: d.score,
	trend: d.trend,
	metrics: d.metrics || {},
	about: d.about || '',
	why: d.why || '',
	sentiment: d.sentiment || '',
	worth: d.worth,
	verdict: d.verdict,
	skip: d.skip || '',
	actions: d.actions || {},
	seenAt: d.seenAt,
	createdAt: d.createdAt,
	chain: d.chain || null,
	campaign: d.campaign || '',
	report: d.report || null,
});

/**
 * Collapse many similar Engagement needs into parent + count lines (#5275).
 * Keeps scout/Mac/Reddit/Gemini/paused/vault singletons; groups reconnect, held, setup, Telegram, Pulse.
 */
function rollupNeeds(raw) {
	let rest = (Array.isArray(raw) ? raw : []).map((n) => String(n || '').trim()).filter(Boolean);
	if (rest.length <= 4) return rest.slice();
	const out = [];
	const take = (pred) => {
		const hit = rest.filter(pred);
		rest = rest.filter((n) => !pred(n));
		return hit;
	};
	const namesFrom = (rows, re) => {
		const names = [];
		rows.forEach((n) => {
			const m = re.exec(n);
			if (m && m[1] && !names.includes(m[1].trim())) names.push(m[1].trim());
		});
		return names;
	};
	const join = (names) => {
		if (names.length <= 1) return names[0] || '';
		if (names.length === 2) return names[0] + ' and ' + names[1];
		return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
	};
	const keepEngage = (n) =>
		/^Engagement is paused/.test(n) ||
		/Engagement: (the scout|the last scout|the Mac|the Reddit|Gemini failed|Mac session vault)/.test(n) ||
		/wait for the Mac's browser agent/.test(n);

	const reconnect = take((n) =>
		/Engagement: [^\n]{1,80} (is signed out|stayed signed out|hit a rate limit|poster failed)/.test(n)
	);
	if (reconnect.length) {
		const names = namesFrom(
			reconnect,
			/Engagement: ([^\n(]{1,60}) (?:is signed out|stayed signed out|hit a rate limit|poster failed)/
		);
		out.push(
			names.length
				? 'Engagement: ' +
						names.length +
						' network' +
						(names.length === 1 ? '' : 's') +
						' need reconnect (' +
						join(names) +
						'). Open Engagement > Accounts (#4523).'
				: reconnect[0]
		);
	}

	const held = take((n) => /Engagement: [^\n]{1,80} is held until /.test(n));
	if (held.length) {
		const names = namesFrom(held, /Engagement: ([^\n(]{1,60}) is held until /);
		out.push(
			names.length
				? 'Engagement: ' +
						names.length +
						' network' +
						(names.length === 1 ? '' : 's') +
						' held (' +
						join(names) +
						'). Wait out the hold; check session-status (#4523).'
				: held[0]
		);
	}

	const setup = take(
		(n) =>
			(/^Engagement: /.test(n) && !keepEngage(n)) ||
			(!/^Engagement/.test(n) &&
				!/^Telegram:/.test(n) &&
				!/^Pulse:/.test(n) &&
				/(paste |needs |app password|token|API key|not connected|Connect )/i.test(n))
	);
	if (setup.length === 1) out.push(setup[0]);
	else if (setup.length > 1)
		out.push(
			'Engagement: ' + setup.length + ' accounts need credentials or connect steps. Open Engagement > Accounts.'
		);

	const telegram = take((n) => /^Telegram:/.test(n));
	if (telegram.length === 1) out.push(telegram[0]);
	else if (telegram.length > 1)
		out.push('Telegram: ' + telegram.length + ' setup items — ' + telegram[0].replace(/^Telegram:\s*/, ''));

	const pulse = take((n) => /^Pulse:/.test(n));
	if (pulse.length === 1) out.push(pulse[0]);
	else if (pulse.length > 1) out.push('Pulse: ' + pulse.length + ' items — ' + pulse[0].replace(/^Pulse:\s*/, ''));

	rest.forEach((n) => out.push(n));
	return out;
}

/** What Jarvis > Engagement and the app show for the selected range. */
async function source(ctx) {
	const db = ctx.db;
	const now = ctx.now;
	const days = Math.max(1, Math.min(365, Number(ctx.days) || 7));
	const range = dayList(E.bogotaDay(now), Math.min(days, 92));
	const [
		conf,
		runsSnap,
		metaSnap,
		waitingSnap,
		approvedSnap,
		cur,
		prev,
		top,
		reportsSnap,
		accounts,
		creds,
		macSnap,
		redditSnap,
		scoutDecisionsSnap,
	] = await Promise.all([
		readSettings(db),
		db.collection('engagement_runs').orderBy('at', 'desc').limit(12).get(),
		db.collection('engagement_meta_runs').orderBy('at', 'desc').limit(1).get(),
		db.collection('engagement_posts').where('actions.reply.status', '==', 'waiting').limit(60).get(),
		db
			.collection('engagement_posts')
			.where('actions.reply.status', 'in', ['approved', 'posted', 'failed', 'replied'])
			.limit(90)
			.get(),
		dailies(db, range),
		dailies(db, dayList(E.bogotaDay(now - range.length * DAY), range.length)),
		topPosts(db, range[0], range[range.length - 1], 40),
		db.collection('engagement_reports').orderBy('at', 'desc').limit(9).get(),
		Act.connections(db),
		Act.readCreds(db),
		db.collection('engagement_private').doc('mac').get(),
		db.collection('engagement_private').doc('reddit').get(),
		db.collection('jarvis_settings').doc('scout-drafts').get(),
	]);
	const mac = macSnap.exists && macSnap.data().at ? macSnap.data() : null;
	const ownerTags = await OwnerTags.status(db, now).catch(() => null);
	const reddit = redditSnap.exists && redditSnap.data().at ? redditSnap.data() : null;
	const redditLate = !reddit || now - Date.parse(reddit.at) > REDDIT_STALE;
	const signed = (k) => !!(mac && (mac.signedIn || {})[k]);
	const macReads = (k) =>
		!mac
			? 'Mac browser, not set up'
			: !signed(k)
				? 'Mac browser, not signed in'
				: 'Mac browser' + ((mac.accounts || {})[k] ? ' as ' + mac.accounts[k] : '');
	const runs = runsSnap.docs.map((d) => d.data());
	const metaScout = metaSnap.docs[0] ? metaSnap.docs[0].data() : null;
	const last = runs[0] || null;
	const stale = !last || now - Date.parse(last.at) > STALE;
	const report = E.report('range', cur, prev, top, now);
	const env = withAccounts(ctx.env || {}, creds);
	const readers = Object.fromEntries(Sources.readable(env).map((r) => [r.network, r]));
	const viaMac = (k) => {
		const what = FIELD[k] || STAGE[k];
		if (!signed(k)) return what + " through the Mac's browser once it is signed in there";
		const until = (mac.blocked || {})[k];
		return (
			'Mac browser: ' +
			what +
			(conf.live ? '' : ' (dry run: replies post, the rest is only logged)') +
			(until ? '; held until ' + until + ' after a check' : '')
		);
	};
	const ownPosts = (k) => {
		if ((E.NETWORKS[k] || {}).devvit)
			return (
				'Reddit app: ' +
				STAGE[k] +
				(reddit
					? '; last sync ' +
						Math.round((now - Date.parse(reddit.at)) / 60000) +
						' minutes ago' +
						(reddit.error ? ' (' + reddit.error + ')' : '')
					: '; waiting for the first sync')
			);
		const a = accounts.find((x) => x.network === k);
		if (!a) return STAGE[k] || '';
		if (!a.connected) return 'API, not connected: connect it under Accounts';
		return (
			'API as ' +
			a.account +
			': ' +
			STAGE[k] +
			(conf.live ? '' : ' (dry run: replies post, the rest is only logged)') +
			(a.error ? '; last error: ' + a.error : '')
		);
	};
	const acting = (k) => {
		const n = E.NETWORKS[k] || {};
		if (n.browser && (n.api || n.devvit)) return ownPosts(k) + '; ' + viaMac(k);
		return n.browser ? viaMac(k) : ownPosts(k);
	};
	const ownReads = (n) => (n.devvit ? "Reddit app, our posts' comments" : n.api ? "bot, our posts' comments" : '');
	const networks = Object.entries(E.NETWORKS).map(([k, n]) => ({
		network: k,
		name: n.name,
		reads: readers[k]
			? readers[k].ok
				? 'API'
				: k === 'bluesky'
					? 'needs the account'
					: 'needs a key'
			: n.browser
				? [macReads(k), ownReads(n)].filter(Boolean).join('; ')
				: ownReads(n),
		lastRead: n.browser
			? (mac && mac.read ? mac.read[k] || 0 : 0) + (n.devvit ? (reddit && reddit.read) || 0 : 0)
			: n.devvit
				? (reddit && reddit.read) || 0
				: last && last.read
					? last.read[k] || 0
					: 0,
		error: n.browser ? (mac && mac.errors ? mac.errors[k] || '' : '') : last && last.errors ? last.errors[k] || '' : '',
		acts: acting(k),
		row: report.networks.find((r) => r.network === k) || null,
	}));
	const needs = [];
	if (!last)
		needs.push('Engagement: the scout has not run yet; it runs every 30 minutes once engagementScout is deployed.');
	else if (stale)
		needs.push(
			'Engagement: the last scout run was ' +
				Math.round((now - Date.parse(last.at)) / 60000) +
				' minutes ago; check engagementScout in Systems.'
		);
	Sources.readable(env)
		.filter((r) => !r.ok && r.network !== 'bluesky')
		.forEach((r) => needs.push(r.help));
	accounts.filter((a) => !a.connected).forEach((a) => needs.push('Engagement: ' + a.help));
	accounts
		.filter((a) => a.connected && a.error)
		.forEach((a) =>
			needs.push('Engagement: ' + a.name + ' poster failed (' + a.error + '). Connect it again if the sign-in expired.')
		);
	const browser = Object.keys(E.NETWORKS).filter((k) => E.NETWORKS[k].browser);
	const bogotaHour = new Date(now - 5 * 3600000).getUTCHours();
	if (!mac)
		needs.push(
			'Engagement: ' +
				joinAnd(browser.map((k) => E.NETWORKS[k].name)) +
				" wait for the Mac's browser agent; on the Mac run " +
				AGENT +
				' setup (#1991).'
		);
	else {
		if (now - Date.parse(mac.at) > MAC_STALE && bogotaHour >= 8 && bogotaHour < 22)
			needs.push(
				"Engagement: the Mac's browser agent last reported " +
					Math.round((now - Date.parse(mac.at)) / 3600000) +
					' hours ago; it runs every 30 minutes from 7:00 to 22:00 while the Mac is awake (' +
					AGENT +
					' status).'
			);
		browser
			.filter((k) => !signed(k))
			.forEach((k) => {
				const err = (mac.errors || {})[k] || '';
				const vaultOk = !!(mac.vault && mac.vault[k] && mac.vault[k].valid);
				if (/HTTP 429|rate limit/i.test(err))
					needs.push(
						'Engagement: ' +
							E.NETWORKS[k].name +
							' hit a rate limit; leave it alone until the hold ends. Check offline with ' +
							AGENT +
							' session-status ' +
							k +
							' — do not login-spam (#4523).'
					);
				else if (/did not sign it back/.test(err))
					needs.push(
						'Engagement: ' +
							E.NETWORKS[k].name +
							' stayed signed out after restore' +
							(vaultOk ? ' (vault still has cookies)' : '') +
							'. Prefer ' +
							AGENT +
							' harvest --cdp 9222 ' +
							k +
							' after signing in a headed Chrome, else ' +
							AGENT +
							' login ' +
							k +
							' (#4523).'
					);
				else
					needs.push(
						'Engagement: ' +
							E.NETWORKS[k].name +
							' is signed out. Next Mac run restores from the vault/kept session; if none, ' +
							AGENT +
							' restore-sessions ' +
							k +
							' or login ' +
							k +
							' (#4523).'
					);
			});
		browser
			.filter((k) => (mac.blocked || {})[k])
			.forEach((k) =>
				needs.push(
					'Engagement: ' +
						E.NETWORKS[k].name +
						' is held until ' +
						mac.blocked[k] +
						' (captcha, unusual activity, or HTTP 429). Wait out the hold; offline check: ' +
						AGENT +
						' session-status ' +
						k +
						'. Only ' +
						AGENT +
						' login ' +
						k +
						' if the hold is for a captcha you can clear (#4523).'
				)
			);
		const vaultMissing = browser.filter(
			(k) => signed(k) === false && !(mac.vault && mac.vault[k] && mac.vault[k].valid)
		);
		if (vaultMissing.length >= 3)
			needs.push(
				'Engagement: Mac session vault empty for ' +
					vaultMissing.map((k) => E.NETWORKS[k].name).join(', ') +
					'. After a headed sign-in, ' +
					AGENT +
					' snapshot or harvest --cdp 9222 (#4523).'
			);
	}
	if (redditLate)
		needs.push(
			'Engagement: ' +
				(reddit
					? 'the Reddit sync last ran ' + Math.round((now - Date.parse(reddit.at)) / 3600000) + ' hours ago'
					: 'the Reddit sync has not run yet') +
				', so comments under r/QALabLiveReports posts wait; check reddit-engagement.yml (DEVVIT_TOKEN and REDDIT_ENGAGEMENT_TOKEN).'
		);
	else if (reddit.error) needs.push('Engagement: the Reddit sync failed (' + reddit.error + ').');
	if (last && last.aiError)
		needs.push('Engagement: Gemini failed on the last run (' + last.aiError + '), so no reply was drafted.');
	if (conf.paused) needs.push('Engagement is paused: nothing is planned or pushed until you resume it.');
	const byScore = (a, b) => b.score - a.score;
	const used = usedToday(cur.find((d) => d.day === E.bogotaDay(now)));
	const joins = await Joins.summary(db, conf, mac, used, now);
	const scoutDecided = scoutDecisionsSnap && scoutDecisionsSnap.exists ? scoutDecisionsSnap.data().decisions || {} : {};
	const scoutWaiting = await loadScoutDrafts(ctx.fetch, scoutDecided, now);
	const fieldWaiting = waitingSnap.docs.map((d) => brief(Object.assign({ key: d.id }, d.data())));
	const approvedDocs = approvedSnap.docs.map((d) => Object.assign({ key: d.id }, d.data()));
	const waitingDocs = waitingSnap.docs.map((d) => Object.assign({ key: d.id }, d.data()));
	const TgMon = require('./telegram-monitor');
	const telegram = await TgMon.summary({ db, now }, waitingDocs.concat(approvedDocs), joins.log, last).catch(
		(error) => ({
			ok: false,
			connected: false,
			invites: {},
			botAsk: {},
			botAdd: {},
			softPull: { pull: TgMon.emptyPullBucket(), listen: TgMon.emptyPullBucket(), avoid: { skipped: 0 }, field: 0 },
			flags: [{ id: 'monitor-error', level: 'bad', text: String(error.message || error).slice(0, 120) }],
			needs: ['Telegram monitor failed: ' + String(error.message || error).slice(0, 140)],
			advance: 0,
			advanceLabel: 'steady',
		})
	);
	(telegram.needs || []).forEach((n) => needs.push(n));
	const Pulse = require('./engagement-pulse');
	const pulse = Pulse.build({
		now,
		paused: conf.paused,
		live: conf.live,
		stale,
		lastRun: last,
		mac,
		reddit,
		waiting: fieldWaiting.concat(scoutWaiting),
		used,
		caps: conf.caps,
		reportTotals: report.totals,
	});
	(pulse.needs || []).forEach((n) => {
		if (!needs.some((x) => x === n || x.includes(n.slice(0, 40)))) needs.push('Pulse: ' + n);
	});
	const needsAll = needs.slice();
	const needsRolled = rollupNeeds(needs);
	return {
		ok: true,
		settings: conf,
		paused: conf.paused,
		live: conf.live,
		stale,
		pulse,
		lastRun: last,
		metaScout,
		runs,
		accounts,
		ownerTags,
		waiting: fieldWaiting.concat(scoutWaiting).sort(byScore),
		scoutDrafts: scoutWaiting.length,
		approved: approvedDocs
			.map((d) => brief(d))
			.sort((a, b) => String(b.actions.reply.decidedAt).localeCompare(String(a.actions.reply.decidedAt)))
			.slice(0, 30),
		posts: top.map(brief),
		report,
		networks,
		reports: reportsSnap.docs.map((d) => {
			const x = d.data();
			let r = {};
			try {
				r = JSON.parse(x.json);
			} catch (error) {
				r = {};
			}
			return {
				id: d.id,
				period: x.period,
				from: x.from,
				to: x.to,
				at: x.at,
				totals: r.totals || {},
				approvalRate: r.approvalRate === undefined ? null : r.approvalRate,
			};
		}),
		caps: conf.caps,
		used,
		joins,
		telegram,
		daily: range.map((day) => {
			const t = E.report(
				'day',
				cur.filter((d) => d.day === day),
				[],
				[],
				now
			).totals;
			return {
				day,
				read: t.read,
				candidates: t.candidates,
				like: t.like,
				repost: t.repost,
				follow: t.follow,
				drafted: t.drafted,
				approved: t.approved + t.edited,
				posted: t.posted,
				done: t.like_done + t.repost_done + t.follow_done,
				dry: t.like_dry + t.repost_dry + t.follow_dry,
			};
		}),
		needs: needsRolled,
		needsAll,
	};
}

module.exports = {
	scout,
	expire,
	takeIn,
	autoApprove,
	reportSites,
	reportPass,
	telegramInvitePass,
	rerunPass,
	profilePass,
	profilePosts,
	promoteCopies,
	macReports,
	shortLink,
	followChains,
	takeChains,
	runNote,
	sendReport,
	buildReport,
	resultsTicket,
	windowOf,
	decide,
	decideAll,
	decideScout,
	warnExpiring,
	scoutBrief,
	loadScoutDrafts,
	SCOUT_ID,
	SCOUT_CAMPAIGN,
	connect,
	saveSettings,
	readSettings,
	source,
	rollupNeeds,
	increments,
	usedToday,
	clearCache,
	withAccounts,
	STALE,
	geminiJson,
};
