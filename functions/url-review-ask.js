'use strict';

/* After-report ask gates shared with js/qa-review-ask.js (#4944, parent #4904).
   Pure helpers only: which topic prompts belong on a paid report when watch cases and open findings line up. */

const { isAggregateKey } = require('./url-review-seo-geo-aggregate');

// Rollup rows summarize extract checks; topic asks list the open per-key findings instead.
const TOPIC_KEY = {
	seo: /^seo-(?!extract$)/,
	geo: /^geo-(?!extract$)/,
	forms: /^(forms-|ux-overflow$)/,
};

function findingsOf(report) {
	const list = report && report.insights && report.insights.findings;
	return Array.isArray(list) ? list : [];
}

function openFindings(report) {
	return findingsOf(report).filter((item) => item.verdict === 'fail' || item.verdict === 'risk');
}

function watchHas(report, kind) {
	return !!(report && report.watch && (report.watch.cases || []).some((item) => item && item.kind === kind));
}

function openTopic(report, topic) {
	const re = TOPIC_KEY[topic];
	if (!re) return [];
	return openFindings(report)
		.filter((row) => re.test(String(row.key || '')) && !isAggregateKey(row.key))
		.sort((a, b) => (a.rank || 99) - (b.rank || 99));
}

/** Topic ids ('seo' | 'geo' | 'forms') that get after-report ask chips on a paid report. */
function afterReportPrompts(report) {
	if (!report || report.preview) return [];
	const out = [];
	if (watchHas(report, 'seo') && openTopic(report, 'seo').length) out.push('seo');
	if (watchHas(report, 'geo') && openTopic(report, 'geo').length) out.push('geo');
	if (watchHas(report, 'forms') && openTopic(report, 'forms').length) out.push('forms');
	return out;
}

module.exports = {
	TOPIC_KEY,
	openFindings,
	watchHas,
	openTopic,
	afterReportPrompts,
	isAggregateKey,
};