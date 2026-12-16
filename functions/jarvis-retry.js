'use strict';
/* Transient Google/Firestore quota errors (#5340): RESOURCE_EXHAUSTED (gRPC 8), HTTP 429, rate-limit text. */

const QUOTA = /quota|RESOURCE_EXHAUSTED|resource-exhausted|\b429\b|rate.?limit|throttl/i;
const WAITS_MS = [1000, 3000, 8000];

function text(error) {
	return String((error && error.message) || error || '');
}

function isQuota(error) {
	if (!error) return false;
	if (error.code === 8 || error.code === 'resource-exhausted') return true;
	const status = Number(error.status || error.statusCode);
	if (status === 429 || status === 503) return true;
	return QUOTA.test(text(error));
}

/** A short owner-facing line instead of raw gRPC codes. */
function friendly(error) {
	const raw = text(error).slice(0, 300);
	if (!isQuota(error)) return raw || 'Failed.';
	return (
		"A Google Cloud rate limit blocked this just now (quota). Wait a minute and try again." +
		(raw && QUOTA.test(raw) ? '' : ' ' + raw)
	).trim();
}

/** Runs [fn] again after short waits when Firestore or an API answers with a quota error. */
async function retryQuota(fn, opts) {
	const waits = (opts && opts.waits) || WAITS_MS;
	const sleep = (opts && opts.sleep) || ((ms) => new Promise((r) => setTimeout(r, ms)));
	let last = null;
	for (let i = 0; i <= waits.length; i++) {
		try {
			return await fn();
		} catch (error) {
			last = error;
			if (!isQuota(error) || i >= waits.length) throw error;
			await sleep(waits[i]);
		}
	}
	throw last;
}

module.exports = { QUOTA, isQuota, friendly, retryQuota, WAITS_MS };