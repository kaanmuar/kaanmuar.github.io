'use strict';

/* Perf after-report evidence (#4926, epic #4904). The same idea as the attack-source evidence pack, for the speed lane:
   from the findings and the two structured blocks the review already kept (insights.headOrder, insights.carbon), pick the
   open perf findings and shape them for the evidence PDF and its JSON manifest. Nothing here measures anything or
   requests anything; it only reads the finished report. */

const OPEN = ['fail', 'risk'];

// Core Web Vitals (lab, field and Lighthouse), the <head> order and the carbon rating. pf-cwv is the placeholder key
// older reports carry; the others are what the review emits today.
const CWV_KEYS = ['pf-cwv', 'pf-lcp', 'pf-cls-lab', 'pf-cls', 'pf-tbt', 'pf-field', 'pf-lighthouse'];
const HEAD_ORDER_KEY = 'perf-head-order';
const CARBON_KEY = 'perf-carbon';
const PERF_KEYS = CWV_KEYS.concat([HEAD_ORDER_KEY, CARBON_KEY]);

function insightsOf(report) {
	return report && report.insights && typeof report.insights === 'object' ? report.insights : {};
}

// A carbon finding is never a risk (it is "not scored"); it is open when it carries advice, which a C rating or worse does.
function isOpen(finding) {
	if (!finding || PERF_KEYS.indexOf(String(finding.key || '')) === -1) return false;
	if (OPEN.indexOf(finding.verdict) !== -1) return true;
	return finding.key === CARBON_KEY && !!String(finding.fix || '').trim();
}

function openFindings(report) {
	const list = insightsOf(report).findings;
	return (Array.isArray(list) ? list : []).filter(isOpen);
}

function kindOf(key) {
	if (key === HEAD_ORDER_KEY) return 'head-order';
	if (key === CARBON_KEY) return 'carbon';
	return 'cwv';
}

// The deterministic <head> reorder: the page's own elements, sorted by the same weights the check scored them with
// (heavier first, then page order). `ordered` is only kept when the check ran with detail, and only for the first 40
// elements; a longer head gets the moves for those elements and truncated:true, never a made-up full order.
function headOrderFix(headOrder) {
	if (!headOrder || !(headOrder.inversions > 0) || !Array.isArray(headOrder.ordered) || !headOrder.ordered.length) {
		return null;
	}
	const ordered = headOrder.ordered.filter((row) => row && row.snippet && row.from > 0 && row.to > 0);
	if (!ordered.length) return null;
	const moves = ordered
		.filter((row) => row.from !== row.to)
		.map((row) => ({ kind: row.kind, snippet: String(row.snippet), from: row.from, to: row.to }));
	if (!moves.length) return null;
	const truncated = !(headOrder.total <= ordered.length);
	return {
		truncated,
		total: headOrder.total,
		moves,
		before: truncated
			? []
			: ordered
					.slice()
					.sort((a, b) => a.from - b.from)
					.map((row) => ({ pos: row.from, snippet: String(row.snippet) })),
		after: ordered.map((row) => ({ pos: row.to, snippet: String(row.snippet) })),
	};
}

function headOrderBlock(headOrder) {
	if (!headOrder || !(headOrder.inversions > 0)) return null;
	return {
		score: headOrder.score,
		total: headOrder.total,
		inversions: headOrder.inversions,
		headBytes: headOrder.headBytes || 0,
		moves: (Array.isArray(headOrder.moves) ? headOrder.moves : []).map((move) => ({
			early: move.early,
			late: move.late,
		})),
	};
}

function carbonBlock(carbon) {
	if (!carbon || !(carbon.bytes > 0)) return null;
	return { bytes: carbon.bytes, grams: carbon.grams, rating: carbon.rating, source: carbon.source };
}

/**
 * What the evidence pack carries for perf: { findings, carbon, headOrder, headOrderFix }.
 * findings are the raw report findings (the caller localises their text). The structured blocks are included only when
 * their own finding is open, so a light, well-ordered page yields nothing.
 */
function pick(report) {
	const findings = openFindings(report);
	const has = (key) => findings.some((finding) => finding.key === key);
	const insights = insightsOf(report);
	return {
		findings,
		carbon: has(CARBON_KEY) ? carbonBlock(insights.carbon) : null,
		headOrder: has(HEAD_ORDER_KEY) ? headOrderBlock(insights.headOrder) : null,
		headOrderFix: has(HEAD_ORDER_KEY) ? headOrderFix(insights.headOrder) : null,
	};
}

module.exports = { PERF_KEYS, CWV_KEYS, HEAD_ORDER_KEY, CARBON_KEY, isOpen, openFindings, kindOf, headOrderFix, pick };
