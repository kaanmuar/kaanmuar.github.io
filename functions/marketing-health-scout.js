'use strict';
/*
 * Marketing health scout (#5352): watches Jarvis marketing_sync LinkedIn day lists and
 * live-report coverage signals. Learns privately via scout-learn. Never edits the arsenal.
 * Fix path: refill week*.csv with contact_name + linkedin.com/in/ (company /company/ URLs
 * need a personal scrape); LinkedIn day files write empty once the /in/ pool is exhausted.
 */
const Learn = require('./scout-learn');

const EMPTY_STREAK_ALERT = 3;
const LOW_POOL = 30;
const DOC = 'marketing_sync';

function num(v, max) {
	const n = Number(v);
	if (!Number.isFinite(n) || n < 0) return 0;
	return Math.min(max == null ? 1e9 : max, Math.floor(n));
}

/** Pure diagnose from a marketing_sync.linkedin slice (and optional outreach pipe). */
function diagnose(li, pipe, now) {
	const linkedin = li || {};
	const items = Array.isArray(linkedin.items) ? linkedin.items.length : 0;
	const sent = Array.isArray(linkedin.items) ? linkedin.items.filter((p) => p && p.sent).length : 0;
	const emptyStreak = num(linkedin.emptyStreak, 90);
	const left = num(linkedin.left, 5000);
	const companyUrls = num(linkedin.companyUrls, 5000);
	const date = String(linkedin.date || '').slice(0, 10);
	const lastNonEmpty = String(linkedin.lastNonEmpty || '').slice(0, 10);
	const why = String(linkedin.why || '').slice(0, 80);
	const queued = pipe && Number.isFinite(Number(pipe.queued)) ? Number(pipe.queued) : null;
	const withLive = pipe && Number.isFinite(Number(pipe.withLiveReport)) ? Number(pipe.withLiveReport) : null;
	const livePct = queued != null && withLive != null && queued > 0 ? Math.round((withLive / queued) * 100) : null;

	const problems = [];
	let level = 'ok';
	let ok = true;

	if (!date) {
		ok = false;
		level = 'missing';
		problems.push('No LinkedIn day file yet; outreach sync writes one each weekday from 07:00 Bogotá.');
	} else if (items === 0) {
		ok = false;
		if (left > 0) {
			level = 'settle';
			problems.push(
				"Today's list (" + date + ') is empty but ' + left + ' personal /in/ prospects still wait (CSV settle or lock).'
			);
		} else {
			level = emptyStreak >= EMPTY_STREAK_ALERT ? 'exhausted' : 'empty';
			problems.push(
				'LinkedIn pool exhausted' +
					(lastNonEmpty ? ' since ' + lastNonEmpty : '') +
					(emptyStreak ? ' · ' + emptyStreak + ' empty working-day files' : '') +
					(companyUrls ? ' · ' + companyUrls + ' company LinkedIn URLs, which cannot be invited' : '') +
					'.'
			);
		}
	}

	if (livePct !== null && livePct === 0 && queued > 0) {
		ok = false;
		if (level === 'ok') level = 'reports';
		problems.push('Live reports coverage is 0% (' + withLive + ' of ' + queued + ' queued).');
	}

	// Two working days of lists left: say so while there is still a list, not after it runs dry (#3572).
	if (level === 'ok' && items > 0 && linkedin.left != null && left < LOW_POOL) {
		ok = false;
		level = 'low';
		problems.push(
			'LinkedIn pool is running low: ' +
				left +
				' people left after ' +
				date +
				' (15 a day); the refill is not keeping up.'
		);
	}

	const playbook =
		items === 0 && left > 0
			? 'Wait for the next outreach sync once week*.csv mtimes settle (10 min under lock), or run linkedin-day.py once CSVs are quiet.'
			: 'The refill (qa-lab-outreach tools/linkedin_people.py, every 3 hours when under 60 wait) found nobody: read its "LinkedIn people" step, then run the Outreach action with mode people (#3572).';

	return {
		ok,
		level,
		why: problems[0] || (items ? items + ' on ' + date + ' · ' + sent + ' sent' : why || 'ok'),
		problems,
		playbook,
		facts: {
			date,
			items,
			sent,
			emptyStreak,
			left,
			companyUrls,
			lastNonEmpty,
			linkedinWhy: why,
			livePct,
			queued,
			withLiveReport: withLive,
			at: new Date(now || Date.now()).toISOString(),
		},
	};
}

function statsFrom(verdict) {
	const f = (verdict && verdict.facts) || {};
	return Object.assign({}, f, {
		ok: !!(verdict && verdict.ok),
		level: (verdict && verdict.level) || 'ok',
		why: (verdict && verdict.why) || '',
		playbook: (verdict && verdict.playbook) || '',
		problems: (verdict && verdict.problems) || [],
	});
}

/** Best-effort outreach pipeline from Jarvis cache (queued / withLiveReport). */
async function loadPipe(db) {
	if (!db) return null;
	for (const days of [7, 1, 30]) {
		try {
			const snap = await db
				.collection('jarvis_cache')
				.doc('outreach-' + days)
				.get();
			if (!snap.exists) continue;
			const raw = snap.data() || {};
			const data = raw.json ? JSON.parse(raw.json) : raw;
			const pipe = data && data.pipeline && data.pipeline.ok !== false ? data.pipeline : data.pipeline;
			if (pipe && (pipe.queued != null || pipe.withLiveReport != null))
				return { queued: pipe.queued, withLiveReport: pipe.withLiveReport };
		} catch (error) {
			/* cache miss / parse */
		}
	}
	return null;
}

/** Learn from a sync snapshot without a full scheduled run (called after marketing_sync write). */
async function reflect(db, linkedin, now, pipe) {
	if (!db) return null;
	const verdict = diagnose(linkedin, pipe, now);
	const stats = statsFrom(verdict);
	const learned = await Learn.learnDb(db, 'marketing-health', stats, now || Date.now());
	await Learn.publishAiProposals(db, learned && learned.slice, now || Date.now()).catch(() => null);
	return { verdict, learned: learned && learned.slice };
}

/**
 * @param {{ db: object, now?: number, dry?: boolean, linkedin?: object, pipe?: object }} opts
 */
async function run({ db, now = Date.now(), dry = false, linkedin: given, pipe: givenPipe } = {}) {
	if (!db) throw new Error('marketing-health-scout needs db');
	let linkedin = given || null;
	if (!linkedin) {
		const snap = await db.collection('jarvis_settings').doc(DOC).get();
		linkedin = snap.exists ? (snap.data() || {}).linkedin || null : null;
	}
	const pipe = givenPipe || (await loadPipe(db));
	const verdict = diagnose(linkedin, pipe, now);
	let acted = 'dry';
	if (!dry) {
		try {
			await reflect(db, linkedin, now, pipe);
			acted = 'learned';
		} catch (error) {
			acted = 'learn-failed: ' + String(error.message || error).slice(0, 80);
		}
	}

	const summary = (verdict.ok ? 'ok' : verdict.level) + ': ' + verdict.why + (acted ? ' · ' + acted : '');

	return {
		ok: verdict.ok,
		level: verdict.level,
		why: verdict.why,
		problems: verdict.problems,
		playbook: verdict.playbook,
		facts: verdict.facts,
		acted,
		summary,
	};
}

module.exports = {
	diagnose,
	reflect,
	run,
	loadPipe,
	EMPTY_STREAK_ALERT,
	DOC,
};
