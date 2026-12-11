'use strict';

/**
 * Blindar C+ (#4955): throttle full review starts on reviewUrl/reviewRun.
 * cloudfunctions.net is not behind the site CF zone, so this lives in-function.
 * API-token / MCP callers skip (same carve-out as Turnstile).
 */
const crypto = require('crypto');

const COLLECTION = 'url_review_run_limits';
const DEFAULT_BURST = 10;
const DEFAULT_BURST_MS = 60 * 1000;
const DEFAULT_HOUR = 60;

function truthy(value) {
	if (value === true || value === 1) return true;
	const text = String(value == null ? '' : value)
		.trim()
		.toLowerCase();
	return text === '1' || text === 'true' || text === 'yes' || text === 'on';
}

/** Off only when BLINDAR_REVIEW_RATE_LIMIT is explicitly 0/false. Empty / unset = on. */
function disabled(env) {
	const e = env || process.env;
	if (!Object.prototype.hasOwnProperty.call(e, 'BLINDAR_REVIEW_RATE_LIMIT')) return false;
	const raw = e.BLINDAR_REVIEW_RATE_LIMIT;
	if (raw === '' || raw == null) return false;
	return !truthy(raw);
}

function burstCap(env) {
	const raw = Number((env || process.env).BLINDAR_REVIEW_BURST);
	if (!Number.isFinite(raw) || raw < 1) return DEFAULT_BURST;
	return Math.min(100, Math.floor(raw));
}

function burstWindowMs(env) {
	const raw = Number((env || process.env).BLINDAR_REVIEW_BURST_MS);
	if (!Number.isFinite(raw) || raw < 1000) return DEFAULT_BURST_MS;
	return Math.min(10 * 60 * 1000, Math.floor(raw));
}

function hourCap(env) {
	const raw = Number((env || process.env).BLINDAR_REVIEW_HOUR);
	if (!Number.isFinite(raw) || raw < 1) return DEFAULT_HOUR;
	return Math.min(2000, Math.floor(raw));
}

function hourKey(nowMs) {
	return new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString().slice(0, 13);
}

function ipKey(ip) {
	const id = String(ip || 'unknown')
		.trim()
		.slice(0, 80);
	return crypto
		.createHash('sha256')
		.update('review-run:' + id)
		.digest('hex')
		.slice(0, 40);
}

function throttleMessage(retryAfterSec) {
	return 'Too many reviews from this network. Try again in ' + Math.max(1, retryAfterSec) + ' seconds.';
}

/** Pure counters for tests. */
function rateState(row, nowMs, opts) {
	const burst = (opts && opts.burst) || DEFAULT_BURST;
	const burstMs = (opts && opts.burstMs) || DEFAULT_BURST_MS;
	const hour = (opts && opts.hour) || DEFAULT_HOUR;
	const hk = hourKey(nowMs);
	const burstStart = Number(row && row.burstStart) || 0;
	const burstFresh = !burstStart || nowMs - burstStart >= burstMs;
	const burstCount = burstFresh ? 0 : Number(row && row.burstCount) || 0;
	const hourCount = row && row.hourKey === hk ? Number(row.hourCount) || 0 : 0;
	return {
		hourKey: hk,
		burstCount,
		burstStart: burstFresh ? nowMs : burstStart,
		hourCount,
		burstLimited: burstCount >= burst,
		hourLimited: hourCount >= hour,
		burst,
		hour,
		burstMs,
	};
}

async function takeReviewStart(db, ip, options) {
	const nowMs = Number((options && options.now) || Date.now());
	const env = (options && options.env) || process.env;
	if (options && options.skip) return { ok: true, skipped: true, reason: 'skip' };
	if (disabled(env)) return { ok: true, skipped: true, reason: 'disabled' };
	const burst = burstCap(env);
	const burstMs = burstWindowMs(env);
	const hour = hourCap(env);
	const id = ipKey(ip);
	if (!db || !id) return { ok: true, skipped: true, reason: 'no-db' };
	const ref = db.collection(COLLECTION).doc(id);
	const hk = hourKey(nowMs);

	return db.runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		const prev = snap.exists ? snap.data() || {} : {};
		const state = rateState(prev, nowMs, { burst, burstMs, hour });

		if (state.burstLimited) {
			const retryAfterSec = Math.max(1, Math.ceil((state.burstStart + burstMs - nowMs) / 1000));
			return {
				ok: false,
				limited: true,
				code: 'review-burst',
				retryAfterSec,
				burst,
				hour,
				count: state.burstCount,
			};
		}
		if (state.hourLimited) {
			const retryAfterSec = Math.max(1, Math.ceil((Date.parse(hk + ':59:59.999Z') + 1 - nowMs) / 1000));
			return {
				ok: false,
				limited: true,
				code: 'review-hour',
				retryAfterSec,
				burst,
				hour,
				count: state.hourCount,
			};
		}

		const nextBurst = state.burstCount + 1;
		const nextHour = state.hourCount + 1;
		tx.set(
			ref,
			{
				burstStart: state.burstStart,
				burstCount: nextBurst,
				hourKey: hk,
				hourCount: nextHour,
				updatedAt: new Date(nowMs).toISOString(),
				expireAt: new Date(Date.parse(hk + 'T00:00:00.000Z') + 2 * 24 * 60 * 60 * 1000),
			},
			{ merge: true }
		);
		return {
			ok: true,
			burstCount: nextBurst,
			hourCount: nextHour,
			burst,
			hour,
			leftBurst: Math.max(0, burst - nextBurst),
			leftHour: Math.max(0, hour - nextHour),
		};
	});
}

function memoryStore(map = new Map()) {
	return {
		async take(ip, options) {
			const nowMs = Number((options && options.now) || Date.now());
			const env = (options && options.env) || process.env;
			if (options && options.skip) return { ok: true, skipped: true, reason: 'skip' };
			if (disabled(env)) return { ok: true, skipped: true, reason: 'disabled' };
			const burst = burstCap(env);
			const burstMs = burstWindowMs(env);
			const hour = hourCap(env);
			const id = ipKey(ip);
			const prev = map.get(id) || {};
			const state = rateState(prev, nowMs, { burst, burstMs, hour });
			if (state.burstLimited) {
				return {
					ok: false,
					limited: true,
					code: 'review-burst',
					retryAfterSec: 60,
					burst,
					hour,
					count: state.burstCount,
				};
			}
			if (state.hourLimited) {
				return {
					ok: false,
					limited: true,
					code: 'review-hour',
					retryAfterSec: 60,
					burst,
					hour,
					count: state.hourCount,
				};
			}
			const next = {
				burstStart: state.burstStart,
				burstCount: state.burstCount + 1,
				hourKey: state.hourKey,
				hourCount: state.hourCount + 1,
			};
			map.set(id, next);
			return {
				ok: true,
				burstCount: next.burstCount,
				hourCount: next.hourCount,
				burst,
				hour,
				leftBurst: burst - next.burstCount,
				leftHour: hour - next.hourCount,
			};
		},
	};
}

module.exports = {
	COLLECTION,
	DEFAULT_BURST,
	DEFAULT_BURST_MS,
	DEFAULT_HOUR,
	disabled,
	burstCap,
	hourCap,
	rateState,
	throttleMessage,
	takeReviewStart,
	memoryStore,
	ipKey,
};
