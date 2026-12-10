'use strict';

/* Lane-facing slices of the shared capture bundle (#5013 / parent #4904).
   Uses mergeLaneHints to decide which artifacts each non-cyber lane may read. */

const {
	DEFAULT_LANE_HINTS,
	mergeLaneHints,
	partPopulated,
} = require('./url-review-capture-bundle');
const { english, say } = require('./url-review-findings-en');

function normLane(lane) {
	return String(lane == null ? '' : lane)
		.trim()
		.toLowerCase();
}

function isPlainObject(value) {
	return value != null && typeof value === 'object' && !Array.isArray(value);
}

/** True when the summarized capture bundle marks the lane ready (all hinted parts populated). */
function laneReady(captureSummary, lane) {
	const key = normLane(lane);
	const row = captureSummary && captureSummary.lanes && captureSummary.lanes[key];
	return !!(row && row.ready);
}

function partsForLane(lane, ...hintSources) {
	const key = normLane(lane);
	const merged = mergeLaneHints(DEFAULT_LANE_HINTS, ...hintSources);
	return merged[key] || [];
}

/** Return only the bundle parts a lane may consume (extensible via mergeLaneHints). */
function extractForLane(rawBundle, lane, ...hintSources) {
	const key = normLane(lane);
	const parts = partsForLane(key, ...hintSources);
	if (!isPlainObject(rawBundle)) {
		return { lane: key, parts, ready: false, missing: parts.slice(), artifacts: {} };
	}
	const missing = parts.filter((part) => !partPopulated(rawBundle, part));
	const artifacts = {};
	for (const part of parts) {
		if (partPopulated(rawBundle, part)) artifacts[part] = rawBundle[part];
	}
	return {
		lane: key,
		parts,
		ready: parts.length > 0 && missing.length === 0,
		missing,
		artifacts,
	};
}

function domEvidenceSuffix(captureSummary, lane) {
	const key = normLane(lane);
	if (!laneReady(captureSummary, key)) return '';
	const n = (captureSummary.counts && captureSummary.counts.domHtmlChars) || 0;
	if (!n) return '';
	return english(say('capture-bundle.dom', { n }));
}

function privacyEvidenceSuffix(captureSummary) {
	if (!laneReady(captureSummary, 'privacy')) return '';
	const counts = (captureSummary && captureSummary.counts) || {};
	const har = counts.harEntries || 0;
	const cookies = counts.cookies || 0;
	if (!har && !cookies) return '';
	return english(say('capture-bundle.privacy', { har, cookies }));
}

function mediaEvidenceSuffix(captureSummary) {
	if (!laneReady(captureSummary, 'media')) return '';
	const n = (captureSummary.counts && captureSummary.counts.screenshots) || 0;
	if (!n) return '';
	const names = ['desktop.jpg', 'mobile.jpg', 'tablet.jpg'].slice(0, n);
	return english(say('media-bundle.shots', { list: names.join(', ') }));
}

function perfEvidenceSuffix(captureSummary) {
	if (!laneReady(captureSummary, 'perf')) return '';
	const counts = (captureSummary && captureSummary.counts) || {};
	const har = counts.harEntries || 0;
	const consoleN = counts.console || 0;
	const dom = counts.domHtmlChars || 0;
	if (!har && !consoleN && !dom) return '';
	return english(say('capture-bundle.perf', { har, console: consoleN, dom }));
}

/** English suffix for finding evidence when the lane's capture bundle parts are ready. */
function evidenceSuffix(captureSummary, lane) {
	const key = normLane(lane);
	if (key === 'seo' || key === 'geo' || key === 'forms') return domEvidenceSuffix(captureSummary, key);
	if (key === 'privacy') return privacyEvidenceSuffix(captureSummary);
	if (key === 'media') return mediaEvidenceSuffix(captureSummary);
	if (key === 'perf') return perfEvidenceSuffix(captureSummary);
	return '';
}

/** One-shot helper: append the lane bundle note to the first actionable finding evidence string. */
function attachBundleNote(captureSummary, lane) {
	let bundleNote = evidenceSuffix(captureSummary, lane);
	return function withBundle(text) {
		if (!bundleNote) return text;
		const suffix = bundleNote;
		bundleNote = '';
		return english(text) + suffix;
	};
}

/** Wrap add() so the first fail/risk finding in `area` gets the capture bundle suffix. */
function bundleAdd(add, withBundle, area) {
	const lane = String(area || '');
	return (a, verdict, severity, key, title, evidence, fix, opts) => {
		if (a === lane && (verdict === 'fail' || verdict === 'risk')) evidence = withBundle(evidence);
		add(a, verdict, severity, key, title, evidence, fix, opts);
	};
}

module.exports = {
	laneReady,
	partsForLane,
	extractForLane,
	evidenceSuffix,
	domEvidenceSuffix,
	privacyEvidenceSuffix,
	mediaEvidenceSuffix,
	perfEvidenceSuffix,
	attachBundleNote,
	bundleAdd,
};