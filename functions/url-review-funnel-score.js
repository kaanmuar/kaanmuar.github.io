'use strict';
/* Broken-funnel score for Google Maps local checks (#5187): rank local-* outreach breaks, no Places text stored.

   Weights local finding keys (website fail strongest, then status, nap, hours, utm, profile) plus verdict and
   severity. topBreak picks the strongest break; leadKey uses the same categorical keys as url-review-owner-notice
   localLead for that row. */

const LOCAL_KEYS = ['local-website', 'local-status', 'local-nap', 'local-hours', 'local-utm', 'local-profile'];
const KEY_BASE = { 'local-website': 600, 'local-status': 500, 'local-nap': 400, 'local-hours': 300, 'local-utm': 200, 'local-profile': 100 };
const SEVERITY = { critical: 4, high: 3, medium: 2, low: 1 };
const VERDICT_BONUS = { fail: 50, risk: 20, person: 10 };

function openLocal(f) {
	return (
		f &&
		LOCAL_KEYS.includes(String(f.key || '')) &&
		(f.verdict === 'fail' || f.verdict === 'risk' || f.verdict === 'person')
	);
}

/** Categorical local lead key for one finding (owner-notice localLead shape). */
function leadKey(f) {
	if (!openLocal(f)) return '';
	const name = String(f.key).slice('local-'.length);
	if (name === 'status' || name === 'website')
		return (
			name + '_' + (f.verdict === 'fail' ? 'fail' : name === 'website' && String(f.severity || '').toLowerCase() === 'low' ? 'low' : 'risk')
		);
	return name;
}

function breakScore(f) {
	if (!openLocal(f)) return 0;
	return (
		(KEY_BASE[f.key] || 0) +
		(VERDICT_BONUS[f.verdict] || 0) +
		(SEVERITY[String(f.severity || '').toLowerCase()] || 1) * 5
	);
}

function breakRow(f) {
	const score = breakScore(f);
	return score ? { key: String(f.key), score, leadKey: leadKey(f) } : null;
}

/** The strongest local break, or null when the review has none. */
function topBreak(findings) {
	const rows = (findings || []).map(breakRow).filter(Boolean).sort((a, b) => b.score - a.score || LOCAL_KEYS.indexOf(a.key) - LOCAL_KEYS.indexOf(b.key));
	return rows[0] || null;
}

/** All open local breaks, best first. */
function rankBreaks(findings) {
	return (findings || []).map(breakRow).filter(Boolean).sort((a, b) => b.score - a.score || LOCAL_KEYS.indexOf(a.key) - LOCAL_KEYS.indexOf(b.key));
}

function scoreFindings(findings) {
	const breaks = rankBreaks(findings);
	const top = breaks[0] || null;
	return { score: top ? top.score : 0, top, breaks };
}

function scoreReport(report) {
	return scoreFindings((report && report.insights && report.insights.findings) || []);
}

/** outreach_people fields: numeric funnelScore and categorical topBreakKey only. */
function storeFields(findings) {
	const scored = scoreFindings(findings);
	if (!scored.top || !scored.top.leadKey) return {};
	return { funnelScore: scored.score, topBreakKey: scored.top.leadKey };
}

module.exports = {
	LOCAL_KEYS,
	leadKey,
	breakScore,
	topBreak,
	rankBreaks,
	scoreFindings,
	scoreReport,
	storeFields,
};