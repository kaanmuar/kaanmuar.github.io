'use strict';
/*
 * Holiday boost scout (#5403). Campaigns keep sending on public holidays.
 * In the days before an upcoming holiday or dated outreach hook, the scout raises
 * the daily prospect target and grows that boost once per Bogotá day. Private learn
 * state lives in scout-learn; the plan is jarvis_settings/holiday-boost.
 */
const DATA = require('./country-dates.json');

const DAY = 86400000;
const LEAD = 14;
const BASE = 8;
const STEP = 4;
const CAP = 40;
const DOC = 'holiday-boost';

const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const utc = (s) => Date.parse(s + 'T00:00:00Z');
const addDays = (s, n) => iso(utc(s) + n * DAY);
const diffDays = (from, to) => Math.round((utc(to) - utc(from)) / DAY);

function bogotaDay(now) {
	return new Intl.DateTimeFormat('en-CA', {
		timeZone: 'America/Bogota',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	}).format(new Date(now || Date.now()));
}

/** Public holidays from the outreach tracker file: { CC: { YYYY-MM-DD: name } }. */
function upcomingFromFile(holidays, today, lead) {
	const span = lead || LEAD;
	const out = [];
	Object.keys(holidays || {}).forEach((cc) => {
		const days = holidays[cc] || {};
		Object.keys(days).forEach((date) => {
			const n = diffDays(today, date);
			if (n > 0 && n <= span) out.push({ cc, date, name: String(days[date] || 'Holiday'), kind: 'holiday', daysAway: n });
		});
	});
	return out.sort((a, b) => a.date.localeCompare(b.date) || a.cc.localeCompare(b.cc));
}

/** Calendar days already built by jarvis-calendar: holidays and dated hooks with a do. */
function upcomingFromDays(days, today, lead) {
	const span = lead || LEAD;
	return (days || [])
		.filter((d) => d && (d.kind === 'holiday' || d.do) && !d.weekend)
		.map((d) => Object.assign({}, d, { daysAway: diffDays(today, d.date) }))
		.filter((d) => d.daysAway > 0 && d.daysAway <= span)
		.map((d) => ({
			cc: d.all ? 'ALL' : (d.ccs || [])[0] || d.cc || '',
			ccs: d.ccs || [],
			date: d.date,
			name: d.name,
			kind: d.kind,
			daysAway: d.daysAway,
			action: d.action || '',
			do: d.do || (d.kind === 'holiday' ? 'campaign' : null),
		}));
}

function curatedUpcoming(today, lead) {
	const span = lead || LEAD;
	const year = Number(today.slice(0, 4));
	const out = [];
	(DATA.dates || []).forEach((e) => {
		if (!e || !e.do) return;
		const rule = e.dates && e.dates[year] ? e.dates[year] : e.rule;
		if (!rule || !/^\d{4}-\d{2}-\d{2}$/.test(rule) && !/^\d{2}-\d{2}$/.test(String(e.rule || ''))) return;
		const date = /^\d{4}-\d{2}-\d{2}$/.test(rule) ? rule : year + '-' + e.rule;
		const n = diffDays(today, date);
		if (n > 0 && n <= span) out.push({ cc: e.cc === 'ALL' ? 'ALL' : Array.isArray(e.cc) ? e.cc[0] : e.cc, date, name: e.name, kind: e.kind, daysAway: n, action: e.action || '', do: e.do });
	});
	return out;
}

/**
 * Grow the boost once per day while a date is inside the lead window.
 * Same-day reruns keep the extra already chosen. No upcoming date resets it.
 */
function latestDecision(state, today) {
	const row = ((state && state.asked) || []).find((q) => q && q.option && q.option !== 'later');
	if (!row) return '';
	if (row.option === 'reset' && today && bogotaDay(Date.parse(row.at) || Date.now()) !== today) return '';
	return String(row.option);
}

function grow(prior, today, upcoming, decision) {
	const list = Array.isArray(upcoming) ? upcoming : [];
	if (!list.length) return { day: today, streak: 0, extraProspects: 0, upcoming: [], lead: LEAD };
	if (decision === 'reset')
		return { day: today, streak: 0, extraProspects: 0, upcoming: list, lead: LEAD, decision };
	if (prior && prior.day === today && (Number(prior.extraProspects) > 0 || prior.decision === 'reset'))
		return {
			day: today,
			streak: Number(prior.streak) || 0,
			extraProspects: Math.min(CAP, Number(prior.extraProspects) || 0),
			upcoming: list,
			lead: LEAD,
			decision: prior.decision || decision || '',
		};
	if (decision === 'hold' && prior)
		return {
			day: today,
			streak: Number(prior.streak) || 0,
			extraProspects: Math.min(CAP, Number(prior.extraProspects) || 0),
			upcoming: list,
			lead: LEAD,
			decision,
		};
	const streak = (prior && prior.day && prior.day !== today ? Number(prior.streak) || 0 : 0) + 1;
	return {
		day: today,
		streak,
		extraProspects: Math.min(CAP, BASE + (streak - 1) * STEP),
		upcoming: list,
		lead: LEAD,
		decision: decision || 'keep-growing',
	};
}

function summary(plan) {
	const list = (plan && plan.upcoming) || [];
	if (!list.length) return 'No holiday in the next ' + LEAD + ' days. Prospect target stays at the daily base.';
	const first = list[0];
	const more = list.length > 1 ? ' and ' + (list.length - 1) + ' more' : '';
	return (
		'Boost before ' +
		first.name +
		' (' +
		first.date +
		', in ' +
		first.daysAway +
		' day' +
		(first.daysAway === 1 ? '' : 's') +
		')' +
		more +
		': +' +
		plan.extraProspects +
		' prospects today (day ' +
		plan.streak +
		'). Campaigns keep sending on the holiday.'
	);
}

async function readPlan(db) {
	if (!db) return null;
	const snap = await db.collection('jarvis_settings').doc(DOC).get().catch(() => null);
	return snap && snap.exists ? snap.data() : null;
}

async function savePlan(db, plan) {
	if (!db) return plan;
	await db.collection('jarvis_settings').doc(DOC).set(
		Object.assign({}, plan, {
			at: new Date().toISOString(),
			private: true,
			upcoming: (plan.upcoming || []).slice(0, 24),
		})
	);
	return plan;
}

async function run(ctx, input) {
	const today = (input && input.today) || bogotaDay(ctx && ctx.now);
	const upcoming = (input && input.upcoming) || upcomingFromDays(input && input.days, today, LEAD);
	const prior = (input && input.prior) || (ctx && ctx.db ? await readPlan(ctx.db) : null);
	let decision = (input && input.decision) || '';
	if (!decision && ctx && ctx.db) {
		const Learn = require('./scout-learn');
		const state = await Learn.loadDb(ctx.db, 'holidays').catch(() => null);
		decision = latestDecision(state, today);
	}
	const plan = grow(prior, today, upcoming, decision);
	plan.note = summary(plan);
	if (ctx && ctx.db && !(input && input.dry)) {
		await savePlan(ctx.db, plan);
		const Learn = require('./scout-learn');
		await Learn.learnDb(
			ctx.db,
			'holidays',
			{
				upcoming: plan.upcoming.length,
				extra: plan.extraProspects,
				streak: plan.streak,
				next: plan.upcoming[0] ? plan.upcoming[0].name : '',
				paused: 0,
			},
			ctx.now || Date.now()
		).catch(() => null);
	}
	return plan;
}

module.exports = {
	LEAD,
	BASE,
	STEP,
	CAP,
	DOC,
	bogotaDay,
	addDays,
	diffDays,
	upcomingFromFile,
	upcomingFromDays,
	curatedUpcoming,
	grow,
	latestDecision,
	summary,
	readPlan,
	savePlan,
	run,
};
