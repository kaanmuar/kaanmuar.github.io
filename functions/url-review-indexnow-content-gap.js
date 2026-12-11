'use strict';

/* IndexNow for content-gap matrix URLs after owner proof (#4886 / #4360). Reuses customer submit + key verify;
   off by default — URL_REVIEW_INDEXNOW_CONTENT_GAP=1 or hooks. Never pings without report.ownerProof.kind. */

const customer = require('./url-review-indexnow-customer');

const ENV_KEY = 'URL_REVIEW_INDEXNOW_CONTENT_GAP';
const DEFAULT_MAX_URLS = 10;

const clean = (error) =>
	String((error && error.message) || error || '')
		.replace(/\s+/g, ' ')
		.slice(0, 200);

function truthy(value) {
	if (value === true || value === 1) return true;
	const text = String(value == null ? '' : value)
		.trim()
		.toLowerCase();
	return text === '1' || text === 'true' || text === 'yes' || text === 'on';
}

function normalizeOrigin(origin) {
	let out = String(origin || '').trim();
	while (out.length > 1 && out.endsWith('/')) out = out.slice(0, -1);
	return out;
}

function stripTrailingSlashes(path) {
	let out = String(path || '');
	while (out.length > 1 && out.endsWith('/')) out = out.slice(0, -1);
	return out;
}

function pathToUrl(origin, path) {
	const base = normalizeOrigin(origin);
	const rel = String(path || '/').trim() || '/';
	const joined = rel.startsWith('/') ? rel : '/' + rel;
	if (joined === '/') return base + '/';
	const trimmed = stripTrailingSlashes(joined);
	return base + (trimmed || '/');
}

function cleanKey(value) {
	return String(value || '')
		.trim()
		.replace(/[^a-f0-9]/gi, '')
		.slice(0, 64);
}

/** True when env or options opt in. Explicit false on options wins over env. */
function enabled(options) {
	const opts = options || {};
	if (opts.enabled === false) return false;
	if (opts.enabled === true || opts.force === true) return true;
	const env = opts.env || process.env;
	if (Object.prototype.hasOwnProperty.call(env, ENV_KEY) && !truthy(env[ENV_KEY])) return false;
	return truthy(env[ENV_KEY]);
}

function maxUrls(env) {
	const raw = Number((env || process.env).URL_REVIEW_INDEXNOW_CONTENT_GAP_MAX);
	return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_MAX_URLS;
}

function contentGapFromReport(report) {
	const r = report || {};
	if (r.contentGap && Array.isArray(r.contentGap.rows)) return r.contentGap;
	const insights = r.insights || {};
	if (insights.contentGap && Array.isArray(insights.contentGap.rows)) return insights.contentGap;
	const seo = insights.seo || {};
	if (seo.contentGap && Array.isArray(seo.contentGap.rows)) return seo.contentGap;
	return null;
}

function findingsFromReport(report) {
	const r = report || {};
	if (Array.isArray(r.findings)) return r.findings;
	const insights = r.insights || {};
	return Array.isArray(insights.findings) ? insights.findings : [];
}

/** Owner verified on this review (report.ownerProof or ctx proof). No ping without this. */
function ownerProofGate(proof, report) {
	const row =
		(proof && proof.kind && proof) ||
		(report && report.ownerProof && report.ownerProof.kind && report.ownerProof) ||
		null;
	return row && row.kind ? row : null;
}

/**
 * Build absolute URLs from content-gap rows and seo-content-gap finding paths (pure).
 * @returns {{ urls: string[], capped: number, skippedKeep: number }}
 */
function urlsFromContentGap(report, origin, cap) {
	const limit = Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : DEFAULT_MAX_URLS;
	const paths = [];
	const seen = new Set();
	let skippedKeep = 0;

	const gap = contentGapFromReport(report);
	if (gap && gap.rows) {
		gap.rows.forEach((row) => {
			if (!row || !row.path) return;
			if (row.action === 'keep') {
				skippedKeep += 1;
				return;
			}
			if (!seen.has(row.path)) {
				seen.add(row.path);
				paths.push(row.path);
			}
		});
	}

	if (!paths.length) {
		const finding = findingsFromReport(report).find((item) => item && item.key === 'seo-content-gap');
		const list = finding && Array.isArray(finding.pages) ? finding.pages : [];
		list.forEach((path) => {
			const p = String(path || '').trim();
			if (!p || seen.has(p)) return;
			seen.add(p);
			paths.push(p);
		});
	}

	const capped = Math.max(0, paths.length - limit);
	const urls = paths.slice(0, limit).map((path) => pathToUrl(origin, path));
	return { urls, capped, skippedKeep };
}

function logFor(out) {
	if (!out || !out.enabled) return 'IndexNow content-gap: skipped (opt-in off).';
	if (out.reason === 'no-owner-proof') return 'IndexNow content-gap: skipped (owner proof required).';
	if (out.reason === 'missing-fetch-origin-or-key') return 'IndexNow content-gap: skipped (no customer key on this run).';
	if (out.reason === 'no-urls') return 'IndexNow content-gap: no actionable content-gap URLs to send.';
	if (out.reason === 'key-verification-failed')
		return 'IndexNow content-gap: key file at ' + ((out.key && out.key.url) || 'the site root') + ' did not verify.';
	if (out.ok && (out.indexnow === 200 || out.indexnow === 202))
		return (
			'IndexNow content-gap: pinged ' +
			(out.submitted || 0) +
			' URL' +
			(out.submitted === 1 ? '' : 's') +
			' (HTTP ' +
			out.indexnow +
			').'
		);
	if (out.indexnow != null) return 'IndexNow content-gap failed: HTTP ' + out.indexnow + '.';
	if (out.error) return 'IndexNow content-gap failed: ' + out.error + '.';
	if (out.reason) return 'IndexNow content-gap: ' + String(out.reason).replace(/-/g, ' ') + '.';
	return 'IndexNow content-gap: finished.';
}

/**
 * Ping IndexNow for content-gap URLs when owner proof is present.
 * @returns {Promise<object>}
 */
async function pingContentGap(ctx) {
	const options = ctx || {};
	const env = options.env || process.env;
	const nowMs = Number.isFinite(options.now) ? options.now : Date.now();
	const out = {
		at: new Date(nowMs).toISOString(),
		enabled: enabled(options),
		submitted: 0,
		indexnow: null,
		ok: false,
	};
	if (!out.enabled) {
		out.reason = 'disabled';
		return out;
	}
	const proof = ownerProofGate(options.proof, options.report);
	if (!proof) {
		out.reason = 'no-owner-proof';
		return out;
	}
	out.ownerProof = { kind: proof.kind, host: proof.host || '', checked: proof.checked === true };
	const fetchFn = options.fetch || globalThis.fetch;
	const origin = normalizeOrigin(options.origin);
	const key = cleanKey(options.key);
	if (!fetchFn || !origin || !key) {
		out.reason = 'missing-fetch-origin-or-key';
		return out;
	}
	const built = urlsFromContentGap(options.report, origin, maxUrls(env));
	out.capped = built.capped;
	out.skippedKeep = built.skippedKeep;
	if (!built.urls.length) {
		out.reason = 'no-urls';
		return out;
	}
	const keyCheck = await customer.verifyIndexNowKey(fetchFn, origin, key, { assertPublic: options.assertPublic });
	out.key = { ok: keyCheck.ok, status: keyCheck.status, url: keyCheck.url, error: keyCheck.error };
	if (!keyCheck.ok) {
		out.reason = 'key-verification-failed';
		return out;
	}
	let host = '';
	try {
		host = new URL(origin).hostname;
	} catch (error) {
		out.reason = 'missing-fetch-origin-or-key';
		return out;
	}
	try {
		const ping = await customer.submitIndexNow(fetchFn, {
			host,
			key,
			origin,
			urlList: built.urls,
		});
		out.indexnow = ping.status;
		out.submitted = built.urls.length;
		out.ok = ping.ok;
		out.urls = built.urls;
	} catch (error) {
		out.ok = false;
		out.error = clean(error);
	}
	return out;
}

module.exports = {
	ENV_KEY,
	DEFAULT_MAX_URLS,
	enabled,
	maxUrls,
	ownerProofGate,
	contentGapFromReport,
	urlsFromContentGap,
	pathToUrl,
	logFor,
	pingContentGap,
};