'use strict';

/**
 * Pure impact × page-value ranking for non-cyber URL Review lanes (#4966, epic #4904).
 * Severity bands gate / critical / warn reflect AEO+GEO headline gates; wiring into insights,
 * outcomes, and PDF surfacing lands in follow-on PRs.
 */

const NON_CYBER_AREAS = new Set([
	'SEO',
	'GEO',
	'Performance',
	'Analytics',
	'Privacy',
	'Forms',
	'Media',
	'Accessibility',
]);

/** Finding keys that block soft AI-search gates when they fail at high+ severity. */
const GATE_KEYS = new Set([
	'geo-llms',
	'geo-llms-missing',
	'seo-robots-block',
	'seo-robots-disallow-all',
	'seo-canonical-missing',
	'seo-canonical-conflict',
	'seo-noindex',
]);

const SEVERITY_RANK = { critical: 5, high: 4, medium: 3, low: 2, info: 1 };
const BAND_WEIGHT = { gate: 5, critical: 3.5, warn: 2, info: 0.5 };
const VERDICT_MULT = { fail: 1, risk: 0.65, person: 0.25, pass: 0 };

function isNonCyberLane(area) {
	return NON_CYBER_AREAS.has(String(area || ''));
}

function gateBand(finding) {
	const row = finding || {};
	if (!isNonCyberLane(row.area)) return 'info';
	const verdict = row.verdict || 'pass';
	const severity = row.severity || 'info';
	if (verdict === 'pass' || verdict === 'person') return 'info';

	const key = String(row.key || '');
	const searchLane = row.area === 'SEO' || row.area === 'GEO';
	const highPlus = severity === 'critical' || severity === 'high';
	const fail = verdict === 'fail';

	if (searchLane && fail && (GATE_KEYS.has(key) || (highPlus && /^geo-|^seo-/.test(key)))) {
		if (GATE_KEYS.has(key) || severity === 'critical') return 'gate';
	}

	if (fail && (severity === 'critical' || (searchLane && severity === 'high'))) return 'critical';
	if (fail || (verdict === 'risk' && (SEVERITY_RANK[severity] || 0) >= SEVERITY_RANK.medium)) return 'warn';
	if (verdict === 'risk') return 'warn';
	return 'info';
}

/**
 * Synthetic page-value inputs (until GSC / graph weights wire in upstream crawls).
 * @param {{ path?: string, isStart?: boolean, inSitemap?: boolean, depth?: number, pageCount?: number, pages?: number, commerceHint?: boolean, trafficWeight?: number }} input
 */
function pageValue(input) {
	const row = input || {};
	let v = 1;
	if (row.isStart) v *= 1.4;
	if (row.inSitemap !== false) v *= 1.1;
	const depth = Math.max(0, Number(row.depth) || 0);
	v *= 1 / (1 + depth * 0.15);
	const pages = Math.max(1, Number(row.pageCount) || Number(row.pages) || 1);
	v *= 1 + Math.log2(pages + 1) * 0.12;
	if (row.commerceHint) v *= 1.2;
	const w = Number(row.trafficWeight);
	if (Number.isFinite(w) && w > 0) v *= Math.min(2, w);
	return Math.round(v * 100) / 100;
}

function syntheticPageForFinding(finding, context) {
	const ctx = context || {};
	const byPath = ctx.pageByPath || {};
	const path =
		(finding && finding.path) ||
		(Array.isArray(finding && finding.pages) && finding.pages[0]) ||
		(finding && finding.page && finding.page.path) ||
		'/';
	const base = byPath[path] || { path };
	const count = Math.max(1, Number(finding && finding.count) || (finding && finding.pages && finding.pages.length) || 1);
	return Object.assign({ path, pageCount: count }, base);
}

function impactScore(finding, context) {
	const row = finding || {};
	const band = gateBand(row);
	const verdictMult = VERDICT_MULT[row.verdict] ?? 0;
	if (!verdictMult) return 0;
	const sev = SEVERITY_RANK[row.severity] || SEVERITY_RANK.info;
	const value = pageValue(syntheticPageForFinding(row, context));
	const raw = (BAND_WEIGHT[band] || 0) * sev * verdictMult * value;
	return Math.round(raw * 10) / 10;
}

/**
 * @param {object[]} findings
 * @param {{ pageByPath?: Record<string, object> }} [context]
 * @returns {object[]} ranked actionable rows (fail/risk non-cyber), descending impactScore
 */
function rank(findings, context) {
	const list = Array.isArray(findings) ? findings : [];
	const ranked = list
		.filter((item) => isNonCyberLane(item && item.area) && (item.verdict === 'fail' || item.verdict === 'risk'))
		.map((item) => {
			const band = gateBand(item);
			const value = pageValue(syntheticPageForFinding(item, context));
			const score = impactScore(item, context);
			return Object.assign({}, item, {
				gateBand: band,
				pageValue: value,
				impactScore: score,
			});
		})
		.sort(
			(a, b) =>
				b.impactScore - a.impactScore ||
				(BAND_WEIGHT[b.gateBand] || 0) - (BAND_WEIGHT[a.gateBand] || 0) ||
				(SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0)
		);
	ranked.forEach((row, index) => {
		row.rank = index + 1;
	});
	return ranked;
}

module.exports = {
	NON_CYBER_AREAS,
	GATE_KEYS,
	isNonCyberLane,
	gateBand,
	pageValue,
	impactScore,
	rank,
};