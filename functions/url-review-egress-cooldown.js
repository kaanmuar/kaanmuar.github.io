'use strict';

/**
 * Per-host egress cooldown after a crawl completes (#4710). Slows amplify re-runs of the same target;
 * internal schedulers (sweep, watch, desk re-run, rescue) skip via source allowlist.
 */
const crypto = require('crypto');
const { registrable } = require('./url-review-suffix');

const COLLECTION = 'url_review_egress_cooldown';
const DEFAULT_COOLDOWN_MIN = 15;
const MAX_COOLDOWN_MIN = 24 * 60;

const SKIP_SOURCES = new Set([
	'sweep',
	'outreach',
	'jarvis',
	'watch',
	'past-rerun',
	'rerun',
	'rescue',
	'agency-ci',
	'rivals',
	'test',
]);

function truthy(value) {
	if (value === true || value === 1) return true;
	const text = String(value == null ? '' : value)
		.trim()
		.toLowerCase();
	return text === '1' || text === 'true' || text === 'yes' || text === 'on';
}

function cooldownDisabled(env) {
	const e = env || process.env;
	if (Object.prototype.hasOwnProperty.call(e, 'URL_REVIEW_EGRESS_COOLDOWN') && !truthy(e.URL_REVIEW_EGRESS_COOLDOWN))
		return true;
	return false;
}

function cooldownMs(env) {
	const raw = Number((env || process.env).URL_REVIEW_EGRESS_COOLDOWN_MINUTES);
	if (!Number.isFinite(raw)) return DEFAULT_COOLDOWN_MIN * 60 * 1000;
	const min = Math.max(0, Math.min(MAX_COOLDOWN_MIN, Math.floor(raw)));
	return min * 60 * 1000;
}

function safeHost(host) {
	return String(host || '')
		.trim()
		.toLowerCase()
		.replace(/^www\./, '')
		.replace(/[^a-z0-9.-]/g, '')
		.slice(0, 120);
}

function hostOfUrl(url) {
	try {
		const host = registrable(new URL(String(url || '')).hostname);
		return host ? safeHost(host) : '';
	} catch (_) {
		return '';
	}
}

function skipSource(source) {
	return SKIP_SOURCES.has(String(source || '').toLowerCase());
}

/** Pure: would this host still be in cooldown? */
function cooldownState(row, nowMs, ms) {
	const until = Date.parse((row && row.until) || '');
	if (!Number.isFinite(until) || until <= nowMs) {
		return { ok: true, blocked: false, until: '', retryAfterSec: 0 };
	}
	const retryAfterSec = Math.max(1, Math.ceil((until - nowMs) / 1000));
	return { ok: false, blocked: true, until: new Date(until).toISOString(), retryAfterSec };
}

function cooldownMessage(host, retryAfterSec) {
	const mins = Math.max(1, Math.ceil(retryAfterSec / 60));
	return (
		'A review of ' +
		host +
		' ran recently. Wait about ' +
		mins +
		(mins === 1 ? ' minute' : ' minutes') +
		' before starting another crawl of that site.'
	);
}

function docId(host) {
	const key = safeHost(host);
	if (!key) return '';
	return crypto.createHash('sha256').update('egress:' + key).digest('hex').slice(0, 40);
}

function markFields(host, reportId, nowMs, ms) {
	const untilMs = nowMs + ms;
	return {
		host: safeHost(host),
		until: new Date(untilMs).toISOString(),
		lastReportId: String(reportId || '')
			.replace(/[^a-f0-9]/g, '')
			.slice(0, 32),
		updatedAt: new Date(nowMs).toISOString(),
		expireAt: new Date(untilMs + 7 * 24 * 60 * 60 * 1000),
	};
}

async function readCooldown(db, host) {
	if (!db || typeof db.collection !== 'function') return null;
	const id = docId(host);
	if (!id) return null;
	const snap = await db.collection(COLLECTION).doc(id).get();
	return snap.exists ? snap.data() : null;
}

async function assertCanCrawl(db, host, options) {
	const nowMs = Number((options && options.now) || Date.now());
	const env = (options && options.env) || process.env;
	if (cooldownDisabled(env)) return { ok: true, skipped: true };
	const key = safeHost(host);
	if (!key) return { ok: true, skipped: true };
	const ms = cooldownMs(env);
	if (!ms) return { ok: true, skipped: true };
	const row = await readCooldown(db, key);
	const state = cooldownState(row, nowMs, ms);
	if (state.ok) return { ok: true, host: key };
	return {
		ok: false,
		host: key,
		code: 'egress-cooldown',
		retryAfterSec: state.retryAfterSec,
		until: state.until,
		message: cooldownMessage(key, state.retryAfterSec),
	};
}

async function markCrawled(db, host, reportId, options) {
	const nowMs = Number((options && options.now) || Date.now());
	const env = (options && options.env) || process.env;
	if (cooldownDisabled(env)) return { ok: true, skipped: true };
	const key = safeHost(host);
	if (!key) return { ok: true, skipped: true };
	const ms = cooldownMs(env);
	if (!ms) return { ok: true, skipped: true };
	const id = docId(key);
	if (!id || !db || typeof db.collection !== 'function') return { ok: false };
	await db.collection(COLLECTION).doc(id).set(markFields(key, reportId, nowMs, ms), { merge: true });
	return { ok: true, host: key, until: new Date(nowMs + ms).toISOString() };
}

function memoryStore(map = new Map()) {
	return {
		async read(host) {
			return map.get(docId(host)) || null;
		},
		async assert(host, options) {
			const env = (options && options.env) || process.env;
			if (cooldownDisabled(env)) return { ok: true, skipped: true };
			const key = safeHost(host);
			const ms = cooldownMs(env);
			const row = map.get(docId(key));
			const state = cooldownState(row, Number(options && options.now) || Date.now(), ms);
			if (state.ok) return { ok: true, host: key };
			return {
				ok: false,
				host: key,
				code: 'egress-cooldown',
				retryAfterSec: state.retryAfterSec,
				message: cooldownMessage(key, state.retryAfterSec),
			};
		},
		async mark(host, reportId, options) {
			const nowMs = Number((options && options.now) || Date.now());
			const env = (options && options.env) || process.env;
			const key = safeHost(host);
			const ms = cooldownMs(env);
			const id = docId(key);
			if (!id || !key || !ms) return { ok: true };
			map.set(id, markFields(key, reportId, nowMs, ms));
			return { ok: true };
		},
	};
}

module.exports = {
	COLLECTION,
	DEFAULT_COOLDOWN_MIN,
	SKIP_SOURCES,
	cooldownMs,
	cooldownDisabled,
	safeHost,
	hostOfUrl,
	skipSource,
	cooldownState,
	cooldownMessage,
	markFields,
	assertCanCrawl,
	markCrawled,
	memoryStore,
};