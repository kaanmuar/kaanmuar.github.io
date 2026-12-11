'use strict';
/*
 * Engagement System Pulse (#4561): green / yellow / red KPIs for Jarvis Engagement (web + Android)
 * and Ask. Pure from already-loaded scout / Mac / Reddit / waiting / report state — no extra I/O.
 *
 * Levels follow Gemini consult 2026-11-29 (https://gemini.google.com/app/8077f3211ad08ddd):
 *   scout/Mac heartbeat, action success, approval expiry, cap use, signed-in browser nets.
 */
const E = require('./engagement');

const SCOUT_GREEN_MS = 35 * 60 * 1000;
const SCOUT_YELLOW_MS = 90 * 60 * 1000;
const MAC_GREEN_MS = 35 * 60 * 1000;
const MAC_YELLOW_MS = 90 * 60 * 1000;

const clip = (v, n) =>
	String(v == null ? '' : v)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, n || 160);

const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0);

const worse = (a, b) => {
	const rank = { green: 0, yellow: 1, red: 2 };
	return (rank[a] || 0) >= (rank[b] || 0) ? a : b;
};

/** Bogotá hour 0–23 from a UTC ms timestamp. */
function bogotaHour(now) {
	return new Date(now - 5 * 3600000).getUTCHours();
}

/** Mac agent only runs 07–22 Bogotá; outside that window a quiet Mac is not red. */
function macWindow(now) {
	const h = bogotaHour(now);
	return h >= 7 && h < 22;
}

/**
 * One KPI row: { id, label, level, value, detail }.
 * level: green | yellow | red
 */
function kpi(id, label, level, value, detail) {
	return {
		id,
		label,
		level: level === 'red' || level === 'yellow' ? level : 'green',
		value: clip(value, 80),
		detail: clip(detail, 200),
	};
}

/** Scout heartbeat from last engagement_runs row. */
function scoutKpi(last, stale, now) {
	if (!last || !last.at) return kpi('scout', 'Scout heartbeat', 'red', 'never', 'engagementScout has not run yet.');
	const age = now - Date.parse(last.at);
	if (!(age >= 0))
		return kpi('scout', 'Scout heartbeat', 'yellow', 'unknown', 'Last run timestamp could not be parsed.');
	const mins = Math.round(age / 60000);
	if (stale || age > SCOUT_YELLOW_MS)
		return kpi('scout', 'Scout heartbeat', 'red', mins + 'm ago', 'Check engagementScout in Systems.');
	if (age > SCOUT_GREEN_MS)
		return kpi('scout', 'Scout heartbeat', 'yellow', mins + 'm ago', 'Scout is late; next run should catch up.');
	return kpi('scout', 'Scout heartbeat', 'green', mins + 'm ago', 'Within the 30-minute cadence.');
}

/** Mac browser agent heartbeat + signed-in share. */
function macKpi(mac, now) {
	const browser = Object.keys(E.NETWORKS).filter((k) => E.NETWORKS[k].browser);
	if (!mac || !mac.at) return kpi('mac', 'Mac agent', 'red', 'not paired', 'Run agent.js setup on the Mac (#1991).');
	const age = now - Date.parse(mac.at);
	const mins = Math.round(age / 60000);
	const signed = browser.filter((k) => mac.signedIn && mac.signedIn[k]);
	const out = browser.filter((k) => !(mac.signedIn && mac.signedIn[k]));
	const share = signed.length + '/' + browser.length + ' signed in';
	const inWindow = macWindow(now);
	if (inWindow && age > MAC_YELLOW_MS)
		return kpi(
			'mac',
			'Mac agent',
			'red',
			mins + 'm ago · ' + share,
			out.length ? 'Signed out: ' + out.map((k) => E.NETWORKS[k].name).join(', ') : 'Agent quiet during work hours.'
		);
	if (inWindow && age > MAC_GREEN_MS)
		return kpi('mac', 'Mac agent', 'yellow', mins + 'm ago · ' + share, 'Heartbeat late; Mac may be asleep.');
	if (out.length >= 2)
		return kpi(
			'mac',
			'Mac agent',
			'yellow',
			share,
			'Signed out: ' + out.map((k) => E.NETWORKS[k].name).join(', ') + ' — restore-sessions or login (#4523).'
		);
	if (out.length === 1)
		return kpi(
			'mac',
			'Mac agent',
			'yellow',
			share,
			E.NETWORKS[out[0]].name + ' signed out — restore-sessions or login (#4523).'
		);
	if (!inWindow && age > MAC_YELLOW_MS)
		return kpi('mac', 'Mac agent', 'green', 'off hours · ' + share, 'Outside 07–22 Bogotá; quiet is expected.');
	return kpi('mac', 'Mac agent', 'green', mins + 'm ago · ' + share, 'Browser nets ready.');
}

/** Reddit own-post sync freshness. */
function redditKpi(reddit, now) {
	if (!reddit || !reddit.at)
		return kpi('reddit', 'Reddit sync', 'yellow', 'never', 'reddit-engagement.yml has not synced yet.');
	const age = now - Date.parse(reddit.at);
	const hours = Math.round(age / 3600000);
	if (reddit.error) return kpi('reddit', 'Reddit sync', 'red', 'error', clip(reddit.error, 140));
	if (age > 3 * 3600000) return kpi('reddit', 'Reddit sync', 'red', hours + 'h ago', 'Hourly sync is stale.');
	if (age > 90 * 60 * 1000)
		return kpi('reddit', 'Reddit sync', 'yellow', Math.round(age / 60000) + 'm ago', 'Sync is late.');
	return kpi(
		'reddit',
		'Reddit sync',
		'green',
		Math.round(age / 60000) + 'm ago',
		(reddit.read || 0) + ' own-post comments read.'
	);
}

/**
 * Action success from last run's acted tallies + act_failed on today's totals.
 * When dry (live=false), "success" means planned actions were logged without poster errors.
 */
function actionKpi(last, live, reportTotals) {
	const failed = num(reportTotals && reportTotals.act_failed);
	const acted = (last && last.acted) || {};
	let errNets = 0;
	Object.keys(acted).forEach((k) => {
		if (acted[k] && acted[k].error) errNets += 1;
	});
	const done =
		num(last && last.done) +
		num(last && last.posted) +
		num(last && last.dry) +
		Object.values(acted).reduce((a, x) => a + num(x && (x.done || x.dry || x.posted)), 0);
	if (errNets || failed > 0) {
		const rate = done + failed > 0 ? Math.round((100 * done) / (done + failed)) : 0;
		const level = rate < 80 || errNets ? 'red' : 'yellow';
		return kpi(
			'actions',
			'Action success',
			level,
			rate + '%',
			(live ? 'Live' : 'Dry run') +
				': ' +
				failed +
				' failed' +
				(errNets ? '; poster errors on ' + errNets + ' network(s)' : '')
		);
	}
	if (!last) return kpi('actions', 'Action success', 'yellow', '—', 'No scout run to judge yet.');
	return kpi(
		'actions',
		'Action success',
		'green',
		live ? 'live ok' : 'dry ok',
		live
			? 'Likes, reposts and follows go out within caps; replies still need approval.'
			: 'Dry run: likes/reposts/follows logged only; approved replies still post.'
	);
}

/** Share of waiting drafts that expire within 90 minutes, plus expired funnel. */
function approvalKpi(waiting, reportTotals) {
	const list = waiting || [];
	const drafted = num(reportTotals && reportTotals.drafted);
	const expired = num(reportTotals && reportTotals.expired);
	const now = Date.now();
	const soon = list.filter((d) => {
		const exp = ((d.actions || {}).reply || {}).expiresAt;
		if (!exp) return false;
		const t = Date.parse(exp);
		return t > now && t - now < 90 * 60 * 1000;
	}).length;
	const expiryRate = drafted > 0 ? expired / drafted : 0;
	if (expiryRate > 0.35 || (list.length >= 8 && soon >= 4))
		return kpi(
			'approvals',
			'Approval queue',
			'red',
			list.length + ' waiting',
			Math.round(expiryRate * 100) + '% expired in range; ' + soon + ' expire within 90m.'
		);
	if (expiryRate > 0.15 || soon >= 2 || list.length > 5)
		return kpi(
			'approvals',
			'Approval queue',
			'yellow',
			list.length + ' waiting',
			soon ? soon + ' expire soon; clear the queue in Jarvis.' : 'Queue is growing.'
		);
	return kpi(
		'approvals',
		'Approval queue',
		'green',
		list.length + ' waiting',
		list.length ? 'Drafts wait for Approve / Edit / Dismiss (6h).' : 'No drafts waiting.'
	);
}


/** Approved report invites still waiting to post (Mac/API backlog). */
function stuckInvitesKpi(stuck) {
	const n = num(stuck);
	if (n >= 20)
		return kpi(
			'invites',
			'Report invites',
			'red',
			n + ' approved unposted',
			'Approved report-reply drafts are stuck; check Mastodon/API poster and Mac reply queue (#5136).'
		);
	if (n >= 5)
		return kpi(
			'invites',
			'Report invites',
			'yellow',
			n + ' approved unposted',
			'Invite posting lag — next scout/Mac run should flush oldest first.'
		);
	return kpi('invites', 'Report invites', 'green', n ? n + ' pending' : 'clear', 'Approved invites post on the next API or Mac pass.');
}

/** Networks currently circuit-broken. */
function throttleKpi(throttled) {
	const list = Array.isArray(throttled) ? throttled.filter(Boolean) : [];
	if (list.length >= 2)
		return kpi(
			'throttle',
			'Network throttle',
			'red',
			list.length + ' nets',
			'Tripped: ' + list.join(', ') + ' — planning paused until cooldown/probe (#5136).'
		);
	if (list.length === 1)
		return kpi(
			'throttle',
			'Network throttle',
			'yellow',
			list[0],
			list[0] + ' is circuit-broken; other networks keep planning.'
		);
	return kpi('throttle', 'Network throttle', 'green', 'open', 'No network circuit breaker is tripped.');
}

/** Cap utilization across networks today (likes + replies as a proxy). */
function capsKpi(used, caps) {
	const c = caps || {};
	const u = used || {};
	const likeCap = num(c.like) || 60;
	const replyCap = num(c.reply) || 15;
	let maxLike = 0;
	let maxReply = 0;
	Object.keys(u).forEach((net) => {
		maxLike = Math.max(maxLike, num(u[net] && u[net].like));
		maxReply = Math.max(maxReply, num(u[net] && u[net].reply));
	});
	const likePct = likeCap ? maxLike / likeCap : 0;
	const replyPct = replyCap ? maxReply / replyCap : 0;
	const peak = Math.max(likePct, replyPct);
	const label = 'likes ' + maxLike + '/' + likeCap + ' · replies ' + maxReply + '/' + replyCap;
	if (peak >= 1) return kpi('caps', 'Daily caps', 'red', label, 'At least one network hit 100% of a daily cap.');
	if (peak > 0.85 || (peak > 0 && peak < 0.05 && Object.keys(u).length > 0))
		return kpi(
			'caps',
			'Daily caps',
			'yellow',
			label,
			peak > 0.85 ? 'Near the safe cap.' : 'Very low use — scout may be starved or dry.'
		);
	return kpi('caps', 'Daily caps', 'green', label, 'Within the safe band.');
}

/** Mode chip: paused / live / dry. */
function modeKpi(paused, live) {
	if (paused) return kpi('mode', 'Mode', 'red', 'paused', 'Nothing is planned or pushed until you resume.');
	if (live)
		return kpi(
			'mode',
			'Mode',
			'green',
			'live',
			'Likes, reposts and follows go out within caps; every reply still needs your approval.'
		);
	return kpi(
		'mode',
		'Mode',
		'yellow',
		'dry run',
		'Scout drafts replies for approval; likes/reposts/follows are logged only. Flip Go live when ready (API nets first).'
	);
}

/**
 * Full pulse for Jarvis.
 * input: { now, paused, live, stale, lastRun, mac, reddit, waiting, used, caps, reportTotals }
 */
function build(input) {
	const i = input || {};
	const now = i.now || Date.now();
	const kpis = [
		modeKpi(!!i.paused, !!i.live),
		scoutKpi(i.lastRun, !!i.stale, now),
		macKpi(i.mac, now),
		redditKpi(i.reddit, now),
		actionKpi(i.lastRun, !!i.live, i.reportTotals),
		approvalKpi(i.waiting, i.reportTotals),
		capsKpi(i.used, i.caps),
		stuckInvitesKpi(i.stuckInvites),
		throttleKpi(i.throttledNets),
	];
	const level = kpis.reduce((acc, k) => worse(acc, k.level), 'green');
	const signedOut = [];
	const browser = Object.keys(E.NETWORKS).filter((k) => E.NETWORKS[k].browser);
	if (i.mac && i.mac.signedIn) {
		browser.forEach((k) => {
			if (!i.mac.signedIn[k]) signedOut.push(k);
		});
	} else if (!i.mac) {
		browser.forEach((k) => signedOut.push(k));
	}
	return {
		ok: true,
		level,
		label: level === 'green' ? 'healthy' : level === 'yellow' ? 'degraded' : 'critical',
		mode: i.paused ? 'paused' : i.live ? 'live' : 'dry',
		at: new Date(now).toISOString(),
		kpis,
		signedOut,
		needs: kpis
			.filter((k) => k.level !== 'green')
			.map((k) => k.label + ': ' + k.detail)
			.slice(0, 8),
	};
}

module.exports = {
	build,
	kpi,
	scoutKpi,
	macKpi,
	redditKpi,
	actionKpi,
	approvalKpi,
	capsKpi,
	stuckInvitesKpi,
	throttleKpi,
	modeKpi,
	worse,
	macWindow,
	SCOUT_GREEN_MS,
	SCOUT_YELLOW_MS,
	MAC_GREEN_MS,
	MAC_YELLOW_MS,
};
