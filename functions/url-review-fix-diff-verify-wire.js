'use strict';

/* Automated fix-diff verify loop (#5028 / epic #4360): optional re-capture (capture_bundle shape)
   after enqueue or approve, then IndexNow when eligible (desk path or URL_REVIEW_INDEXNOW_CONTENT_GAP).
   Off by default — URL_REVIEW_FIX_DIFF_VERIFY=1. */

const core = require('./url-review-core');
const fixDiffDesk = require('./url-review-fix-diff-desk');
const indexnowDesk = require('./url-review-indexnow-desk');
const indexnowCustomer = require('./url-review-indexnow-customer');
const verifyTelemetry = require('./url-review-fix-diff-verify-telemetry');

const ENV_KEY = 'URL_REVIEW_FIX_DIFF_VERIFY';
const CONTENT_GAP_ENV_KEY = 'URL_REVIEW_INDEXNOW_CONTENT_GAP';
const FETCH_MS = 30000;
const BUNDLE_VERSION = 1;

function truthy(value) {
	if (value === true || value === 1) return true;
	const text = String(value == null ? '' : value)
		.trim()
		.toLowerCase();
	return text === '1' || text === 'true' || text === 'yes' || text === 'on';
}

function verifyOpts(hooks) {
	const h = hooks || {};
	if (h.fixDiffVerify && typeof h.fixDiffVerify === 'object') return h.fixDiffVerify;
	if (h.fixDiffVerify === true) return { enabled: true };
	return null;
}

function wireEligible(hooks, env) {
	const h = hooks || {};
	if (h.softPreview === true || h.passive === true) return false;
	const opts = verifyOpts(h);
	if (opts && opts.enabled === false) return false;
	const runEnv = env || process.env;
	if (Object.prototype.hasOwnProperty.call(runEnv, ENV_KEY) && !truthy(runEnv[ENV_KEY])) return false;
	if (opts && opts.enabled === true) return true;
	return truthy(runEnv[ENV_KEY]);
}

function contentGapIndexNowEligible(env, hooks) {
	const opts = verifyOpts(hooks) || {};
	if (opts.indexNowContentGap === false) return false;
	const runEnv = env || process.env;
	if (Object.prototype.hasOwnProperty.call(runEnv, CONTENT_GAP_ENV_KEY) && !truthy(runEnv[CONTENT_GAP_ENV_KEY])) return false;
	if (opts.indexNowContentGap === true) return true;
	return truthy(runEnv[CONTENT_GAP_ENV_KEY]);
}

function cleanKey(value) {
	return String(value || '')
		.trim()
		.replace(/[^a-f0-9]/gi, '')
		.slice(0, 64);
}

function resolveKey(hooks, env, explicit) {
	const opts = verifyOpts(hooks) || {};
	return cleanKey(explicit || opts.indexNowKey || (hooks && hooks.indexNowKey) || (env && env.URL_REVIEW_INDEXNOW_VERIFY_KEY));
}

function emptyStorage() {
	return { cookies: [], local: [], session: [] };
}

/** Minimal capture_bundle JSON (dom-only) until full browser wire lands (#4984). */
function bundleFromPage(url, status, html, finalUrl) {
	return {
		version: BUNDLE_VERSION,
		dom: html != null && String(html).length ? { html: String(html), url: finalUrl || url } : null,
		har: null,
		storage: emptyStorage(),
		console: [],
		screenshots: [],
	};
}

function summarizeBundle(bundle) {
	const dom = bundle && bundle.dom;
	return {
		ok: !!(dom && dom.html && dom.html.length),
		domHtmlChars: dom && dom.html ? dom.html.length : 0,
		url: (dom && dom.url) || '',
	};
}

/** Persisted verifyLoop capture summaries: host + path only (no scheme, query, or fragment). */
function hostPathOnly(url) {
	const raw = String(url || '').trim();
	if (!raw) return '';
	try {
		const u = new URL(raw);
		return u.host + u.pathname;
	} catch (error) {
		return raw
			.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
			.split(/[?#]/)[0]
			.replace(/^\/\//, '');
	}
}

function persistCaptureSummaries(captures) {
	return (captures || []).map((row) => {
		const summary = row && row.summary ? row.summary : {};
		return Object.assign({}, summary, { url: hostPathOnly(summary.url) });
	});
}

async function fetchUrl(fetchFn, url) {
	if (typeof fetchFn !== 'function' || !url) return { ok: false, reason: 'no-fetch' };
	try {
		const res = await fetchFn(url, { signal: AbortSignal.timeout(FETCH_MS), redirect: 'follow' });
		const status = res.status || 0;
		const finalUrl = res.url || url;
		const ctype = String(res.headers && res.headers.get && res.headers.get('content-type')).toLowerCase();
		let body = '';
		if (status >= 200 && status < 300 && (!ctype || ctype.includes('text/html') || ctype.includes('text/plain'))) {
			body = await res.text();
		}
		return { ok: status >= 200 && status < 300, status, url: finalUrl, body };
	} catch (error) {
		return { ok: false, reason: 'fetch-error', error: String((error && error.message) || error).slice(0, 120) };
	}
}

/** Build crawl-shaped pages for customer IndexNow from capture results. */
function pagesFromCaptures(captures) {
	return (captures || []).map((row) => {
		const inspect = core.analyzeHtml(row.body || '', { 'content-type': 'text/html' }, row.url);
		return { url: row.url, status: row.status, inspect };
	});
}

async function capturePackUrls(pack, options) {
	const opts = options || {};
	const urls = indexnowDesk.urlsFromPack(pack, opts.urls);
	const fetchFn = opts.fetch || globalThis.fetch;
	const captures = [];
	for (const url of urls) {
		const hit = await fetchUrl(fetchFn, url);
		const bundle = bundleFromPage(url, hit.status, hit.body, hit.url);
		captures.push({
			url: hit.url || url,
			status: hit.status,
			body: hit.body || '',
			bundle,
			summary: summarizeBundle(bundle),
			ok: hit.ok && summarizeBundle(bundle).ok,
		});
	}
	const ok = captures.length > 0 && captures.some((row) => row.ok);
	return { ok, urls, captures };
}

async function maybeIndexNow(pack, captureOut, options) {
	const opts = options || {};
	const env = opts.env || process.env;
	const hooks = opts.hooks || {};
	const key = resolveKey(hooks, env, opts.key);
	const out = { attempted: false, desk: null, contentGap: null, reason: '' };
	if (!key) {
		out.reason = 'no-key';
		return out;
	}
	const fetchFn = opts.fetch || globalThis.fetch;
	const packRow = Object.assign({}, pack, { status: pack.status || 'pending' });
	out.timings = { deskMs: null, contentGapMs: null };

	if (packRow.status === 'approved' && indexnowDesk.enabled({ env, enabled: opts.indexNowDeskEnabled })) {
		out.attempted = true;
		const deskStart = Date.now();
		out.desk = await indexnowDesk.pingApprovedPack(packRow, {
			env,
			db: opts.db,
			fetch: fetchFn,
			nowMs: opts.nowMs,
			key,
			urls: captureOut && captureOut.urls,
			operator: opts.operator || 'verify-loop',
		});
		out.timings.deskMs = Date.now() - deskStart;
		if (out.desk && out.desk.ok) return out;
	}

	if (contentGapIndexNowEligible(env, hooks) && captureOut && captureOut.captures) {
		const host = String(pack.host || '')
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9.-]/g, '');
		const origin = host ? 'https://' + host : '';
		const pages = pagesFromCaptures(captureOut.captures);
		out.attempted = true;
		const gapStart = Date.now();
		out.contentGap = await indexnowCustomer.runCustomerIndexNow({
			env: Object.assign({}, env, { [indexnowCustomer.ENV_KEY]: '1' }),
			enabled: true,
			fetch: fetchFn,
			origin,
			key,
			pages,
			now: opts.nowMs,
		});
		out.timings.contentGapMs = Date.now() - gapStart;
	}
	if (!out.reason && !out.attempted) out.reason = 'not-eligible';
	return out;
}

function logFor(result) {
	if (!result || !result.enabled) return 'Fix-diff verify: skipped (opt-in off).';
	if (result.reason === 'no-packs') return 'Fix-diff verify: no packs to verify.';
	if (result.capture && !result.capture.ok) return 'Fix-diff verify: capture did not return HTML.';
	if (result.indexnow && result.indexnow.desk && result.indexnow.desk.ok)
		return 'Fix-diff verify: captured and IndexNow desk pinged (HTTP ' + result.indexnow.desk.indexnow + ').';
	if (result.indexnow && result.indexnow.contentGap && result.indexnow.contentGap.ok)
		return 'Fix-diff verify: captured and IndexNow content-gap pinged (HTTP ' + result.indexnow.contentGap.indexnow + ').';
	if (result.capture && result.capture.ok) return 'Fix-diff verify: capture saved.';
	return 'Fix-diff verify: finished.';
}

async function persistVerify(db, packId, phase, payload) {
	if (!db || !packId || typeof db.collection !== 'function') return;
	try {
		const at = new Date().toISOString();
		await db
			.collection(fixDiffDesk.COLLECTION)
			.doc(packId)
			.update({
				verifyLoop: Object.assign({ at, phase }, payload),
				updatedAt: at,
			});
	} catch (error) {
		/* non-fatal */
	}
}

/**
 * Re-capture pack URLs and optionally IndexNow for one desk row.
 * @returns {Promise<object|null>}
 */
async function runForPack(db, pack, options) {
	const opts = options || {};
	const env = opts.env || process.env;
	const hooks = opts.hooks || {};
	if (!wireEligible(hooks, env)) return null;
	if (!pack || !pack.id) return { enabled: true, reason: 'no-pack', ok: false };
	const phase = opts.phase || 'enqueue';
	const capture = await capturePackUrls(pack, opts);
	let indexnow = null;
	if (opts.indexNow !== false) {
		indexnow = await maybeIndexNow(pack, capture, Object.assign({}, opts, { db }));
	}
	let telemetry = null;
	if (indexnow) {
		telemetry = await verifyTelemetry.record(db, indexnow, phase, indexnow.timings, hooks);
	}
	const ok = capture.ok && (!indexnow || !indexnow.attempted || (indexnow.desk && indexnow.desk.ok) || (indexnow.contentGap && indexnow.contentGap.ok));
	const result = {
		enabled: true,
		phase,
		packId: pack.id,
		ok,
		capture,
		indexnow,
		telemetry,
	};
	await persistVerify(db, pack.id, phase, {
		capture: { ok: capture.ok, urls: capture.urls, summaries: persistCaptureSummaries(capture.captures) },
		indexnow: indexnow
			? {
					attempted: indexnow.attempted,
					desk: indexnow.desk ? { ok: indexnow.desk.ok, reason: indexnow.desk.reason, indexnow: indexnow.desk.indexnow } : null,
					contentGap: indexnow.contentGap
						? { ok: indexnow.contentGap.ok, reason: indexnow.contentGap.reason, indexnow: indexnow.contentGap.indexnow }
						: null,
				}
			: null,
		telemetry: telemetry ? { counters: telemetry.counters, rows: telemetry.rows } : null,
	});
	if (opts.note) opts.note(logFor(result));
	return result;
}

async function loadPack(db, id) {
	const ref = db.collection(fixDiffDesk.COLLECTION).doc(id);
	const snap = await ref.get();
	if (!snap.exists) return null;
	return fixDiffDesk.deskRow(id, snap.data());
}

/** After fix-diff enqueue succeeds — capture each new pack; IndexNow when content-gap or later approve. */
async function afterEnqueue(db, enqueueOut, options) {
	const opts = options || {};
	if (!enqueueOut || !enqueueOut.enqueued || !enqueueOut.enqueued.length) return null;
	if (!wireEligible(opts.hooks, opts.env || process.env)) return null;
	const results = [];
	for (const row of enqueueOut.enqueued) {
		const pack = await loadPack(db, row.id);
		if (!pack) continue;
		const one = await runForPack(db, pack, Object.assign({}, opts, { phase: 'enqueue' }));
		if (one) results.push(one);
	}
	return { enabled: true, results };
}

/** After desk approves a pack — capture again and fire IndexNow desk when enabled. */
async function afterApprove(db, pack, options) {
	const opts = options || {};
	if (!pack || pack.status !== 'approved') return null;
	return runForPack(db, pack, Object.assign({}, opts, { phase: 'approve', indexNow: true }));
}

module.exports = {
	ENV_KEY,
	CONTENT_GAP_ENV_KEY,
	BUNDLE_VERSION,
	wireEligible,
	contentGapIndexNowEligible,
	bundleFromPage,
	summarizeBundle,
	hostPathOnly,
	persistCaptureSummaries,
	capturePackUrls,
	maybeIndexNow,
	runForPack,
	afterEnqueue,
	afterApprove,
	logFor,
	verifyTelemetry,
};