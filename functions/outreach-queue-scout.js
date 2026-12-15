'use strict';
/* Outreach queue scout (#5324 / #5293): watches url_review_sweep/outreach waiting depth and
   ICP segment/country mix. Learns privately. When empty, low, or company-skewed, GHA/CLI can
   run balanced refill (scripts/sweep-outreach.js refill) so the nightly sweep keeps ICP hosts. */

const Learn = require('./scout-learn');
const sweep = require('./url-review-sweep');

const ICP = new Set(['university', 'tvet', 'agency', 'startup']);
const LOW = 120;
const EMPTY = 40;
const DEFAULT_REFILL = 400;

function tally(map, key) {
	const k = String(key || '∅');
	map[k] = (map[k] || 0) + 1;
}

function topList(map, n) {
	return Object.keys(map || {})
		.map((label) => ({ label, value: map[label] }))
		.filter((r) => r.value > 0)
		.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
		.slice(0, n || 12);
}

function share(part, whole) {
	const w = Number(whole) || 0;
	return w > 0 ? Math.round((100 * (Number(part) || 0)) / w) : 0;
}

/**
 * @param {{ hosts?: Array<{host?:string,cc?:string,sector?:string}>, outreachAt?: number, reviewedToday?: number, now?: number }} input
 */
function diagnose(input) {
	const hosts = Array.isArray(input.hosts) ? input.hosts : [];
	const at = Math.min(Math.max(0, Number(input.outreachAt) || 0), hosts.length);
	const waiting = hosts.slice(at);
	const bySeg = {};
	const byCc = {};
	waiting.forEach((h) => {
		tally(bySeg, h && h.sector);
		tally(byCc, h && h.cc);
	});
	const icp = waiting.filter((h) => ICP.has(String((h && h.sector) || '').toLowerCase())).length;
	const company = Number(bySeg.company) || 0;
	const facts = {
		queued: hosts.length,
		swept: at,
		waiting: waiting.length,
		reviewedToday: Number(input.reviewedToday) || 0,
		perDay: sweep.OUTREACH_PER_DAY,
		icp,
		icpPct: share(icp, waiting.length),
		company,
		companyPct: share(company, waiting.length),
		topSegments: topList(bySeg, 8),
		topCountries: topList(byCc, 8),
	};

	const problems = [];
	let level = 'ok';
	if (waiting.length < EMPTY) {
		level = 'empty';
		problems.push(
			'Only ' +
				waiting.length +
				' hosts waiting (under ' +
				EMPTY +
				'); run balanced refill before the sweep burns the queue.'
		);
	} else if (waiting.length < LOW) {
		level = 'low';
		problems.push(waiting.length + ' waiting — under the ' + LOW + ' buffer (~3 weekly days).');
	}
	if (waiting.length >= 20 && facts.companyPct >= 50) {
		if (level === 'ok') level = 'skew';
		problems.push(
			facts.companyPct +
				'% of waiting are sector=company; ICP (university/tvet/agency/startup) is only ' +
				facts.icpPct +
				'%.'
		);
	} else if (waiting.length >= 20 && facts.icpPct < 40) {
		if (level === 'ok') level = 'skew';
		problems.push(
			'ICP share of waiting is ' +
				facts.icpPct +
				'% (want ≥40%); top: ' +
				facts.topSegments.map((r) => r.value + ' ' + r.label).join(', ')
		);
	}

	const why =
		waiting.length +
		' waiting · ICP ' +
		facts.icpPct +
		'% · company ' +
		facts.companyPct +
		'%' +
		(facts.topCountries[0] ? ' · top cc ' + facts.topCountries[0].label : '');

	return {
		ok: level === 'ok',
		level,
		why,
		problems,
		facts,
		needsRefill: ['empty', 'low', 'skew'].includes(level),
	};
}

async function readQueue(db) {
	const [list, state, lane] = await Promise.all(
		['outreach', 'state', 'lane'].map((id) => db.collection('url_review_sweep').doc(id).get())
	);
	const hosts = ((list.data() || {}).hosts || []).slice();
	const view = sweep.outreachView(state.data(), lane.data());
	const day = new Date().toISOString().slice(0, 10);
	const reviewedToday = Number(((view.days || {})[day] || {}).outreach || 0);
	return { hosts, outreachAt: view.outreachAt, reviewedToday };
}

/**
 * @param {{ db: object, now?: number, dry?: boolean, apply?: boolean, force?: boolean, refill?: Function, pushOwner?: Function, n?: number }} opts
 */
async function run(opts = {}) {
	const {
		db,
		now = Date.now(),
		dry = false,
		apply = false,
		force = false,
		refill,
		pushOwner,
		n = DEFAULT_REFILL,
	} = opts;
	if (!db) throw new Error('outreach-queue-scout needs db');
	const queue = await readQueue(db);
	const verdict = diagnose(Object.assign({}, queue, { now }));

	let acted = null;
	if (apply && typeof refill === 'function' && (verdict.needsRefill || force)) {
		if (dry) acted = 'dry:refill';
		else {
			const out = await refill({ n, front: true });
			if (out && out.skipped) acted = 'skipped:' + out.skipped;
			else
				acted =
					'refill +' +
					(out && Number.isFinite(out.added) ? out.added : '?') +
					(out && out.file ? ' (' + String(out.file).slice(0, 80) + ')' : '');
		}
	} else if (verdict.needsRefill && dry) {
		acted = 'dry:needs-refill';
	}

	if (verdict.needsRefill && typeof pushOwner === 'function' && !dry) {
		try {
			await pushOwner({
				title: 'Outreach queue: ' + verdict.level,
				body: verdict.why + (verdict.problems[0] ? ' — ' + verdict.problems[0] : ''),
				kind: 'outreach-queue',
			});
		} catch (error) {
			/* owner push is best-effort */
		}
	}

	const stats = Object.assign({}, verdict.facts, {
		level: verdict.level,
		ok: verdict.ok,
		why: verdict.why,
		needsRefill: verdict.needsRefill,
		acted,
		at: new Date(now).toISOString(),
	});

	if (db) {
		try {
			const learned = await Learn.learnDb(db, 'outreach-queue', stats, now);
			await Learn.publishAiProposals(db, learned && learned.slice, now).catch(() => null);
		} catch (error) {
			console.error('Outreach queue scout learn failed:', error);
		}
	}

	return {
		ok: verdict.ok,
		level: verdict.level,
		why: verdict.why,
		problems: verdict.problems,
		facts: verdict.facts,
		needsRefill: verdict.needsRefill,
		acted,
		stats,
		summary: verdict.level + ' — ' + verdict.why + (acted ? ' (' + acted + ')' : ''),
	};
}

module.exports = {
	ICP,
	LOW,
	EMPTY,
	DEFAULT_REFILL,
	diagnose,
	readQueue,
	run,
	tally,
	topList,
	share,
};
