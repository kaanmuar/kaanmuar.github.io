'use strict';

/* Non-cyber evidence pack lanes (#4951, epic #4904). Registry + stubs until outcomes, aggregate,
   and media kinds land; cyber attack-source and perf (#4926) stay in url-review-evidence-pdf.js. */

const OPEN = ['fail', 'risk'];

/** @type {Record<string, { kind: string, keys?: string[], keyPrefixes?: string[], deferred: string }>} */
const LANES = {
	privacy: {
		kind: 'privacy',
		keys: [
			'an-privacy',
			'an-chat-privacy',
			'an-chat-consent',
			'an-chat-reject',
			'an-origins',
			'an-origins-cookies',
		],
		keyPrefixes: ['an-cookie'],
		deferred: 'privacy outcomes detail (#4927)',
	},
	forms: {
		kind: 'forms',
		keys: ['forms-label', 'forms-submit', 'forms-input-type', 'ux-overflow'],
	},
	seo: {
		kind: 'seo',
		keyPrefixes: ['seo-', 'geo-'],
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

/** Open findings for a lane; media stays stub until watch kinds land (#4947). */
function pick(report, kind) {
	const lane = laneDef(kind);
	if (!lane) return { status: 'unknown', kind: String(kind || ''), findings: [], reservedOpenCount: 0 };
	const findings = openFindings(report, lane);
	const reserved = findings.length;
	if (lane.kind === 'media') {
		return {
			status: 'stub',
			kind: lane.kind,
			findings: [],
			reservedOpenCount: reserved,
			deferred: lane.deferred,
		};
	}
	if (!reserved) {
		return { status: 'empty', kind: lane.kind, findings: [], reservedOpenCount: 0 };
	}
	return { status: 'filled', kind: lane.kind, findings, reservedOpenCount: reserved };
}

function pickAll(report) {
	const out = {};
	for (const kind of KIND_ORDER) {
		out[kind] = pick(report, kind);
	}
	return out;
}

function manifestSection(lanePick) {
	if (!lanePick || lanePick.status === 'unknown') return null;
	const section = {
		kind: lanePick.kind,
		status: lanePick.status,
		reservedOpenCount: lanePick.reservedOpenCount || 0,
		findings:
			lanePick.status === 'filled'
				? lanePick.findings.map((row) => ({
						key: row.key,
						severity: row.severity || 'low',
						title: String(row.title || '').trim() || row.key,
						detail: String(row.evidence || '').trim(),
						fix: String(row.fix || '').trim(),
					}))
				: [],
	};
	if (lanePick.deferred) section.deferred = lanePick.deferred;
	return section;
}

/** JSON lane hooks riding on the attack-source / perf evidence pack manifest (raw finding text). */
function manifestLanes(report) {
	const lanes = {};
	for (const kind of KIND_ORDER) {
		lanes[kind] = manifestSection(pick(report, kind));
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
	manifestSection,
};