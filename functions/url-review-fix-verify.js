'use strict';

/** Finding-level fix verification between two stored reports (#4829). Pure — no I/O. */

const LIST_MAX = 12;
const OPEN = new Set(['fail', 'risk']);

function findingsOf(report) {
	const list = report && report.insights && report.insights.findings;
	return Array.isArray(list) ? list : [];
}

function isOpen(item) {
	return !!item && OPEN.has(item.verdict);
}

function openByKey(report) {
	const map = new Map();
	findingsOf(report).forEach((item) => {
		if (!item || !item.key || !isOpen(item)) return;
		const old = map.get(item.key);
		if (!old || (old.verdict === 'risk' && item.verdict === 'fail')) map.set(item.key, item);
	});
	return map;
}

function hadKey(report, key) {
	return findingsOf(report).some((item) => item && item.key === key);
}

function row(beforeItem, afterItem, key, beforeVerdict, nowVerdict) {
	const ref = afterItem || beforeItem || {};
	return {
		key,
		title: String((afterItem && afterItem.title) || (beforeItem && beforeItem.title) || key || ''),
		before: beforeVerdict || '',
		now: nowVerdict || '',
		area: ref.area || '',
		severity: ref.severity || '',
	};
}

function overallOf(report) {
	const score = report && report.insights && report.insights.score;
	return score && typeof score.overall === 'number' ? score.overall : 0;
}

function clientSummary(host, beforeScore, nowScore, buckets) {
	const lines = [
		'QA-lab URL Review — fix verification',
		'Site: ' + String(host || '').trim(),
		'Health score: ' + beforeScore + ' → ' + nowScore,
		'',
	];
	const section = (title, items) => {
		if (!items.length) return;
		lines.push(title + ' (' + items.length + '):');
		items.forEach((item) => lines.push('- ' + item.title));
		lines.push('');
	};
	section('Resolved', buckets.resolved);
	section('Still open (unchanged or improved)', buckets.persisted);
	section('Regressed', buckets.regressed);
	section('New', buckets.neu);
	return lines.join('\n').trim();
}

/**
 * Classify open findings between `beforeReport` and `afterReport` (url_reviews `report` objects).
 */
function diff(beforeReport, afterReport) {
	const was = openByKey(beforeReport);
	const is = openByKey(afterReport);
	const resolved = [];
	const persisted = [];
	const regressed = [];
	const neu = [];

	was.forEach((beforeItem, key) => {
		if (!is.has(key)) resolved.push(row(beforeItem, null, key, beforeItem.verdict, ''));
	});

	const keys = new Set([...was.keys(), ...is.keys()]);
	keys.forEach((key) => {
		const wasOpen = was.has(key);
		const isOpenNow = is.has(key);
		if (wasOpen && isOpenNow) {
			const beforeItem = was.get(key);
			const afterItem = is.get(key);
			if (beforeItem.verdict === 'risk' && afterItem.verdict === 'fail') {
				regressed.push(row(beforeItem, afterItem, key, 'risk', 'fail'));
			} else {
				persisted.push(row(beforeItem, afterItem, key, beforeItem.verdict, afterItem.verdict));
			}
			return;
		}
		if (!wasOpen && isOpenNow) {
			const afterItem = is.get(key);
			if (hadKey(beforeReport, key)) {
				regressed.push(row(null, afterItem, key, 'pass', afterItem.verdict));
			} else {
				neu.push(row(null, afterItem, key, '', afterItem.verdict));
			}
		}
	});

	const full = { resolved, persisted, regressed, neu };
	return {
		resolved: resolved.slice(0, LIST_MAX),
		persisted: persisted.slice(0, LIST_MAX),
		regressed: regressed.slice(0, LIST_MAX),
		neu: neu.slice(0, LIST_MAX),
		counts: {
			resolved: resolved.length,
			persisted: persisted.length,
			regressed: regressed.length,
			neu: neu.length,
		},
		clientSummary: clientSummary(
			(afterReport && afterReport.host) || (beforeReport && beforeReport.host),
			overallOf(beforeReport),
			overallOf(afterReport),
			full
		),
	};
}

module.exports = { LIST_MAX, diff, compareFixVerify: diff };