'use strict';

/**
 * Outcome packs for growth outreach and report surfacing (#4296, #4950 / #4904).
 * Maps URL Review finding areas and curated scenarios to commerce / marketing /
 * engagement / security buckets with fix-kit CTAs. Non-cyber lanes (forms, privacy,
 * media) follow the same shape as accessibility and security packs; optional lanes
 * gate on dedicated module files when present.
 */

const fs = require('fs');
const path = require('path');
const scenarios = require('./url-review-scenarios');

function laneModulePresent(base) {
	return fs.existsSync(path.join(__dirname, base + '.js'));
}

const LANE_MODULES = {
	forms: laneModulePresent('url-review-forms-ux'),
	privacy: laneModulePresent('url-review-privacy'),
	media: laneModulePresent('url-review-media'),
};

const SCENARIO_IDS = new Set(scenarios.SCENARIOS.map((row) => row.scenarioId));

const OUTCOMES = [
	{
		outcomeId: 'commerce',
		label: 'Commerce and speed',
		findingAreas: ['Performance', 'SEO'],
		scenarioIds: ['cold-seo-broken-links', 'cold-pf-lcp', 'cold-pf-slow', 'cold-b2b-pf-cls'],
		primaryCta: {
			text: 'Fix slow templates and broken shop links',
			actionType: 'fix_package',
			targetSlug: 'performance',
		},
	},
	{
		outcomeId: 'marketing',
		label: 'Discovery and AI summaries',
		findingAreas: ['SEO', 'GEO'],
		scenarioIds: [
			'social-geo-llms',
			'warm-geo-entity',
			'cold-saas-seo-title-missing',
			'social-saas-geo-llms',
			'warm-b2b-geo-entity',
		],
		primaryCta: {
			text: 'Ship meta, schema, and llms.txt',
			actionType: 'fix_package',
			targetSlug: 'seo-meta',
		},
	},
	{
		outcomeId: 'engagement',
		label: 'Accessibility and inclusive UX',
		findingAreas: ['Accessibility'],
		scenarioIds: ['cold-a11y-labels', 'cold-a11y-alt', 'cold-legal-a11y-labels', 'cold-b2b-a11y-labels'],
		primaryCta: {
			text: 'Fix labels and image alt text',
			actionType: 'fix_package',
			targetSlug: 'accessibility',
		},
	},
	{
		outcomeId: 'privacy',
		label: 'Privacy notices and data use',
		findingAreas: ['Privacy'],
		findingKeyPrefixes: LANE_MODULES.privacy ? [] : ['an-privacy', 'an-chat-privacy'],
		scenarioIds: ['warm-an-privacy', 'warm-legal-an-privacy'],
		primaryCta: {
			text: 'Publish and link a privacy notice beside tags and forms',
			actionType: 'trial',
			targetSlug: 'privacy-notice',
		},
	},
	{
		outcomeId: 'security',
		label: 'Trust, mail, and consent',
		findingAreas: ['Security', 'Analytics'],
		scenarioIds: [
			'warm-sec-csp',
			'warm-sec-dmarc',
			'warm-an-consent',
			'warm-saas-an-consent',
			'warm-legal-sec-hsts',
		],
		primaryCta: {
			text: 'Harden headers and email authentication',
			actionType: 'fix_package',
			targetSlug: 'security-headers',
		},
	},
];

if (LANE_MODULES.forms) {
	OUTCOMES.splice(3, 0, {
		outcomeId: 'forms',
		label: 'Forms and conversion paths',
		findingAreas: ['Forms'],
		findingKeyPrefixes: ['forms-', 'ux-overflow'],
		scenarioIds: [
			'cold-forms-label',
			'cold-forms-submit',
			'cold-b2b-forms-submit',
			'cold-forms-overflow',
		],
		primaryCta: {
			text: 'Fix form labels, submit buttons, and fixed-width layout',
			actionType: 'fix_package',
			targetSlug: 'accessibility',
		},
	});
}

if (LANE_MODULES.media) {
	OUTCOMES.push({
		outcomeId: 'media',
		label: 'Media, captions, and transcripts',
		findingAreas: ['Media'],
		scenarioIds: [],
		primaryCta: {
			text: 'Add captions or transcripts for on-page video',
			actionType: 'trial',
			targetSlug: 'media-captions',
		},
	});
}

const BY_SCENARIO = new Map();
for (const pack of OUTCOMES) {
	for (const scenarioId of pack.scenarioIds) {
		BY_SCENARIO.set(scenarioId, pack);
	}
}

function assertScenarioIds() {
	for (const pack of OUTCOMES) {
		for (const scenarioId of pack.scenarioIds) {
			if (!SCENARIO_IDS.has(scenarioId)) {
				throw new Error('outcome ' + pack.outcomeId + ' references unknown scenario ' + scenarioId);
			}
		}
	}
}
assertScenarioIds();

function normalizeFindings(findings) {
	const list = Array.isArray(findings) ? findings : [];
	return list.filter((item) => item && typeof item === 'object' && item.area);
}

function findingsInAreas(findings, areas) {
	const areaSet = new Set(areas);
	return normalizeFindings(findings).filter((item) => areaSet.has(item.area));
}

function findingKey(item) {
	return typeof item.key === 'string' ? item.key : typeof item.id === 'string' ? item.id : '';
}

function findingsForPack(pack, findings) {
	const list = normalizeFindings(findings);
	const areaSet = new Set(pack.findingAreas || []);
	const prefixes = pack.findingKeyPrefixes || [];
	if (!prefixes.length) return findingsInAreas(findings, pack.findingAreas);
	return list.filter((item) => {
		if (areaSet.has(item.area)) return true;
		const key = findingKey(item);
		return prefixes.some((prefix) => key === prefix || key.startsWith(prefix));
	});
}

function countVerdicts(rows) {
	const counts = { open: 0, pass: 0, risk: 0, fail: 0 };
	for (const item of rows) {
		if (item.verdict === 'pass') counts.pass += 1;
		else if (item.verdict === 'fail') {
			counts.fail += 1;
			counts.open += 1;
		} else if (item.verdict === 'risk') {
			counts.risk += 1;
			counts.open += 1;
		}
	}
	return counts;
}

function packMatchesFindings(pack, findings) {
	const rows = findingsForPack(pack, findings);
	if (rows.some((item) => item.verdict === 'fail' || item.verdict === 'risk')) return true;
	const keys = new Set(normalizeFindings(findings).map(findingKey).filter(Boolean));
	for (const scenarioId of pack.scenarioIds) {
		const scenario = scenarios.SCENARIOS.find((row) => row.scenarioId === scenarioId);
		if (scenario && scenario.findingIds.some((id) => keys.has(id))) return true;
	}
	return false;
}

function outcomesForFindings(findings) {
	return OUTCOMES.filter((pack) => packMatchesFindings(pack, findings));
}

function outcomeForScenario(scenarioId) {
	return BY_SCENARIO.get(scenarioId) || null;
}

function build(ctx) {
	const ctxSafe = ctx || {};
	const findings = ctxSafe.findings;
	return OUTCOMES.map((pack) => {
		const rows = findingsForPack(pack, findings);
		const counts = countVerdicts(rows);
		return {
			outcomeId: pack.outcomeId,
			label: pack.label,
			open: counts.open,
			pass: counts.pass,
			risk: counts.risk,
			fail: counts.fail,
			primaryCta: {
				text: pack.primaryCta.text,
				actionType: pack.primaryCta.actionType,
				targetSlug: pack.primaryCta.targetSlug,
			},
		};
	});
}

module.exports = {
	OUTCOMES,
	LANE_MODULES,
	outcomesForFindings,
	outcomeForScenario,
	build,
};