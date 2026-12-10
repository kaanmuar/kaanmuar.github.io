'use strict';

/* Thin wire: content-gap IndexNow after owner-verified review (#4886). Pattern from url-review-indexnow-wire.js. */

const captureBundle = require('./url-review-capture-bundle');
const gap = require('./url-review-indexnow-content-gap');

function cleanKey(value) {
	return String(value || '')
		.trim()
		.replace(/[^a-f0-9]/gi, '')
		.slice(0, 64);
}

function indexNowOpts(hooks) {
	const h = hooks || {};
	if (h.indexNowContentGap && typeof h.indexNowContentGap === 'object') return h.indexNowContentGap;
	if (h.indexNow && typeof h.indexNow === 'object') return h.indexNow;
	if (h.indexNow === true) return { enabled: true, key: h.indexNowKey };
	return h.indexNowKey ? { key: h.indexNowKey } : null;
}

/** True when env/hooks opt in, customer key present, and owner proof is on the ctx. */
function wireEligible(hooks, env, proof, report) {
	const h = hooks || {};
	if (h.softPreview === true || h.passive === true) return false;
	if (!gap.ownerProofGate(proof, report)) return false;
	const opts = indexNowOpts(h) || {};
	if (opts.enabled === false) return false;
	const key = cleanKey((opts && opts.key) || h.indexNowKey);
	if (!key) return false;
	if (opts.enabled === true) return gap.enabled({ env: env || process.env, enabled: true });
	return gap.enabled({ env: env || process.env });
}

/**
 * After a successful owner-verified review, optionally ping IndexNow for content-gap URLs.
 * @returns {Promise<object|null>} dispatcher result, or null when the gate is closed
 */
async function attachAfterReview(ctx) {
	const hooks = (ctx && ctx.hooks) || {};
	const env = (ctx && ctx.env) || process.env;
	const proof = ctx && ctx.proof;
	const report = (ctx && ctx.report) || {};
	if (!wireEligible(hooks, env, proof, report)) return null;
	const opts = indexNowOpts(hooks) || {};
	const key = cleanKey(opts.key || hooks.indexNowKey);
	const fetchFn = ctx.fetch || captureBundle.outboundFetch(globalThis.fetch) || globalThis.fetch;
	if (typeof fetchFn !== 'function') return null;
	const out = await gap.pingContentGap({
		env,
		enabled: true,
		fetch: fetchFn,
		assertPublic: ctx.assertPublic,
		origin: ctx.origin,
		key,
		report,
		proof,
		now: ctx.now,
	});
	if (ctx.note) {
		ctx.note(gap.logFor(out));
		if (out.urls && out.urls.length)
			ctx.note(
				'IndexNow content-gap URLs submitted: ' +
					out.urls.slice(0, 12).join(', ') +
					(out.urls.length > 12 ? '…' : '') +
					(out.capped ? ' (' + out.capped + ' capped).' : '.')
			);
	}
	return out;
}

module.exports = {
	wireEligible,
	attachAfterReview,
	logFor: gap.logFor,
	enabled: gap.enabled,
};