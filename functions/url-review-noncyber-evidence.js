'use strict';

/* Non-cyber evidence pack lanes (#4951, epic #4904). Registry + stubs until outcomes, aggregate,
   and media kinds land; cyber attack-source and perf (#4926) stay in url-review-evidence-pdf.js. */

const OPEN = ['fail', 'risk'];

/** @type {Record<string, { kind: string, keys?: string[], keyPrefixes?: string[], deferred: string }>} */
const LANES = {
	privacy: {
		kind: 'privacy',
		keys: ['an-privacy', 'an-chat-privacy', 'an-chat-consent', 'an-chat-reject'],
		keyPrefixes: ['an-cookie'],
		deferred: 'privacy origins + outcomes (#4932, #4927, #4950)',
	},
	forms: {
		kind: 'forms',
		keys: ['forms-label', 'forms-submit', 'forms-input-type', 'ux-overflow'],
		deferred: 'forms UX extract wired (#4925)',
	},
	seo: {
		kind: 'seo',
		keyPrefixes: ['seo-', 'geo-'],
		deferred: 'SEO/GEO aggregate + hreflang (#4905, #4910, #4924, #4944)',
	},
	media: {
		kind: 'media',
		keyPrefixes: ['media-'],
		deferred: 'media watch + findings (#4935, #4945)',
	},
};

const KIND_ORDER = ['privacy', 'forms', 'seo', 'media'];

function insightsOf(report) {
	return report && report.insights && typeof report.insights === 'object' ? report.insights : {};
}

function laneDef(kind) {
	const key = String(kind || '').toLowerCase();
	return LANES[key] || null;
}

function registeredKinds() {
	return KIND_ORDER.slice();
}

function matchesLane(findingKey, lane) {
	const key = String(findingKey || '');
	if (lane.keys && lane.keys.indexOf(key) !== -1) return true;
	const prefixes = lane.keyPrefixes || [];
	return prefixes.some((prefix) => key.indexOf(prefix) === 0);
}

function isOpen(finding, lane) {
	if (!finding || !lane) return false;
	if (!matchesLane(finding.key, lane)) return false;
	return OPEN.indexOf(finding.verdict) !== -1;
}

function openFindings(report, lane) {
	const list = insightsOf(report).findings;
	return (Array.isArray(list) ? list : []).filter((row) => isOpen(row, lane));
}

/** Stub pick: reserved open-count only; no manifest rows until consumers exist. */
function pick(report, kind) {
	const lane = laneDef(kind);
	if (!lane) return { status: 'unknown', kind: String(kind || ''), findings: [], reservedOpenCount: 0 };
	const reserved = openFindings(report, lane).length;
	return {
		status: 'stub',
		kind: lane.kind,
		findings: [],
		reservedOpenCount: reserved,
		deferred: lane.deferred,
	};
}

function pickAll(report) {
	const out = {};
	for (const kind of KIND_ORDER) {
		out[kind] = pick(report, kind);
	}
	return out;
}

function stubManifestSection(lanePick) {
	if (!lanePick || lanePick.status === 'unknown') return null;
	return {
		kind: lanePick.kind,
		status: lanePick.status,
		findings: [],
		reservedOpenCount: lanePick.reservedOpenCount || 0,
		deferred: lanePick.deferred || '',
	};
}

/** Minimal JSON hooks riding on the attack-source / perf evidence pack manifest. */
function manifestLanes(report) {
	const lanes = {};
	for (const kind of KIND_ORDER) {
		lanes[kind] = stubManifestSection(pick(report, kind));
	}
	return lanes;
}

module.exports = {
	OPEN,
	LANES,
	KIND_ORDER,
	registeredKinds,
	laneDef,
	matchesLane,
	isOpen,
	openFindings,
	pick,
	pickAll,
	manifestLanes,
	stubManifestSection,
};