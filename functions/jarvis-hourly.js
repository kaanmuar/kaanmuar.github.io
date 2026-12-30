'use strict';
/* Jarvis hourly recap (#5472) and the activity chart behind the phone's live status (#5473).

   recap     jarvisHourly, at ten past each hour (after jarvisWatch at :05, so its findings count). It reads the pushes
             (jarvis_pushes) and the console (jarvis_log) since the last run, merges repeats into one line, ranks the
             lines and pushes at most six to the phones that keep the "hourly" kind on. An hour with nothing worth a
             look sends nothing. From 22:00 to 07:00 Bogotá it arrives without sound and covers the night so far, since
             each recap replaces the one before; the 07:10 one covers the whole night, with sound.
   activity  events and errors per hour for 24 hours. The closed hours are kept in jarvis_cache/activity; the snapshot
             section reads only the hours that are not there yet, and the open one. */

const HOUR = 3600000;
const HOURS = 24;
const MAX_LINES = 6;
// A recap needs one line at or above this; lower ones only fill it up.
const FLOOR = 50;
const READ = 1000;
const NIGHT_FROM = 22;
const NIGHT_TO = 7;
const BOGOTA = -5 * HOUR;

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
const clip = (s, n) => {
	const t = String(s || '')
		.replace(/\s+/g, ' ')
		.trim();
	return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
};
const ms = (v) => (v && typeof v.toDate === 'function' ? v.toDate().getTime() : Date.parse(v));
const hourOf = (t) => Math.floor(t / HOUR) * HOUR;
const bogotaHour = (now) => new Date(now + BOGOTA).getUTCHours();
const isNight = (now) => bogotaHour(now) >= NIGHT_FROM || bogotaHour(now) < NIGHT_TO;

/** The last 22:00 in Bogotá. */
function nightStart(now) {
	const local = now + BOGOTA;
	const today = Math.floor(local / (24 * HOUR)) * 24 * HOUR + NIGHT_FROM * HOUR;
	return (today <= local ? today : today - 24 * HOUR) - BOGOTA;
}

/* One line per push kind: a single push keeps its own words, more become a count led by the newest. Sign-in codes
   never go in a recap, and the briefing, app updates and earlier recaps are not news. */
const PUSHES = {
	money: { score: 100, many: (n) => plural(n, 'payment'), own: 2 },
	alerts: { score: 95, many: (n) => plural(n, 'alert'), text: (p) => p.body || p.title, own: 3 },
	inbox: { score: 90, many: (n) => plural(n, 'inbox message') },
	outreach: { score: 70, many: (n) => plural(n, 'outreach notice') + ' to send or drop' },
	reviews: { score: 65, many: (n) => plural(n, 'review') + ' finished' },
	desk: { score: 60, many: (n) => plural(n, 'review desk update') },
	engagement: { score: 55, many: (n) => plural(n, 'reply or report', 'replies and reports') + ' in engagement' },
	social: { score: 50, many: (n) => plural(n, 'social post') + ' to approve' },
};

function pushLines(pushes) {
	const groups = {};
	pushes.forEach((p) => {
		if (p && PUSHES[p.kind]) (groups[p.kind] = groups[p.kind] || []).push(p);
	});
	return Object.keys(groups).flatMap((kind) => {
		const k = PUSHES[kind];
		const said = k.text || ((p) => p.title);
		// The same thing pushed twice (a run as it goes, an alert repeated) is one event.
		const rows = Array.from(new Map(groups[kind].map((p) => [p.ref || said(p), p])).values()).sort(
			(a, b) => ms(b.at) - ms(a.at)
		);
		if (rows.length <= (k.own || 1)) return rows.map((p) => ({ score: k.score, text: said(p), at: ms(p.at) }));
		return [{ score: k.score, text: k.many(rows.length) + ', last: ' + said(rows[0]), at: ms(rows[0].at) }];
	});
}

const RUN_ENDS = ['success', 'failure', 'timed_out', 'startup_failure'];

// "repo: Workflow #12 (attempt 2) failure in 3m on main (push)", as jarvis-log-poll.js writes it; null for other lines.
function parseRun(text) {
	const start = text.indexOf(': ');
	const on = text.lastIndexOf(' on ');
	const number = text.lastIndexOf(' #', on);
	if (start < 0 || number < start + 2) return null;
	const how = text
		.slice(number, on)
		.split(' ')
		.find((word) => RUN_ENDS.includes(word));
	return how
		? { repo: text.slice(0, start), name: text.slice(start + 2, number), how, branch: text.slice(on + 4).split(' ')[0] }
		: null;
}

/** Failed CI: what still fails, main first, and what failed and passes again. */
function runLines(rows) {
	const last = new Map();
	rows
		.map((r) => ({ at: ms(r.at), m: parseRun(r.text) }))
		.filter((r) => r.m)
		.sort((a, b) => a.at - b.at)
		.forEach(({ at, m }) => {
			const key = m.repo + ' ' + m.name + ' ' + m.branch;
			const bad = m.how !== 'success';
			const was = last.get(key);
			last.set(key, { name: m.name, branch: m.branch, bad, failed: bad || !!(was && was.failed), at });
		});
	const all = Array.from(last.values()).filter((r) => r.failed);
	const names = (list) => clip(Array.from(new Set(list.map((r) => r.name))).join(', '), 70);
	const line = (list, score, what) =>
		list.length ? [{ score, text: what(list) + ': ' + names(list), at: Math.max(...list.map((r) => r.at)) }] : [];
	const main = (r) => /^(main|master)$/.test(r.branch);
	return [
		...line(
			all.filter((r) => r.bad && main(r)),
			85,
			(l) => plural(l.length, 'CI workflow') + ' failing on main'
		),
		...line(
			all.filter((r) => r.bad && !main(r)),
			40,
			(l) => plural(l.length, 'CI workflow') + ' failing on branches'
		),
		...line(
			all.filter((r) => !r.bad && main(r)),
			45,
			(l) => plural(l.length, 'CI workflow') + ' failed and passes again'
		),
	];
}

/** Function errors, one line per function: the job wrapper and the Cloud Logging poller both log a failed job. */
function errorLines(rows) {
	const groups = new Map();
	rows.forEach((r) => {
		const fn = String(r.ref || '').replace(/^(job|log):/, '') || r.text.split(/[: ]/)[0];
		const g = groups.get(fn) || { n: 0, at: 0, text: '' };
		g.n += 1;
		g.at = Math.max(g.at, ms(r.at));
		if (!g.text || /^job:/.test(r.ref || '')) g.text = r.text;
		groups.set(fn, g);
	});
	const list = Array.from(groups, ([fn, g]) => Object.assign({ fn }, g)).sort((a, b) => b.n - a.n);
	if (list.length <= 2) return list.map((g) => ({ score: 80, text: 'Error in ' + g.text, at: g.at }));
	return [
		{
			score: 80,
			text: 'Errors in ' + plural(list.length, 'function') + ': ' + clip(list.map((g) => g.fn).join(', '), 80),
			at: Math.max(...list.map((g) => g.at)),
		},
	];
}

const ISSUE = /^(\S+): (?:new )?(PR )?#(\d+) /;
const NEW = /^(\S+): new (PR|issue) #(\d+) /;

// "repo: PR #12 merged: Title (login)" -> "Title".
function titleOf(text) {
	const t = text.slice(text.indexOf(' merged: ') + 9);
	return t.endsWith(')') && t.includes(' (') ? t.slice(0, t.lastIndexOf(' (')) : t;
}

/** Merged PRs, then issues closed and opened. */
function githubLines(rows) {
	const merged = new Map();
	const closed = new Map();
	const opened = new Map();
	rows.forEach((r) => {
		const fresh = NEW.exec(r.text);
		if (fresh) return void opened.set(fresh[1] + fresh[3], r);
		const m = ISSUE.exec(r.text);
		if (!m) return;
		if (m[2] && /#\d+ merged/.test(r.text)) merged.set(m[1] + m[3], Object.assign({ n: m[3] }, r));
		else if (!m[2] && /#\d+ closed/.test(r.text)) closed.set(m[1] + m[3], Object.assign({ n: m[3] }, r));
	});
	const at = (map) => Math.max(...Array.from(map.values(), (r) => ms(r.at)));
	const out = [];
	if (merged.size === 1) {
		const r = Array.from(merged.values())[0];
		out.push({
			score: 55,
			text: 'Merged #' + r.n + ': ' + titleOf(r.text),
			at: at(merged),
		});
	} else if (merged.size)
		out.push({
			score: 55,
			text: merged.size + ' PRs merged: ' + clip(Array.from(merged.values(), (r) => '#' + r.n).join(', '), 80),
			at: at(merged),
		});
	if (closed.size) out.push({ score: 35, text: plural(closed.size, 'issue') + ' closed', at: at(closed) });
	if (opened.size)
		out.push({ score: 25, text: plural(opened.size, 'new issue or PR', 'new issues and PRs'), at: at(opened) });
	return out;
}

/** What Jarvis did on its own: failures by name, the rest as a count. */
function actionLines(rows) {
	const failed = rows.filter((r) => r.level === 'error');
	const done = rows.filter((r) => r.level === 'info' && / done( \(auto\))?(:| ·|$)/.test(r.text));
	const newest = (list) => Math.max(...list.map((r) => ms(r.at)));
	const out = [];
	if (failed.length)
		out.push({
			score: 75,
			text:
				(failed.length > 1 ? failed.length + ' Jarvis actions failed, one: ' : 'Jarvis action failed: ') +
				failed[0].text,
			at: newest(failed),
		});
	if (done.length)
		out.push({
			score: 45,
			text:
				'Jarvis did ' +
				plural(done.length, 'action') +
				': ' +
				Array.from(new Set(done.map((r) => r.text.split(' ')[0].replace(/-/g, ' ')))).join(', '),
			at: newest(done),
		});
	return out;
}

/** Everything since the last recap as ranked lines [{ score, text, at }], the most relevant first. */
function events({ pushes, logs }) {
	const rows = (logs || []).filter((r) => r && r.text);
	const from = (...sources) => rows.filter((r) => sources.includes(r.source));
	return [
		...pushLines(pushes || []),
		...runLines(from('actions')),
		...errorLines(from('function', 'gemini').filter((r) => r.level === 'error')),
		...actionLines(from('jarvis', 'countdown')),
		...githubLines(from('github')),
	]
		.map((e) => Object.assign(e, { text: clip(e.text, 120) }))
		.sort((a, b) => b.score - a.score || b.at - a.at);
}

/** The push, or null when nothing in it is worth a notification. overnight: the lines cover the night, not the hour. */
function message(list, { now, quiet, overnight }) {
	if (!list.length || list[0].score < FLOOR) return null;
	const lines = list.slice(0, MAX_LINES).map((e) => e.text);
	return {
		kind: 'hourly',
		title: (overnight ? 'Overnight' : 'Last hour') + ': ' + plural(lines.length, 'thing') + ' to know',
		body: lines[0],
		lines,
		tab: 'overview',
		tag: 'jarvis-hourly',
		ref: 'hourly:' + new Date(hourOf(now)).toISOString().slice(0, 13),
		quiet: !!quiet,
		actions: [
			{ act: 'open', label: 'Open Jarvis', tab: 'overview' },
			{ act: 'open', label: 'See all events', tab: 'products:console' },
		],
	};
}

async function readSince(db, since) {
	const [pushes, logs] = await Promise.all([
		db.collection('jarvis_pushes').where('at', '>=', new Date(since).toISOString()).limit(300).get(),
		// By when it was written: the poller's lines can land minutes after the event, past the recap they belong to.
		db.collection('jarvis_log').where('addedAt', '>=', new Date(since)).orderBy('addedAt', 'desc').limit(READ).get(),
	]);
	return { pushes: pushes.docs.map((d) => d.data()), logs: logs.docs.map((d) => d.data()) };
}

/** deps: { db, now, wanted() -> true when a phone keeps the kind on, send(msg) -> { sent } }. Returns the job's note. */
async function run({ db, now, wanted, send }) {
	const kept = await activity(db, now).catch((error) => {
		console.error('Jarvis activity failed:', error);
		return null;
	});
	const note = kept ? '' : '; activity failed';
	if (!(await wanted())) return 'no phone keeps the hourly recap on' + note;
	const ref = db.collection('jarvis_watch').doc('hourly');
	// Claimed before sending, so a second start in the same hour never sends twice.
	const last = await db.runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		const at = Date.parse(((snap && snap.exists && snap.data()) || {}).lastAt) || 0;
		if (now - at < HOUR / 2) return null;
		tx.set(ref, { lastAt: new Date(now).toISOString() });
		return at;
	});
	if (last === null) return 'already ran this hour' + note;
	// A missed run is caught up, two hours back at most.
	const since = Math.max(last || now - HOUR, now - 2 * HOUR);
	const night = isNight(now);
	const start = nightStart(now);
	const overnight = (night || bogotaHour(now) === NIGHT_TO) && start < since;
	const read = await readSince(db, overnight ? start : since);
	const recent = (rows) => rows.filter((r) => ms(r.addedAt || r.at) >= since);
	const fresh = events({ pushes: recent(read.pushes), logs: recent(read.logs) });
	if (!message(fresh, { now })) return 'nothing worth a recap' + note;
	const msg = message(events(read), { now, quiet: night, overnight });
	const out = await send(msg);
	return msg.lines.length + ' lines to ' + plural(out.sent, 'phone') + (night ? ', silent' : '') + note;
}

// What the activity chart counts: the console without its debug lines, board moves and functions' routine lines.
const counts = (r) =>
	r.level === 'error' || r.level === 'warn' || (r.level === 'info' && !['function', 'board'].includes(r.source));

/** Events and errors per hour, [{ at, n, errors }], oldest first, the open hour last. */
async function activity(db, now) {
	const ref = db.collection('jarvis_cache').doc('activity');
	const open = hourOf(now);
	const first = open - (HOURS - 1) * HOUR;
	const snap = await ref.get();
	const saved = JSON.parse(((snap.exists && snap.data()) || {}).json || '[]');
	const have = new Map(saved.map((h) => [Date.parse(h.at), h]));
	const all = Array.from({ length: HOURS }, (_, i) => first + i * HOUR);
	// The poller writes GitHub and Cloud Logging lines minutes late, so the hour just closed is read once more.
	const missing = all.filter((t) => t >= open - HOUR || !have.has(t));
	const from = Math.min(...missing);
	const rows = await db
		.collection('jarvis_log')
		.where('at', '>=', new Date(from))
		.orderBy('at', 'desc')
		.select('at', 'level', 'source')
		.limit(from >= open - HOUR ? 2 * READ : 10 * READ)
		.get();
	missing.forEach((t) => have.set(t, { at: new Date(t).toISOString(), n: 0, errors: 0 }));
	rows.docs.forEach((d) => {
		const r = d.data();
		const h = have.get(hourOf(ms(r.at)));
		if (!h || !missing.includes(hourOf(ms(r.at))) || !counts(r)) return;
		h.n += 1;
		if (r.level === 'error') h.errors += 1;
	});
	const hours = all.map((t) => have.get(t));
	const closed = JSON.stringify(hours.filter((h) => Date.parse(h.at) < open - HOUR));
	if (closed !== JSON.stringify(saved)) await ref.set({ json: closed, at: new Date(now).toISOString() });
	return { hours };
}

module.exports = { FLOOR, MAX_LINES, isNight, nightStart, events, message, run, activity };
