'use strict';
/*
 * Hourly crash watch (#5275): catches scheduled jobs that wrote startedAt but never endedAt
 * (OOM / timeout kills the process before track()'s catch). Independent of jarvisWatch so a
 * dead hourly watch cannot hide itself.
 *
 * run({ runs, now, jobs, crashAfterMs }) -> { crashed: [{ job, why }], note }
 */

const DEFAULT_CRASH_AFTER = 45 * 60000;

function crashedOf(runs, now, { jobs, crashAfterMs = DEFAULT_CRASH_AFTER } = {}) {
	const list = Array.isArray(jobs) ? jobs : Object.keys(runs || {});
	const out = [];
	for (const job of list) {
		const run = (runs || {})[job];
		if (!run || !run.startedAt) continue;
		const started = Date.parse(run.startedAt);
		if (!Number.isFinite(started) || now - started <= crashAfterMs) continue;
		if (!run.endedAt || run.startedAt > run.endedAt) {
			out.push({
				job,
				why:
					'started ' +
					run.startedAt +
					' and never finished (OOM, timeout, or kill before ops_runs endedAt); last note: ' +
					String(run.note || run.error || '').slice(0, 120),
			});
		}
	}
	return out;
}

function run({ runs, now = Date.now(), jobs, crashAfterMs } = {}) {
	const crashed = crashedOf(runs, now, { jobs, crashAfterMs });
	const note = crashed.length
		? crashed.length + ' crashed job' + (crashed.length === 1 ? '' : 's') + ': ' + crashed.map((c) => c.job).join(', ')
		: 'no crashes';
	return { crashed, note };
}

module.exports = { crashedOf, run, DEFAULT_CRASH_AFTER };
