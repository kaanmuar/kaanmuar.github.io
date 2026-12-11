'use strict';

/**
 * Group axe / WCAG hits by CSS selector (role+name when the selector is empty) for remediation tickets (#4708).
 * Pure: no browser, no I/O.
 */

const IMPACT_ORDER = ['minor', 'moderate', 'serious', 'critical'];
const MAX_SAMPLES = 5;

function norm(text) {
	return String(text || '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 120);
}

function locatorKey(hit) {
	const selector = norm(hit.selector);
	if (selector) return 'css:' + selector;
	const role = norm(hit.role).toLowerCase();
	const name = norm(hit.name);
	return 'role:' + (role || 'node') + '|name:' + name;
}

function impactRank(impact) {
	const i = IMPACT_ORDER.indexOf(impact);
	return i === -1 ? 0 : i;
}

function maxImpact(a, b) {
	return impactRank(a) >= impactRank(b) ? a : b;
}

function sampleOf(hit, page) {
	if (norm(hit.selector)) return norm(hit.selector);
	if (norm(hit.role) || norm(hit.name)) {
		return (
			(norm(hit.role) ? 'role ' + hit.role : 'node') +
			(norm(hit.name) ? ' named “' + norm(hit.name) + '”' : '')
		);
	}
	return page || '';
}

function pushSample(row, sample) {
	const value = norm(sample);
	if (!value || row.samples.indexOf(value) !== -1) return;
	if (row.samples.length < MAX_SAMPLES) row.samples.push(value);
}

/** One row per element occurrence (count is applied when grouping). */
function hitsFromViolation(pagePath, rule) {
	const base = {
		ruleId: rule.id,
		impact: rule.impact || 'minor',
		help: rule.help || rule.id,
		helpUrl: rule.helpUrl || '',
		page: pagePath,
	};
	if (Array.isArray(rule.hits) && rule.hits.length) {
		return rule.hits.map((hit) =>
			Object.assign({}, base, {
				selector: norm(hit.selector),
				role: norm(hit.role),
				name: norm(hit.name),
			})
		);
	}
	const targets = (rule.targets || []).map((t) => norm(t)).filter(Boolean);
	const total = Math.max(0, Number(rule.nodes) || 0) || targets.length || 1;
	if (!targets.length) {
		const row = Object.assign({}, base, { selector: '', role: '', name: '' });
		return Array.from({ length: total }, () => Object.assign({}, row));
	}
	const rows = [];
	targets.forEach((selector, index) => {
		const n = index === 0 ? Math.max(1, total - targets.length + 1) : 1;
		for (let i = 0; i < n; i += 1) rows.push(Object.assign({}, base, { selector, role: '', name: '' }));
	});
	return rows;
}

function hitsFromAxePages(pages) {
	const rows = [];
	(pages || []).forEach((page) => {
		(page.violations || []).forEach((rule) => {
			rows.push(...hitsFromViolation(page.path, rule));
		});
	});
	return rows;
}

function groupA11yHits(hits) {
	const map = new Map();
	(hits || []).forEach((hit) => {
		if (!hit || !hit.ruleId) return;
		const loc = locatorKey(hit);
		const id = hit.ruleId + '\0' + loc;
		const row =
			map.get(id) ||
			Object.assign(
				{
					ruleId: hit.ruleId,
					locator: loc,
					selector: norm(hit.selector),
					role: norm(hit.role),
					name: norm(hit.name),
					impact: hit.impact || 'minor',
					count: 0,
					pages: [],
					samples: [],
					help: hit.help || hit.ruleId,
					helpUrl: hit.helpUrl || '',
				},
				{}
			);
		row.count += 1;
		row.impact = maxImpact(row.impact, hit.impact || 'minor');
		if (hit.page && row.pages.indexOf(hit.page) === -1) row.pages.push(hit.page);
		pushSample(row, sampleOf(hit, hit.page));
		map.set(id, row);
	});
	return [...map.values()];
}

function groupAxePages(pages) {
	return groupA11yHits(hitsFromAxePages(pages)).sort(
		(a, b) => impactRank(b.impact) - impactRank(a.impact) || b.count - a.count
	);
}

function slugLocator(locator) {
	return String(locator || '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+/, '')
		.replace(/(?<!-)-+$/, '')
		.slice(0, 48);
}

function findingKey(ruleId, locator, ruleGroupCount) {
	if (ruleGroupCount <= 1) return 'ax-' + ruleId;
	const tail = slugLocator(locator);
	return tail ? 'ax-' + ruleId + '--' + tail : 'ax-' + ruleId;
}

function countGroupsPerRule(groups) {
	const counts = new Map();
	(groups || []).forEach((row) => {
		counts.set(row.ruleId, (counts.get(row.ruleId) || 0) + 1);
	});
	return counts;
}

module.exports = {
	locatorKey,
	maxImpact,
	hitsFromViolation,
	hitsFromAxePages,
	groupA11yHits,
	groupAxePages,
	slugLocator,
	findingKey,
	countGroupsPerRule,
	IMPACT_ORDER,
};