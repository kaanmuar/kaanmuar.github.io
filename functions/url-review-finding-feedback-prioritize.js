'use strict';

/**
 * Soft priority demotion from desk ruleStats (#5016, refs #4694 / #4900).
 * Lowers triage order for rules with enough mute / false-positive feedback; never drops findings.
 */

const confidence = require('./url-review-confidence');
const rollup = require('./url-review-finding-feedback-rollup');

const ENV_KEY = 'URL_REVIEW_RULESTATS_DEMOTE';
const CACHE_MS = 15 * 60 * 1000;
const DEFAULT_MIN_VOTES = 3;
const DEFAULT_MIN_FPR = 0.55;
const MIN_MULTIPLIER = 0.35;

const SEVERITY_RANK = { critical: 5, high: 4, medium: 3, low: 2, info: 1 };

let cache = { at: 0, map: null };

function truthy(value) {
	if (value === true || value === 1) return true;
	const text = String(value == null ? '' : value)
		.trim()
		.toLowerCase();
	return text === '1' || text === 'true' || text === 'yes' || text === 'on';
}

/** Opt-in via URL_REVIEW_RULESTATS_DEMOTE=1 (or hooks.ruleStatsDemote). */
function enabled(options) {
	const opts = options || {};
	if (opts.enabled === false) return false;
	const env = opts.env || process.env;
	if (Object.prototype.hasOwnProperty.call(env, ENV_KEY) && !truthy(env[ENV_KEY])) return false;
	if (opts.enabled === true || opts.force === true) return true;
	const hooks = opts.hooks || {};
	if (hooks.ruleStatsDemote === true) return true;
	if (hooks.ruleStatsDemote && hooks.ruleStatsDemote.enabled === true) return true;
	return truthy(env[ENV_KEY]);
}

function demoteMultiplier(entry, options) {
	const opts = options || {};
	const minVotes = Number.isFinite(opts.minVotes) ? opts.minVotes : DEFAULT_MIN_VOTES;
	const minFpr = Number.isFinite(opts.minFpr) ? opts.minFpr : DEFAULT_MIN_FPR;
	if (!entry || (entry.total || 0) < minVotes) return 1;
	const signal = entry.fprStub != null ? entry.fprStub : entry.rate || 0;
	if (signal < minFpr) return 1;
	const span = Math.max(0.001, 1 - minFpr);
	const t = Math.min(1, (signal - minFpr) / span);
	return Math.round((1 - t * (1 - MIN_MULTIPLIER)) * 1000) / 1000;
}

function compareActionable(a, b) {
	return (
		(b.priority || 0) - (a.priority || 0) ||
		(b.impactScore || 0) - (a.impactScore || 0) ||
		(SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0) ||
		String(a.key || '').localeCompare(String(b.key || ''))
	);
}

/** Apply feedback demotion to actionable rows (mutates priority / impactScore). */
function applyToActionable(actionable, statsByRule, options) {
	const list = Array.isArray(actionable) ? actionable : [];
	const map = statsByRule && typeof statsByRule === 'object' ? statsByRule : null;
	if (!map || !Object.keys(map).length || !list.length) return list;
	let touched = false;
	list.forEach((item) => {
		const id = confidence.ruleIdOf(item && item.key);
		const mult = demoteMultiplier(id && map[id], options);
		if (mult >= 1) return;
		touched = true;
		if (item.priority != null) item.priority = Math.round(item.priority * mult * 10) / 10;
		if (item.impactScore != null) item.impactScore = Math.round(item.impactScore * mult * 10) / 10;
		item.feedbackDemote = mult;
	});
	if (!touched) return list;
	list.sort(compareActionable);
	list.forEach((item, index) => {
		item.rank = index + 1;
	});
	return list;
}

function rulesToMap(rules) {
	const map = {};
	(Array.isArray(rules) ? rules : []).forEach((row) => {
		const id = row && (row.ruleId || row.rule_id);
		if (id) map[id] = row;
	});
	return map;
}

async function loadStatsMap(db, options) {
	if (!db || typeof db.collection !== 'function') return null;
	const now = Date.now();
	if (cache.map && now - cache.at < CACHE_MS) return cache.map;
	const out = await rollup.readRollup(db, { limit: rollup.MAX_LIMIT });
	const map = rulesToMap(out.rules);
	cache = { at: now, map };
	return map;
}

/** Cached rollup stats when demotion is enabled and a Firestore handle is available. */
async function statsForRun(context) {
	const ctx = context || {};
	if (!enabled(ctx)) return null;
	if (ctx.stats != null) return ctx.stats;
	if (ctx.ruleFeedbackStats != null) return ctx.ruleFeedbackStats;
	return loadStatsMap(ctx.db || ctx.firestore, ctx);
}

function clearCacheForTests() {
	cache = { at: 0, map: null };
}

module.exports = {
	ENV_KEY,
	DEFAULT_MIN_VOTES,
	DEFAULT_MIN_FPR,
	MIN_MULTIPLIER,
	enabled,
	demoteMultiplier,
	applyToActionable,
	rulesToMap,
	loadStatsMap,
	statsForRun,
	clearCacheForTests,
};