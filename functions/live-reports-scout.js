'use strict';
/* Live Reports scout (#4723): watches the public index, state.since, and auto-live-reports CI,
   then dispatches cards_only / social_only / full catch-up when the pipeline is quiet or stuck.
   Learns privately via scout-learn. Never edits the arsenal. */

const batch = require('./live-reports-batch');
const Learn = require('./scout-learn');

const REPO = 'kaanmuar/kaanmuar.github.io';
const WORKFLOW = 'auto-live-reports.yml';
const LIVE_INDEX = 'https://carlosandmunoz.com/assets/live-reports/index.json';
const STATE_PATH = '/repos/' + REPO + '/contents/scripts/auto-live-reports.state.json?ref=main';

async function readJson(fetchImpl, url, { timeoutMs = 15000 } = {}) {
	const res = await fetchImpl(url, {
		headers: { Accept: 'application/json', 'User-Agent': 'qa-lab-live-reports-scout' },
		signal: AbortSignal.timeout(timeoutMs),
	});
	if (!res.ok) throw new Error(url + ' answered ' + res.status);
	return res.json();
}

async function readState(githubGet) {
	try {
		const file = await githubGet(STATE_PATH);
		return JSON.parse(Buffer.from(file.content || '', 'base64').toString('utf8'));
	} catch (error) {
		return {};
	}
}

async function gather({ fetchImpl, githubGet, now }) {
	const today = new Date(now).toISOString().slice(0, 10);
	const [index, state, runsToday, recent] = await Promise.all([
		readJson(fetchImpl, LIVE_INDEX).catch((error) => ({ _error: String(error.message || error) })),
		readState(githubGet),
		githubGet('/repos/' + REPO + '/actions/workflows/' + WORKFLOW + '/runs?per_page=20&created=%3E%3D' + today),
		githubGet('/repos/' + REPO + '/actions/workflows/' + WORKFLOW + '/runs?per_page=10'),
	]);
	let commits = [];
	try {
		commits = await Promise.resolve(
			githubGet('/repos/' + REPO + '/commits?sha=main&per_page=100&since=' + today + 'T00:00:00Z')
		);
	} catch (error) {
		commits = [];
	}
	const hasCardsToday = (commits || []).some(
		(c) => c.commit && c.commit.message && c.commit.message.includes('(auto-' + today + ')')
	);
	const underway = ((runsToday && runsToday.workflow_runs) || []).filter((run) => run.status !== 'completed');
	return {
		index: index && !index._error ? index : null,
		indexError: index && index._error,
		state,
		runs: (recent && recent.workflow_runs) || [],
		hasCardsToday,
		underway,
		today,
	};
}

function learnSlice(verdict, acted) {
	const f = verdict.facts || {};
	const lessons = [];
	const exceptions = [];
	const odds = [];
	if (verdict.action === 'cards_only') {
		lessons.push(
			'Two cancelled/timed_out Live Reports runs → cards_only so cards + state.since still commit (#4444/#4723).'
		);
	}
	if (verdict.action === 'social_only') {
		lessons.push('Cards on main with socialPending → social_only without re-ingest (#4457/#4723).');
	}
	if (verdict.action === 'catch_up' || verdict.action === 'full') {
		lessons.push(
			'Morning ensure must live under functions/ (never require scripts/); scout re-dispatches when index/since go quiet (#4723).'
		);
	}
	if (!verdict.ok) {
		exceptions.push({
			id: 'live-reports:' + (verdict.action || 'stuck'),
			note: (verdict.problems || []).join('; ') || verdict.why,
		});
	}
	if (Number.isFinite(f.count)) {
		odds.push({
			id: 'live-reports-count',
			label: 'Public Live Reports count',
			value: f.count,
			note: 'generatedAt ' + (f.generatedAt || '?') + '; since lag ' + f.sinceLagHours + 'h',
		});
	}
	return {
		lessons,
		exceptions,
		odds,
		knowledge: [
			{
				id: 'live-reports-watch',
				note:
					'Watch index.json + auto-live-reports.state.json + workflow runs; act with cards_only / social_only / full. Last: ' +
					(acted || 'none') +
					' — ' +
					verdict.why,
			},
		],
		flags: !verdict.ok ? [{ id: 'live-reports-unhealthy', note: verdict.why }] : [],
		acted: acted || null,
	};
}

/**
 * @param {{ token?: string, fetchImpl: Function, githubGet: Function, dispatch: Function, db?: object, now?: number, dry?: boolean }} opts
 */
async function run({ fetchImpl, githubGet, dispatch, db, now = Date.now(), dry = false } = {}) {
	if (!fetchImpl || !githubGet) throw new Error('live-reports-scout needs fetchImpl and githubGet');
	const snap = await gather({ fetchImpl, githubGet, now });
	const verdict = batch.diagnose({
		index: snap.index,
		state: snap.state,
		runs: snap.runs,
		hasCardsToday: snap.hasCardsToday,
		underway: snap.underway,
		now,
	});
	if (snap.indexError) verdict.problems.push('index fetch failed: ' + snap.indexError);

	let acted = null;
	const inputs = batch.dispatchInputs(verdict.action);
	// Scout only dispatches when something is wrong or today's batch never started (not on a healthy wait).
	const shouldAct =
		inputs &&
		(verdict.action === 'cards_only' ||
			verdict.action === 'social_only' ||
			verdict.action === 'catch_up' ||
			(verdict.action === 'full' && (!snap.hasCardsToday || !verdict.ok)));

	if (shouldAct && !dry && typeof dispatch === 'function') {
		await dispatch(inputs);
		acted = verdict.action;
	} else if (shouldAct && dry) {
		acted = 'dry:' + verdict.action;
	}

	const slice = Object.assign(learnSlice(verdict, acted), {
		count: verdict.facts && verdict.facts.count,
		since: verdict.facts && verdict.facts.since,
		why: verdict.why,
		ok: verdict.ok,
		acted,
		action: verdict.action,
	});
	if (db) {
		try {
			const learned = await Learn.learnDb(db, 'live-reports', slice, now);
			await Learn.publishAiProposals(db, learned && learned.slice, now).catch(() => null);
		} catch (error) {
			console.error('Live Reports scout learn failed:', error);
		}
	}

	const summary =
		(acted ? 'acted ' + acted : 'no dispatch') +
		' — ' +
		verdict.why +
		(Number.isFinite(verdict.facts.count) ? '; count ' + verdict.facts.count : '') +
		(verdict.facts.since ? '; since ' + verdict.facts.since : '');

	return {
		ok: verdict.ok,
		action: verdict.action,
		acted,
		why: verdict.why,
		problems: verdict.problems,
		facts: verdict.facts,
		summary,
		today: snap.today,
	};
}

module.exports = {
	LIVE_INDEX,
	WORKFLOW,
	gather,
	learnSlice,
	run,
	diagnose: batch.diagnose,
	dispatchInputs: batch.dispatchInputs,
};
