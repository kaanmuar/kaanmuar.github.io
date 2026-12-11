'use strict';

/**
 * Throttle anonymous JSON scraping of public review data (#4710).
 * Used for GET /review/open (no session) and GET /live-reports/index.json on reviewUrl.
 * Static copies on the Pages CDN still want an edge rate limit — see ticket note in reviewUrl handler.
 */
const crypto = require('crypto');

const COLLECTION = 'url_review_scrape_limits';
const DEFAULT_ANON_PER_HOUR = 90;

function hourKey(nowMs) {
	return new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString().slice(0, 13);
}

function truthy(value) {
	if (value === true || value === 1) return true;
	const text = String(value == null ? '' : value)
		.trim()
		.toLowerCase();
	return text === '1' || text === 'true' || text === 'yes' || text === 'on';
}

function disabled(env) {
	const e = env || process.env;
	if (Object.prototype.hasOwnProperty.call(e, 'URL_REVIEW_SCRAPE_GUARD') && !truthy(e.URL_REVIEW_SCRAPE_GUARD))
		return true;
	return false;
}

function capPerHour(env) {
	const raw = Number((env || process.env).URL_REVIEW_SCRAPE_ANON_PER_HOUR);
	if (!Number.isFinite(raw) || raw < 1) return DEFAULT_ANON_PER_HOUR;
	return Math.min(2000, Math.floor(raw));
}

function ipKey(ip) {
	const id = String(ip || 'unknown')
		.trim()
		.slice(0, 80);
	return crypto.createHash('sha256').update('scrape:' + id).digest('hex').slice(0, 40);
}

/** Pure rate state for one counter row. */
function rateState(row, nowMs, cap) {
	const key = hourKey(nowMs);
	if (!row || row.hourKey !== key) return { hourKey: key, count: 0, limited: false, cap };
	const count = Number(row.count) || 0;
	return { hourKey: key, count, limited: count >= cap, cap };
}

function throttleMessage(retryAfterSec) {
	return 'Too many anonymous report reads. Try again in ' + Math.max(1, retryAfterSec) + ' seconds or sign in.';
}

async function takeAnonRead(db, ip, options) {
	const nowMs = Number((options && options.now) || Date.now());
	const env = (options && options.env) || process.env;
	if (disabled(env)) return { ok: true, skipped: true };
	const cap = capPerHour(env);
	const id = ipKey(ip);
	if (!db || !id) return { ok: true, skipped: true };
	const ref = db.collection(COLLECTION).doc(id);
	const key = hourKey(nowMs);
	return db.runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		const prev = snap.exists ? snap.data() : {};
		let count = 0;
		if (prev.hourKey === key) count = Number(prev.count) || 0;
		if (count >= cap) {
			const retryAfterSec = Math.max(
				1,
				Math.ceil((Date.parse(key + ':59:59.999Z') + 1 - nowMs) / 1000)
			);
			return { ok: false, limited: true, code: 'scrape-throttle', retryAfterSec, cap, count };
		}
		count += 1;
		tx.set(
			ref,
			{
				hourKey: key,
				count,
				cap,
				kind: options && options.kind ? String(options.kind).slice(0, 40) : 'anon',
				updatedAt: new Date(nowMs).toISOString(),
				expireAt: new Date(Date.parse(key + 'T00:00:00.000Z') + 2 * 24 * 60 * 60 * 1000),
			},
			{ merge: true }
		);
		return { ok: true, count, cap, left: Math.max(0, cap - count) };
	});
}

function memoryStore(map = new Map()) {
	return {
		async take(ip, options) {
			const nowMs = Number((options && options.now) || Date.now());
			const env = (options && options.env) || process.env;
			if (disabled(env)) return { ok: true, skipped: true };
			const cap = capPerHour(env);
			const id = ipKey(ip);
			const key = hourKey(nowMs);
			const prev = map.get(id) || {};
			let count = prev.hourKey === key ? Number(prev.count) || 0 : 0;
			if (count >= cap) {
				return {
					ok: false,
					limited: true,
					code: 'scrape-throttle',
					retryAfterSec: 60,
					cap,
					count,
				};
			}
			count += 1;
			map.set(id, { hourKey: key, count, cap });
			return { ok: true, count, cap, left: cap - count };
		},
	};
}

module.exports = {
	COLLECTION,
	DEFAULT_ANON_PER_HOUR,
	capPerHour,
	rateState,
	throttleMessage,
	takeAnonRead,
	memoryStore,
	ipKey,
};