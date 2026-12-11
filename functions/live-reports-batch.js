'use strict';
/* Live Reports batch helpers shared by Cloud Functions and scripts (#4723 / #4444 / #4483).
   Keep this file under functions/ — Firebase only deploys that folder, so ensureLiveReportsBatch
   must never require('../scripts/…') (Cannot find module crashed the morning dispatch). */

// Recent auto-live-reports runs: two or more cancelled / timed_out means the render backlog is stuck
// and the next dispatch should be cards-only so cards + state.since still advance (#4444).
function needsCardsOnly(runs) {
	const recent = (runs || []).filter((run) => run && run.status === 'completed').slice(0, 4);
	const stuck = recent.filter((run) => run.conclusion === 'cancelled' || run.conclusion === 'timed_out');
	return stuck.length >= 2;
}

// Hours since state.since. Missing/invalid since → Infinity so catch-up still runs (#4483).
function sinceLagHours(state, now = Date.now()) {
	const t = Date.parse(state && state.since);
	if (!Number.isFinite(t)) return Infinity;
	return (now - t) / 36e5;
}

// After (auto-TODAY) lands, schedule/backup used to skip the rest of the UTC day even when
// more reviews arrived after state.since. Re-run cards when the cursor is older than lagHours.
// 2h (#5153): more same-day capped drains (~24 social/day) without raising SOCIAL_POSTS_PER_BATCH.
const SAME_DAY_CATCHUP_HOURS = 2;
function needsSameDayCatchUp(state, { lagHours = SAME_DAY_CATCHUP_HOURS, now = Date.now() } = {}) {
	if (state && state.socialPending && state.socialPending.count > 0) return false;
	return sinceLagHours(state, now) > lagHours;
}

// Public index / cursor age that means the pipeline is quiet too long (scout + system review).
const INDEX_STALE_HOURS = 36;
const SINCE_STALE_HOURS = 30;

function indexAgeHours(index, now = Date.now()) {
	const raw = index && (index.generatedAt || index.generated || index.updatedAt);
	// generatedAt is often a calendar day ("2026-12-04"); treat as UTC noon that day.
	const stamp = /^\d{4}-\d{2}-\d{2}$/.test(String(raw || '')) ? String(raw) + 'T12:00:00Z' : String(raw || '');
	const t = Date.parse(stamp);
	if (!Number.isFinite(t)) return Infinity;
	return (now - t) / 36e5;
}

/**
 * Decide what the Live Reports watchdog / scout should do.
 * @returns {{ ok: boolean, action: null|'wait'|'cards_only'|'social_only'|'full'|'catch_up', why: string, problems: string[], facts: object }}
 */
function diagnose({
	index,
	state,
	runs,
	hasCardsToday,
	underway,
	now = Date.now(),
	indexStaleHours = INDEX_STALE_HOURS,
	sinceStaleHours = SINCE_STALE_HOURS,
} = {}) {
	const problems = [];
	const facts = {
		count: index && Number(index.count),
		generatedAt: index && (index.generatedAt || index.generated || null),
		since: state && state.since,
		sinceLagHours: Math.round(sinceLagHours(state, now) * 10) / 10,
		indexAgeHours: Math.round(indexAgeHours(index, now) * 10) / 10,
		socialPending: !!(state && state.socialPending && state.socialPending.count > 0),
		hasCardsToday: !!hasCardsToday,
		underway: (underway || []).map((r) => ({ id: r.id, status: r.status, url: r.html_url || r.url || '' })),
		cardsOnly: needsCardsOnly(runs),
	};

	if (facts.underway.length) {
		return {
			ok: true,
			action: 'wait',
			why: 'a Live Reports run is already ' + facts.underway[0].status,
			problems,
			facts,
		};
	}

	if (facts.socialPending && hasCardsToday) {
		return {
			ok: true,
			action: 'social_only',
			why: 'cards on main but socialPending clips still wait (#4457)',
			problems,
			facts,
		};
	}

	if (hasCardsToday && needsSameDayCatchUp(state, { now })) {
		problems.push('state.since is ' + facts.sinceLagHours + 'h behind after auto-today landed');
		return {
			ok: false,
			action: 'catch_up',
			why: 'same-day catch-up: since lag > ' + SAME_DAY_CATCHUP_HOURS + 'h (#4483 / #5153)',
			problems,
			facts,
		};
	}

	if (hasCardsToday) {
		return {
			ok: true,
			action: null,
			why: 'batch auto-today is on main',
			problems,
			facts,
		};
	}

	if (facts.cardsOnly) {
		problems.push('two or more recent Live Reports runs cancelled or timed out');
		return {
			ok: false,
			action: 'cards_only',
			why: 'render backlog stuck before commit (#4444)',
			problems,
			facts,
		};
	}

	if (facts.indexAgeHours > indexStaleHours) {
		problems.push('public index generatedAt is ' + facts.indexAgeHours + 'h old (count ' + facts.count + ')');
	}
	if (facts.sinceLagHours > sinceStaleHours) {
		problems.push('state.since is ' + facts.sinceLagHours + 'h behind');
	}

	if (problems.length) {
		return {
			ok: false,
			action: 'full',
			why: 'Live Reports quiet too long; dispatch todays batch',
			problems,
			facts,
		};
	}

	return {
		ok: true,
		action: 'full',
		why: 'no auto-today on main yet; start the daily batch',
		problems,
		facts,
	};
}

function dispatchInputs(action) {
	if (action === 'social_only') return { social_only: 'true' };
	if (action === 'cards_only') return { backup: 'true', cards_only: 'true', social_only: 'false' };
	if (action === 'catch_up' || action === 'full') return { backup: 'true', cards_only: 'false', social_only: 'false' };
	return null;
}

module.exports = {
	needsCardsOnly,
	sinceLagHours,
	SAME_DAY_CATCHUP_HOURS,
	needsSameDayCatchUp,
	INDEX_STALE_HOURS,
	SINCE_STALE_HOURS,
	indexAgeHours,
	diagnose,
	dispatchInputs,
};
