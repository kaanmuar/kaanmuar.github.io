'use strict';

/* VERIFY→IndexNow telemetry for fix-diff verify loop (#5052 / #5028). Pure counters + product-event labels;
   server writes optional site_events rows. No host or URL in labels. */

const productEvents = require('./product-events.js');

const PATHS = ['desk', 'content_gap'];
const PHASES = ['enqueue', 'approve'];
const OUTCOMES = ['submitted', 'throttled', 'rejected', 'skipped_unchanged'];
const STATUS_BUCKETS = ['none', 'ok_2xx', 'throttled_429', 'client_422', 'client_4xx', 'server_5xx', 'other'];
const LATENCY_BUCKETS = ['unknown', 'lt_250ms', 'lt_1s', 'lt_5s', 'gte_5s'];

const EVENT_BY_OUTCOME = {
	submitted: 'fix_diff_verify_indexnow_submitted',
	throttled: 'fix_diff_verify_indexnow_throttled',
	rejected: 'fix_diff_verify_indexnow_rejected',
	skipped_unchanged: 'fix_diff_verify_indexnow_skipped_unchanged',
};

function emptyCounters() {
	return { submitted: 0, throttled: 0, rejected: 0, skipped_unchanged: 0 };
}

function latencyBucket(ms) {
	const n = Number(ms);
	if (!Number.isFinite(n) || n < 0) return 'unknown';
	if (n < 250) return 'lt_250ms';
	if (n < 1000) return 'lt_1s';
	if (n < 5000) return 'lt_5s';
	return 'gte_5s';
}

function statusBucket(status) {
	const s = Number(status);
	if (!Number.isFinite(s) || s === 0) return 'none';
	if (s >= 200 && s < 300) return 'ok_2xx';
	if (s === 429) return 'throttled_429';
	if (s === 422) return 'client_422';
	if (s >= 400 && s < 500) return 'client_4xx';
	if (s >= 500) return 'server_5xx';
	return 'other';
}

/** Map desk or customer IndexNow result to a counter outcome, or null when nothing to count. */
function classifyOutcome(ping) {
	if (!ping || typeof ping !== 'object') return null;
	if (ping.reason === 'deduped') return 'skipped_unchanged';
	if (ping.reason === 'rate-limited') return 'throttled';
	const status = Number(ping.indexnow);
	if (status === 429) return 'throttled';
	if (ping.ok && (status === 200 || status === 202)) return 'submitted';
	if (ping.attempted === false && !ping.reason) return null;
	if (ping.reason === 'disabled' || ping.reason === 'not-eligible' || ping.reason === 'no-key') return null;
	if (ping.reason === 'not-approved') return null;
	return 'rejected';
}

/** HTTP status for telemetry buckets (IndexNow body or key-verify precheck). */
function httpStatusForPing(ping) {
	if (!ping || typeof ping !== 'object') return null;
	if (ping.reason === 'key-verification-failed' && ping.key && ping.key.status != null) return ping.key.status;
	if (ping.indexnow != null) return ping.indexnow;
	return null;
}

function eventParams(path, phase, outcome, ping, latencyMs) {
	if (!PATHS.includes(path) || !PHASES.includes(phase) || !OUTCOMES.includes(outcome)) return null;
	return {
		path,
		phase,
		outcome,
		status_bucket: statusBucket(httpStatusForPing(ping)),
		latency_bucket: latencyBucket(latencyMs),
	};
}

function eventNameFor(outcome) {
	return EVENT_BY_OUTCOME[outcome] || null;
}

function labelFor(outcome, params) {
	const name = eventNameFor(outcome);
	if (!name || !params) return null;
	return productEvents.label(name, params);
}

/**
 * Build structured telemetry from verify-loop IndexNow paths (pure).
 * @returns {{ counters: object, rows: object[] }}
 */
function fromIndexNow(indexnow, phase, timings) {
	const counters = emptyCounters();
	const rows = [];
	if (!indexnow || !PHASES.includes(phase)) return { counters, rows };
	const when = timings || {};
	const specs = [
		{ path: 'desk', ping: indexnow.desk, latencyMs: when.deskMs },
		{ path: 'content_gap', ping: indexnow.contentGap, latencyMs: when.contentGapMs },
	];
	for (const spec of specs) {
		if (!spec.ping) continue;
		const outcome = classifyOutcome(spec.ping);
		if (!outcome) continue;
		counters[outcome] += 1;
		const params = eventParams(spec.path, phase, outcome, spec.ping, spec.latencyMs);
		const label = labelFor(outcome, params);
		const name = eventNameFor(outcome);
		rows.push({
			path: spec.path,
			phase,
			outcome,
			status_bucket: params && params.status_bucket,
			latency_bucket: params && params.latency_bucket,
			event: name,
			label,
			submitted: Number(spec.ping.submitted) || 0,
			indexnow: spec.ping.indexnow != null ? spec.ping.indexnow : null,
			reason: spec.ping.reason || '',
			retry_count: Number.isFinite(spec.ping.retry_count) ? spec.ping.retry_count : 0,
			backoff_exhausted: spec.ping.backoff_exhausted === true,
		});
	}
	return { counters, rows };
}

function telemetryDisabled(hooks) {
	const h = hooks || {};
	const opts = h.fixDiffVerify && typeof h.fixDiffVerify === 'object' ? h.fixDiffVerify : {};
	return opts.telemetry === false;
}

function createdAtStamp() {
	try {
		return require('firebase-admin/firestore').FieldValue.serverTimestamp();
	} catch (error) {
		return new Date();
	}
}

/** Persist product-shaped site_events rows (server-only). Never throws. */
async function writeSiteEvents(db, rows) {
	if (!db || typeof db.collection !== 'function' || !rows || !rows.length) return 0;
	const stamp = createdAtStamp();
	let written = 0;
	for (const row of rows) {
		if (!row || !row.event || !row.label) continue;
		try {
			await db.collection('site_events').add({
				site: 'review',
				kind: 'run',
				name: String(row.event).slice(0, 40),
				label: String(row.label).slice(0, 80),
				lang: 'en',
				referrerHost: '',
				product_event: row.event,
				source: 'fix_diff_verify',
				createdAt: stamp,
			});
			written += 1;
		} catch (error) {
			/* non-fatal */
		}
	}
	return written;
}

async function record(db, indexnow, phase, timings, hooks) {
	if (telemetryDisabled(hooks)) return null;
	const built = fromIndexNow(indexnow, phase, timings);
	if (!built.rows.length) return built;
	await writeSiteEvents(db, built.rows);
	return built;
}

module.exports = {
	PATHS,
	PHASES,
	OUTCOMES,
	STATUS_BUCKETS,
	LATENCY_BUCKETS,
	EVENT_BY_OUTCOME,
	eventNames: () => Object.values(EVENT_BY_OUTCOME),
	emptyCounters,
	latencyBucket,
	statusBucket,
	httpStatusForPing,
	classifyOutcome,
	fromIndexNow,
	record,
};