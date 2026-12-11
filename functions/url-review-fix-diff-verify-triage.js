'use strict';

/* Ops triage for fix-diff VERIFY IndexNow telemetry (#5100). Pure aggregation + scrubbed alerts from
   site_events rows or verifyLoop.telemetry counters. No hosts, URLs, keys or tokens in summaries. */

const telemetry = require('./url-review-fix-diff-verify-telemetry.js');

const REDACTED = '[redacted]';
const ALERT_OUTCOMES = ['rejected', 'throttled', 'backoff_exhausted'];
const DEFAULT_THRESHOLD = 3;

const EVENT_TO_OUTCOME = {
	fix_diff_verify_indexnow_rejected: 'rejected',
	fix_diff_verify_indexnow_throttled: 'throttled',
	fix_diff_verify_indexnow_backoff_exhausted: 'backoff_exhausted',
};

const URL_LIKE = /\bhttps?:\/\/[^\s]{1,400}/gi;
const USERINFO = /(\b[a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/@?#]{1,512}@/gi;
const KEY_LIKE = /\b(?:sk|pk|rk|ghp|gho|xox[bpas]|AKIA)[A-Za-z0-9_-]{8,200}\b/g;
const QUERY_SECRET = /(?:^|[?&])(?:key|token|secret|pass(?:word)?|api_key)=[^&\s]{1,200}/gi;

function emptyAlertCounters() {
	return { rejected: 0, throttled: 0, backoff_exhausted: 0 };
}

function scrubLine(text) {
	return String(text == null ? '' : text)
		.replace(URL_LIKE, REDACTED)
		.replace(USERINFO, '$1' + REDACTED + '@')
		.replace(QUERY_SECRET, REDACTED)
		.replace(KEY_LIKE, REDACTED)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 220);
}

function thresholdOf(options) {
	const n = Number(options && options.threshold);
	return Number.isFinite(n) && n >= 1 ? Math.floor(n) : DEFAULT_THRESHOLD;
}

function mergeCounters(a, b) {
	const out = emptyAlertCounters();
	for (const key of ALERT_OUTCOMES) out[key] = (Number(a && a[key]) || 0) + (Number(b && b[key]) || 0);
	return out;
}

/** Sum scrubbed alert counters from fix_diff_verify site_events rows (product_event or name). */
function aggregateFromSiteEvents(rows) {
	const out = emptyAlertCounters();
	for (const row of rows || []) {
		if (!isVerifySiteEvent(row)) continue;
		const name = (row.product_event || row.name) || '';
		const outcome = EVENT_TO_OUTCOME[name];
		if (outcome) out[outcome] += 1;
	}
	return out;
}

/** Map verifyLoop.telemetry.counters (and optional backoff_exhausted) into alert counters. */
function aggregateFromTelemetryCounters(counters) {
	const out = emptyAlertCounters();
	if (!counters || typeof counters !== 'object') return out;
	for (const key of ALERT_OUTCOMES) out[key] = Number(counters[key]) || 0;
	return out;
}

/** Sum verifyLoop.telemetry on fix-diff pack rows. */
function aggregateFromPacks(packs) {
	let out = emptyAlertCounters();
	for (const pack of packs || []) {
		const loop = pack && pack.verifyLoop;
		const counters = loop && loop.telemetry && loop.telemetry.counters;
		out = mergeCounters(out, aggregateFromTelemetryCounters(counters));
	}
	return out;
}

function plural(n, one, many) {
	return n + ' ' + (n === 1 ? one : many);
}

function formatCounterLine(counters) {
	const parts = ALERT_OUTCOMES.filter((k) => (counters[k] || 0) > 0).map((k) => k.replace(/_/g, '-') + ' ' + counters[k]);
	return parts.length ? parts.join(', ') : 'no throttled, rejected, or backoff-exhausted IndexNow pings';
}

/** Decide warn/alert from aggregated counters and a small threshold. */
function evaluate(counters, options) {
	const th = thresholdOf(options);
	const counts = aggregateFromTelemetryCounters(counters);
	const hot = ALERT_OUTCOMES.filter((k) => counts[k] >= th);
	const totalHot = hot.reduce((sum, k) => sum + counts[k], 0);
	if (!hot.length) {
		return {
			alert: false,
			level: null,
			threshold: th,
			counters: counts,
			summary: scrubLine('Fix-diff VERIFY IndexNow: ' + formatCounterLine(counts) + ' (window).'),
			lines: [scrubLine(formatCounterLine(counts))],
			key: null,
		};
	}
	const level = totalHot >= th * 2 || counts.rejected >= th ? 'alert' : 'warn';
	const summary = scrubLine(
		'Fix-diff VERIFY IndexNow: ' +
			hot.map((k) => plural(counts[k], k.replace(/_/g, '-'), k.replace(/_/g, '-') + 's')).join(', ') +
			' at or above ' +
			th +
			' in the window — check desk IndexNow guardrails and verify telemetry.'
	);
	return {
		alert: true,
		level,
		threshold: th,
		counters: counts,
		summary,
		lines: hot.map((k) => scrubLine(k.replace(/_/g, '-') + ': ' + counts[k])),
		key: 'review:verify-indexnow:' + hot.sort().join('-'),
	};
}

function fromSiteEvents(rows, options) {
	return evaluate(aggregateFromSiteEvents(rows), options);
}

function fromTelemetryCounters(counters, options) {
	return evaluate(aggregateFromTelemetryCounters(counters), options);
}

function fromPacks(packs, options) {
	return evaluate(aggregateFromPacks(packs), options);
}

/** Desk-facing scrubbed one-liner for verifyLoop.telemetry on one pack. */
function packTelemetrySummary(loop, options) {
	const counters = loop && loop.telemetry && loop.telemetry.counters;
	if (!counters) return null;
	const verdict = evaluate(counters, Object.assign({ threshold: 1 }, options || {}));
	return {
		counters: verdict.counters,
		summary: scrubLine('IndexNow telemetry · ' + formatCounterLine(verdict.counters)),
		hot: verdict.alert,
	};
}

function isVerifySiteEvent(row) {
	if (!row || row.site !== 'review') return false;
	if (row.source && row.source !== 'fix_diff_verify') return false;
	const name = row.product_event || row.name || '';
	return row.source === 'fix_diff_verify' || Object.prototype.hasOwnProperty.call(EVENT_TO_OUTCOME, name);
}

module.exports = {
	REDACTED,
	ALERT_OUTCOMES,
	DEFAULT_THRESHOLD,
	EVENT_TO_OUTCOME,
	emptyAlertCounters,
	scrubLine,
	thresholdOf,
	aggregateFromSiteEvents,
	aggregateFromTelemetryCounters,
	aggregateFromPacks,
	evaluate,
	fromSiteEvents,
	fromTelemetryCounters,
	fromPacks,
	packTelemetrySummary,
	isVerifySiteEvent,
	eventNames: telemetry.eventNames,
};