'use strict';

/* Staging vs production head/meta parity (#5026 / epic #4695). Lightweight compare via analyzeHtml snapshots. */

function normRobots(meta, headerTag) {
	const bits = [meta, headerTag]
		.filter(Boolean)
		.join(',')
		.toLowerCase();
	return {
		noindex: /\bnoindex\b/.test(bits) || /(^|[\s,])none([\s,]|$)/.test(bits),
		raw: bits.slice(0, 200),
	};
}

function schemaTypeKeys(schema) {
	const items = (schema && schema.items) || [];
	const set = new Set();
	for (const row of items) {
		for (const type of row.types || []) {
			const key = String(type || '')
				.trim()
				.toLowerCase();
			if (key) set.add(key);
		}
	}
	return [...set].sort();
}

/** Compact snapshot for diffing two pages (staging vs production baseline). */
function snapshotFromInspect(inspect, status, url) {
	const seo = (inspect && inspect.seo) || {};
	const robots = normRobots(seo.robots || (inspect && inspect.signals && inspect.signals.robotsMeta ? 'set' : ''), seo.xRobots);
	const canonical = seo.canonicalAbs || '';
	return {
		url: String(url || '').slice(0, 400),
		status: Number(status) || 0,
		noindex: robots.noindex,
		robots: robots.raw,
		canonical,
		canonicalMissing: !canonical,
		schemaTypes: schemaTypeKeys(inspect && inspect.schema),
		title: inspect && inspect.title ? String(inspect.title).slice(0, 160) : '',
	};
}

const BASELINE_CREDENTIALS_MSG = 'Enter the production URL without embedded credentials.';
const BASELINE_INVALID_MSG = 'Enter a valid https production URL to compare.';

function pathnameWithoutTrailingSlash(pathname) {
	const path = pathname || '/';
	if (path === '/') return '/';
	return path.replace(/(?<!\/)\/+$/, '') || '/';
}

/**
 * Normalize optional production baseline URL for staging parity (#5026 / #5050).
 * @param {string} raw
 * @param {function} preformatUrl - url-review-core preformatUrl
 * @returns {{ ok: true, url: string } | { ok: false, message: string }}
 */
function resolveBaselineUrl(raw, preformatUrl) {
	const trimmed = String(raw || '').trim();
	if (!trimmed) return { ok: true, url: '' };
	const format = typeof preformatUrl === 'function' ? preformatUrl : null;
	if (!format) return { ok: false, message: BASELINE_INVALID_MSG };
	try {
		const parsed = format(trimmed);
		if (parsed.username || parsed.password) {
			return { ok: false, message: BASELINE_CREDENTIALS_MSG };
		}
		parsed.pathname = pathnameWithoutTrailingSlash(parsed.pathname);
		return { ok: true, url: parsed.toString() };
	} catch (error) {
		const msg = (error && error.message) || BASELINE_INVALID_MSG;
		if (/username and password/i.test(msg)) {
			return { ok: false, message: BASELINE_CREDENTIALS_MSG };
		}
		return { ok: false, message: msg };
	}
}

const REGRESSION_KINDS = {
	STATUS: 'status-shift',
	NOINDEX_GAIN: 'noindex-on-staging',
	NOINDEX_LOSS: 'noindex-on-baseline-only',
	CANONICAL_MISSING: 'canonical-missing-on-staging',
	CANONICAL_CHANGED: 'canonical-changed',
	SCHEMA: 'schema-types-shift',
};

function pushRegression(out, kind, detail, stagingVal, baselineVal) {
	out.push({ kind, detail, staging: stagingVal, baseline: baselineVal });
}

/** Diff two snapshots; returns { regressions, ok } where ok means no blocking regressions. */
function diffSnapshots(stagingSnap, baselineSnap) {
	const regressions = [];
	if (!stagingSnap || !baselineSnap) {
		return { regressions, ok: false, reason: 'missing-snapshot' };
	}
	if (stagingSnap.status >= 400 && baselineSnap.status > 0 && baselineSnap.status < 400) {
		pushRegression(
			regressions,
			REGRESSION_KINDS.STATUS,
			'Staging returned HTTP ' + stagingSnap.status + ' while the production baseline returned ' + baselineSnap.status + '.',
			stagingSnap.status,
			baselineSnap.status
		);
	} else if (stagingSnap.status > 0 && baselineSnap.status > 0 && stagingSnap.status !== baselineSnap.status) {
		pushRegression(
			regressions,
			REGRESSION_KINDS.STATUS,
			'HTTP status differs (staging ' + stagingSnap.status + ', production ' + baselineSnap.status + ').',
			stagingSnap.status,
			baselineSnap.status
		);
	}
	if (!stagingSnap.noindex && baselineSnap.noindex) {
		pushRegression(
			regressions,
			REGRESSION_KINDS.NOINDEX_GAIN,
			'Staging allows indexing but the production baseline carries noindex.',
			stagingSnap.robots || 'allow',
			baselineSnap.robots || 'noindex'
		);
	}
	if (stagingSnap.noindex && !baselineSnap.noindex) {
		pushRegression(
			regressions,
			REGRESSION_KINDS.NOINDEX_LOSS,
			'Staging is noindex but the production baseline is indexable.',
			stagingSnap.robots || 'noindex',
			baselineSnap.robots || 'allow'
		);
	}
	if (stagingSnap.canonicalMissing && !baselineSnap.canonicalMissing) {
		pushRegression(
			regressions,
			REGRESSION_KINDS.CANONICAL_MISSING,
			'Production has a canonical link; staging does not.',
			'',
			baselineSnap.canonical
		);
	}
	if (
		stagingSnap.canonical &&
		baselineSnap.canonical &&
		stagingSnap.canonical.replace(/\/$/, '') !== baselineSnap.canonical.replace(/\/$/, '')
	) {
		pushRegression(
			regressions,
			REGRESSION_KINDS.CANONICAL_CHANGED,
			'Canonical URL differs between staging and production.',
			stagingSnap.canonical,
			baselineSnap.canonical
		);
	}
	const sTypes = (stagingSnap.schemaTypes || []).join('|');
	const bTypes = (baselineSnap.schemaTypes || []).join('|');
	if (sTypes !== bTypes) {
		pushRegression(
			regressions,
			REGRESSION_KINDS.SCHEMA,
			'JSON-LD @type set differs between staging and production.',
			stagingSnap.schemaTypes,
			baselineSnap.schemaTypes
		);
	}
	return { regressions, ok: regressions.length === 0 };
}

/**
 * Fetch baseline (outside staging origin lock), inspect both sides, return summary for report.stagingParity.
 * @param {object} opts
 * @param {function} opts.inspectHtml - analyzeHtml(html, headers, url)
 * @param {function} opts.fetchBaseline - fetch production URL (must bypass staging lock)
 */
async function runParityCompare(opts) {
	const options = opts || {};
	const baselineUrl = String(options.baselineUrl || '').trim();
	if (!baselineUrl) return null;
	const inspectHtml = options.inspectHtml;
	const fetchBaseline = options.fetchBaseline;
	if (typeof inspectHtml !== 'function' || typeof fetchBaseline !== 'function') {
		return { baselineUrl, ok: false, error: 'misconfigured', regressions: [] };
	}
	const stagingSnap = snapshotFromInspect(options.stagingInspect, options.stagingStatus, options.stagingUrl);
	let baselineRes;
	try {
		baselineRes = await fetchBaseline(baselineUrl);
	} catch (error) {
		return {
			baselineUrl,
			ok: false,
			error: String((error && error.message) || error).slice(0, 120),
			staging: stagingSnap,
			baseline: null,
			regressions: [],
		};
	}
	const baselineInspect = inspectHtml(baselineRes.body || '', baselineRes.headers || {}, baselineRes.url || baselineUrl);
	const baselineSnap = snapshotFromInspect(baselineInspect, baselineRes.status, baselineRes.url || baselineUrl);
	const diff = diffSnapshots(stagingSnap, baselineSnap);
	return {
		baselineUrl,
		staging: stagingSnap,
		baseline: baselineSnap,
		regressions: diff.regressions,
		ok: diff.ok,
		comparedAt: new Date().toISOString(),
		source: 'analyzeHtml',
	};
}

module.exports = {
	REGRESSION_KINDS,
	pathnameWithoutTrailingSlash,
	resolveBaselineUrl,
	snapshotFromInspect,
	diffSnapshots,
	runParityCompare,
};