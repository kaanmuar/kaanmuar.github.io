'use strict';

/* Roll up SEO/GEO extract-module findings into one row per lane (#4944, parent #4904).
   Per-key findings from url-review-seo.js and geo-agent/citation stay; this only summarizes them for
   watch, ask, and ranking without repeating their evidence. */

const { say, some } = require('./url-review-findings-en');

// Keys the extracted SEO lane can emit (not inline insights SEO such as thin copy or hreflang).
const SEO_EXTRACT_KEY =
	/^(?:seo-(?:canonical|title|description|duplicate|unanswered|blocked|broken|external|internal|redirect|sitemap|viewport|schema|social|favicon))/;

// GEO agent, catalog, llms, citation modules on main (#4921, #4911); not robots/crawler rows from insights.
const GEO_EXTRACT_KEY = /^geo-(?:llms|ai-catalog|webmcp|agent-markdown|citation)/;

const AGGREGATE_KEY = { seo: 'seo-extract', geo: 'geo-extract' };

const SEVERITY = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };

function isOpen(item) {
	return !!item && (item.verdict === 'fail' || item.verdict === 'risk');
}

function worst(open) {
	return open.slice().sort(
		(a, b) => (b.verdict === 'fail') - (a.verdict === 'fail') || (SEVERITY[b.severity] || 0) - (SEVERITY[a.severity] || 0)
	)[0];
}

function lane(list, add, topic) {
	const keyRe = topic === 'seo' ? SEO_EXTRACT_KEY : GEO_EXTRACT_KEY;
	const aggregateKey = AGGREGATE_KEY[topic];
	const area = topic === 'seo' ? 'SEO' : 'GEO';
	const children = list.filter((item) => item && keyRe.test(String(item.key || '')));
	if (!children.length) return;
	const open = children.filter(isOpen);
	if (!open.length) {
		add(
			area,
			'pass',
			'info',
			aggregateKey,
			say(topic + '-extract.pass.title'),
			say(topic + '-extract.pass.evidence', { n: children.length }),
			'',
			{ rollup: true, keys: children.map((item) => item.key) }
		);
		return;
	}
	const lead = worst(open);
	add(
		area,
		lead.verdict,
		lead.severity || 'medium',
		aggregateKey,
		say(topic + '-extract.title', { n: open.length }),
		say(topic + '-extract.evidence', {
			list: some(
				open.map((item) => item.title),
				6
			),
		}),
		say(topic + '-extract.fix'),
		{
			rollup: true,
			keys: open.map((item) => item.key),
			count: open.length,
			effort: lead.effort || 'hours',
		}
	);
}

/** Call after extract findings are on `list`, before rank/score in insights. */
function findings(list, add) {
	if (typeof add !== 'function') return;
	const rows = list || [];
	lane(rows, add, 'seo');
	lane(rows, add, 'geo');
}

function isAggregateKey(key) {
	const k = String(key || '');
	return k === AGGREGATE_KEY.seo || k === AGGREGATE_KEY.geo;
}

module.exports = {
	SEO_EXTRACT_KEY,
	GEO_EXTRACT_KEY,
	AGGREGATE_KEY,
	isAggregateKey,
	findings,
};