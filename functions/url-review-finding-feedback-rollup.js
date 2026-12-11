'use strict';

/**
 * Operator desk rollup for signed-in finding feedback (#4900, refs #4694).
 * Aggregates url_review_finding_feedback with confidence.ruleStats — read-only; no PII leaves Firestore.
 */

const confidence = require('./url-review-confidence');

const COLLECTION = 'url_review_finding_feedback';
const DEFAULT_LIMIT = 500;
const MAX_LIMIT = 2000;

function clampLimit(value) {
	const n = Number(value);
	if (!Number.isFinite(n)) return DEFAULT_LIMIT;
	return Math.max(1, Math.min(MAX_LIMIT, Math.floor(n)));
}

function rulesFromStats(stats) {
	const map = stats && typeof stats === 'object' ? stats : {};
	return Object.keys(map)
		.sort()
		.map((ruleId) =>
			Object.assign({ ruleId }, map[ruleId], {
				tier: confidence.tierFor(ruleId),
			})
		);
}

function summarize(stats, docsRead, rules) {
	const list = Array.isArray(rules) ? rules : rulesFromStats(stats);
	const byType = { false_positive: 0, wont_fix: 0, helpful: 0, mute: 0 };
	let totalVotes = 0;
	list.forEach((row) => {
		totalVotes += row.total || 0;
		confidence.FEEDBACK_TYPES.forEach((type) => {
			byType[type] += row[type] || 0;
		});
	});
	return {
		docsRead: Number(docsRead) || 0,
		ruleCount: list.length,
		totalVotes,
		byType,
	};
}

function sortRules(rules, sortKey) {
	const list = (Array.isArray(rules) ? rules : []).slice();
	const key = String(sortKey || 'fp')
		.trim()
		.toLowerCase();
	const cmp = (a, b) => String(a.ruleId || '').localeCompare(String(b.ruleId || ''));
	if (key === 'rule') return list.sort(cmp);
	if (key === 'total') {
		return list.sort((a, b) => (b.total || 0) - (a.total || 0) || cmp(a, b));
	}
	if (key === 'rate') {
		return list.sort((a, b) => (b.rate || 0) - (a.rate || 0) || (b.total || 0) - (a.total || 0) || cmp(a, b));
	}
	// default: false-positive count, then rate
	return list.sort(
		(a, b) =>
			(b.false_positive || 0) - (a.false_positive || 0) ||
			(b.rate || 0) - (a.rate || 0) ||
			(b.total || 0) - (a.total || 0) ||
			cmp(a, b)
	);
}

/** Pure rollup from stored feedback rows (unit-tested without Firestore). */
function rollupFromRows(rows, options) {
	const list = Array.isArray(rows) ? rows : [];
	const stats = confidence.ruleStats(list);
	const rules = sortRules(rulesFromStats(stats), options && options.sort);
	return { summary: summarize(stats, list.length, rules), rules };
}

async function readRollup(db, options) {
	const opts = options || {};
	const limit = clampLimit(opts.limit);
	if (!db || typeof db.collection !== 'function') {
		return rollupFromRows([]);
	}
	const snap = await db.collection(COLLECTION).orderBy('createdAt', 'desc').limit(limit).get();
	const rows = snap.docs.map((doc) => doc.data() || {});
	return rollupFromRows(rows, opts);
}

module.exports = {
	COLLECTION,
	DEFAULT_LIMIT,
	MAX_LIMIT,
	rulesFromStats,
	summarize,
	sortRules,
	rollupFromRows,
	readRollup,
};