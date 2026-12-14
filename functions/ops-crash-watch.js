'use strict';
/*
 * Hourly crash watch (#5275 / #5277): catches scheduled jobs that died mid-run
 * (OOM / timeout) before track() could release the lease. Independent of jarvisWatch
 * so a dead hourly watch cannot hide itself.
 *
 * Lease path (#5277): status === 'running' && leaseExpiresAt < now - grace.
 * Legacy path: startedAt without a newer endedAt past crashAfterMs.
 *
 * run({ runs, now, jobs, crashAfterMs }) -> { crashed: [{ job, why, runId, fencingToken, fingerprint }], note }
 */

const crypto = require('node:crypto');
const DEFAULT_CRASH_AFTER = 45 * 60000;

function crashFingerprint(job, runId, fencingToken) {
	const basis = ['crash', job, runId || '', fencingToken == null ? '' : fencingToken].join(':');
	return crypto.createHash('sha256').update(basis).digest('hex').slice(0, 32);
}

function leaseExpired(run, now) {
	if (!run || run.status !== 'running') return false;
	const exp = Date.parse(run.leaseExpiresAt || '') || 0;
	return exp > 0 && exp < now;
}

function legacyCrashed(run, now, crashAfterMs) {
	if (!run || !run.startedAt) return false;
	// Prefer lease path when fields exist.
	if (run.leaseExpiresAt && run.status) return false;
	const started = Date.parse(run.startedAt);
	if (!Number.isFinite(started) || now - started <= crashAfterMs) return false;
	return !run.endedAt || run.startedAt > run.endedAt;
}

function crashedOf(runs, now, { jobs, crashAfterMs = DEFAULT_CRASH_AFTER } = {}) {
	const list = Array.isArray(jobs) ? jobs : Object.keys(runs || {});
	const out = [];
	for (const job of list) {
		const run = (runs || {})[job];
		if (!run) continue;

		if (leaseExpired(run, now)) {
			const exp = run.leaseExpiresAt;
			// Grace: only flag once the lease has been dead at least crashAfterMs
			// after start, or immediately if start itself is older than crashAfterMs.
			const started = Date.parse(run.startedAt) || 0;
			if (started && now - started <= crashAfterMs) continue;
			const runId = run.runId || '';
			const fencingToken = run.fencingToken;
			out.push({
				job,
				runId,
				fencingToken,
				fingerprint: crashFingerprint(job, runId, fencingToken),
				why:
					'lease expired ' +
					exp +
					' with status=running (OOM, timeout, or kill before release); last note: ' +
					String(run.note || run.error || '').slice(0, 120),
			});
			continue;
		}

		if (legacyCrashed(run, now, crashAfterMs)) {
			const runId = run.runId || '';
			const fencingToken = run.fencingToken;
			out.push({
				job,
				runId,
				fencingToken,
				fingerprint: crashFingerprint(job, runId || run.startedAt, fencingToken),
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

module.exports = { crashedOf, run, DEFAULT_CRASH_AFTER, crashFingerprint, leaseExpired, legacyCrashed };
