'use strict';
/*
 * Jarvis monitor for Telegram soft-invites (#4467/#4481), field bot-add (#4468), and field soft-pull (#5133):
 * quality, funnel and advance. Soft-pull watches helpful replies in QA/tool chats (pull), tool-asks in
 * job/class chats (listen), and skips of spam markets (avoid).
 */
const Invites = require('./telegram-invites');
const JoinBot = require('./telegram-join-bot');
const E = require('./engagement');

const DAY = 864e5;
const TG_CAMPAIGNS = new Set([Invites.CAMPAIGN, JoinBot.CAMPAIGN]);

const clip = (v, n) =>
	String(v == null ? '' : v)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, n);

const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : 0);

/** Reply status buckets for a campaign. */
function tallyCampaign(docs, campaign) {
	const out = { waiting: 0, approved: 0, posted: 0, failed: 0, dismissed: 0, total: 0 };
	(docs || []).forEach((d) => {
		if ((d.campaign || '') !== campaign) return;
		out.total += 1;
		const st = ((d.actions || {}).reply || {}).status || '';
		if (st === 'waiting') out.waiting += 1;
		else if (st === 'approved' || st === 'copy') out.approved += 1;
		else if (st === 'posted' || st === 'replied') out.posted += 1;
		else if (st === 'failed' || st === 'missed') out.failed += 1;
		else if (st === 'dismissed') out.dismissed += 1;
	});
	return out;
}

/** botAdd outcomes from Telegram join log rows. */
function tallyBotAdd(joinLog) {
	const out = { added: 0, already: 0, needs_admin: 0, failed: 0, skipped: 0, total: 0 };
	(joinLog || [])
		.filter((j) => j.network === 'telegram')
		.forEach((j) => {
			const s = String(j.botAdd || '').trim();
			if (!s) return;
			out.total += 1;
			if (out[s] !== undefined) out[s] += 1;
			else out.failed += 1;
		});
	return out;
}

/** Empty soft-pull bucket. */
function emptyPullBucket() {
	return { waiting: 0, approved: 0, posted: 0, failed: 0, liked: 0, total: 0, qalab: 0 };
}

/**
 * Field soft-pull tallies (#5133) from engagement posts (not invite/bot-add campaigns).
 * pull = QA/tool chats; listen = jobs/class; avoid = spam skips.
 */
function tallySoftPull(posts) {
	const out = {
		pull: emptyPullBucket(),
		listen: emptyPullBucket(),
		avoid: { skipped: 0 },
		field: 0,
	};
	(posts || []).forEach((d) => {
		if (!d || d.network !== 'telegram') return;
		if (TG_CAMPAIGNS.has(d.campaign || '')) return;
		out.field += 1;
		if (d.skip === 'tg_spam') {
			out.avoid.skipped += 1;
			return;
		}
		const mode = ((d.actions || {}).reply || {}).pull || E.telegramPull(d) || 'listen';
		const bucket = out[mode] || out.listen;
		bucket.total += 1;
		const reply = (d.actions || {}).reply || {};
		const like = (d.actions || {}).like || {};
		const st = reply.status || '';
		if (st === 'waiting') bucket.waiting += 1;
		else if (st === 'approved' || st === 'copy') bucket.approved += 1;
		else if (st === 'posted' || st === 'replied') bucket.posted += 1;
		else if (st === 'failed' || st === 'missed') bucket.failed += 1;
		if (like.status === 'planned' || like.status === 'done' || like.status === 'posted' || like.status === 'dry')
			bucket.liked += 1;
		if (/@qalab_live\b/i.test(String(reply.draft || ''))) bucket.qalab += 1;
	});
	return out;
}

/** Advance vs a prior window: +1 improving, 0 flat, -1 slipping. */
function advanceOf(cur, prev) {
	const score = (x) =>
		num(x.posted) * 3 +
		num(x.approved) +
		num(x.added) * 2 +
		num(x.pullPosted) * 2 +
		num(x.pullWaiting) -
		num(x.failed) * 2 -
		num(x.needs_admin) -
		num(x.listenPosted);
	const a = score(cur);
	const b = score(prev);
	if (a > b) return 1;
	if (a < b) return -1;
	return 0;
}

/**
 * Quality flags and needs for Carlos. soft: soft-pull tallies (#5133).
 */
function quality(cred, invites, botAdd, lastTg, soft) {
	const flags = [];
	const needs = [];
	const c = cred || {};
	const s = soft || { pull: emptyPullBucket(), listen: emptyPullBucket(), avoid: { skipped: 0 }, field: 0 };
	if (!c.token) {
		flags.push({ id: 'no-token', level: 'bad', text: 'Telegram bot not connected' });
		needs.push('Telegram: connect the bot under Engagement > Accounts.');
	} else if (!c.group) {
		flags.push({ id: 'no-group', level: 'bad', text: 'Channel has no discussion group' });
		needs.push('Telegram: add a discussion group to @qalab_live and make the bot an admin.');
	} else if (!c.admin) {
		flags.push({ id: 'not-admin', level: 'warn', text: 'Bot is not admin of the discussion group' });
		needs.push(
			'Telegram: make @' +
				clip(String(c.handle || 'qalab_live_bot').replace(/^@/, ''), 40) +
				' an admin of the discussion group.'
		);
	} else if (!c.groupInviteLink) {
		flags.push({ id: 'no-invite-link', level: 'warn', text: 'No discussion-group invite link yet' });
		needs.push('Telegram: reconnect the bot so Jarvis stores a discussion-group invite link for soft invites.');
	} else {
		flags.push({ id: 'invite-link', level: 'ok', text: 'Discussion invite ready' });
	}
	if (c.error) {
		flags.push({ id: 'cred-error', level: 'warn', text: clip(c.error, 120) });
		needs.push('Telegram: ' + clip(c.error, 160));
	}
	if (lastTg && lastTg.error) {
		flags.push({ id: 'scout-error', level: 'warn', text: 'Last scout: ' + clip(lastTg.error, 100) });
		needs.push('Telegram soft-invites: last scout said ' + clip(lastTg.error, 140));
	}
	if (invites.waiting > 8) {
		flags.push({ id: 'invite-backlog', level: 'warn', text: invites.waiting + ' soft-invites waiting approval' });
		needs.push('Telegram: ' + invites.waiting + ' soft-invites wait in Engagement — approve, edit or dismiss.');
	}
	if (invites.failed > 0 && invites.posted === 0 && invites.total >= 3) {
		flags.push({
			id: 'invite-fail',
			level: 'bad',
			text: invites.failed + ' soft-invite deliveries failed, none posted',
		});
		needs.push('Telegram: soft-invite delivery is failing — check Mac WebK and handle privacy.');
	}
	if (botAdd.needs_admin > 0 && botAdd.added + botAdd.already === 0 && botAdd.total >= 2) {
		flags.push({
			id: 'bot-add-stuck',
			level: 'warn',
			text: botAdd.needs_admin + ' joins need admins to add the bot',
		});
		needs.push(
			'Telegram: ' + botAdd.needs_admin + ' field groups need an admin ask approved (or rights to add the bot).'
		);
	}
	if (botAdd.added + botAdd.already > 0) {
		flags.push({
			id: 'bot-add-ok',
			level: 'ok',
			text: botAdd.added + botAdd.already + ' field chats have the bot',
		});
	}
	if (s.pull.waiting > 5) {
		flags.push({
			id: 'soft-pull-backlog',
			level: 'warn',
			text: s.pull.waiting + ' soft-pull replies waiting in QA/tool chats',
		});
		needs.push(
			'Telegram soft-pull: ' + s.pull.waiting + ' helpful replies in pull chats wait in Engagement — approve or edit.'
		);
	}
	if (s.pull.posted + s.pull.approved > 0) {
		flags.push({
			id: 'soft-pull-ok',
			level: 'ok',
			text:
				s.pull.posted +
				s.pull.approved +
				' soft-pull replies in pull chats' +
				(s.pull.qalab ? ' (' + s.pull.qalab + ' name @qalab_live)' : ''),
		});
	}
	if (s.field >= 8 && s.pull.waiting + s.pull.posted + s.pull.approved === 0 && s.pull.liked === 0) {
		flags.push({
			id: 'soft-pull-quiet',
			level: 'warn',
			text: 'Field chats read, but no soft-pull replies yet',
		});
		needs.push(
			'Telegram soft-pull: Mac is in field chats but nothing is drafted for pull rooms — check signed-in WebK and reply caps.'
		);
	}
	if (s.listen.posted > 0 && s.listen.posted > s.pull.posted + 2) {
		flags.push({
			id: 'soft-pull-listen-heavy',
			level: 'warn',
			text: s.listen.posted + ' replies in job/class chats vs ' + s.pull.posted + ' in pull chats',
		});
		needs.push('Telegram soft-pull: prefer QA/tool (pull) chats; job/class replies should stay rare (tool asks only).');
	}
	if (s.avoid.skipped > 0) {
		flags.push({
			id: 'soft-pull-spam-skip',
			level: 'ok',
			text: s.avoid.skipped + ' spam/backlink chats left alone',
		});
	}
	return { flags, needs: [...new Set(needs)].slice(0, 10) };
}

/**
 * Full monitor payload for Jarvis Engagement.
 * deps: { db, now }; posts: engagement post docs (waiting+approved mixes); joinsLog from Joins.summary; lastRun from scout.
 */
async function summary(deps, posts, joinsLog, lastRun) {
	const { db, now } = deps;
	const snap = await db.collection('engagement_private').doc('telegram').get();
	const cred = snap.exists ? snap.data() || {} : {};
	const invite = tallyCampaign(posts, Invites.CAMPAIGN);
	const botAsk = tallyCampaign(posts, JoinBot.CAMPAIGN);
	const botAdd = tallyBotAdd(joinsLog);
	const softPull = tallySoftPull(posts);
	const lastTg = (lastRun && lastRun.telegramInvites) || {};
	const q = quality(cred, invite, botAdd, lastTg, softPull);

	let cadence = 0;
	try {
		const cad = await db.collection(Invites.COLLECTION).limit(200).get();
		cadence = cad.size;
	} catch (error) {
		/* collection may be empty / missing index */
	}

	const cur = {
		posted: invite.posted + botAsk.posted,
		approved: invite.approved + botAsk.approved,
		added: botAdd.added + botAdd.already,
		failed: invite.failed + botAdd.failed,
		needs_admin: botAdd.needs_admin,
		pullPosted: softPull.pull.posted,
		pullWaiting: softPull.pull.waiting,
		listenPosted: softPull.listen.posted,
	};
	// Prior window approx: lastRun only; advance uses scout queued vs posted backlog pressure.
	const prev = {
		posted: Math.max(0, cur.posted - num(lastTg.queued)),
		approved: cur.approved,
		added: cur.added,
		failed: cur.failed,
		needs_admin: botAdd.needs_admin,
		pullPosted: Math.max(
			0,
			softPull.pull.posted - num((lastRun && lastRun.telegramSoftPull && lastRun.telegramSoftPull.pullPosted) || 0)
		),
		pullWaiting: softPull.pull.waiting,
		listenPosted: softPull.listen.posted,
	};
	const advance = advanceOf(cur, prev);

	return {
		ok: !q.flags.some((f) => f.level === 'bad'),
		connected: !!cred.token,
		channel: clip(cred.channel, 64),
		groupTitle: clip(cred.groupTitle, 120),
		groupInviteLink: clip(cred.groupInviteLink, 200),
		admin: !!cred.admin,
		credError: clip(cred.error, 200),
		invites: invite,
		botAsk,
		botAdd,
		softPull,
		cadence,
		lastScout: {
			candidates: num(lastTg.candidates),
			queued: num(lastTg.queued),
			skipped: num(lastTg.skipped),
			error: clip(lastTg.error, 200),
			at: lastRun && lastRun.at ? lastRun.at : '',
		},
		advance,
		advanceLabel: advance > 0 ? 'advancing' : advance < 0 ? 'slipping' : 'steady',
		flags: q.flags,
		needs: q.needs,
		at: new Date(now).toISOString(),
	};
}

module.exports = {
	tallyCampaign,
	tallyBotAdd,
	tallySoftPull,
	emptyPullBucket,
	advanceOf,
	quality,
	summary,
	DAY,
};
