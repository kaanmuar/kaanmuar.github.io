'use strict';
/*
 * Engagement network throttle (#5136): circuit breaker so we stop planning likes/reposts/follows/replies
 * into a network that is failing hard (suspended, 401/403, repeated act failures) instead of stacking
 * "planned" work that never lands. Pure helpers + a small Firestore record under engagement_private/<net>.
 *
 * Soft trip: ≥5 failures or >60% failure rate across ≥5 attempts in a 60-minute window → plan budget 0.
 * Hard trip: 401/403 / suspended / action-block signal → 24h freeze.
 * Recovery: after cooldown, one probe action; success ramps to 50% then 100%.
 */
const HOUR = 3600000;
const SOFT_WINDOW_MS = HOUR;
const SOFT_FAIL_N = 5;
const SOFT_FAIL_RATE = 0.6;
const SOFT_COOLDOWN_MS = 2 * HOUR;
const HARD_COOLDOWN_MS = 24 * HOUR;
const PROBE_BACKOFF_MS = 4 * HOUR;

const HARD_RE = /\b(suspended|account.?disabled|action.?block|challenge|checkpoint)\b/i;
const AUTH_RE = /\b(401|403|forbidden|unauthorized|login.?required)\b/i;
const SEARCH_SOFT_RE = /search soft-block/i;

const clip = (v, n) =>
	String(v == null ? '' : v)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, n || 200);

/** True when the error message is a hard account / auth block. */
function isHard(message) {
	return HARD_RE.test(String(message || ''));
}
function isAuth(message) {
	return AUTH_RE.test(String(message || ''));
}

/**
 * Normalize a stored throttle doc (or {}) with defaults.
 * Shape: { fails, ok, windowAt, trippedAt, hard, cooldownUntil, probeAt, halfOpen }
 */
function state(doc) {
	const d = doc || {};
	return {
		fails: Number.isFinite(Number(d.fails)) && Number(d.fails) >= 0 ? Math.floor(Number(d.fails)) : 0,
		ok: Number.isFinite(Number(d.ok)) && Number(d.ok) >= 0 ? Math.floor(Number(d.ok)) : 0,
		windowAt: String(d.windowAt || ''),
		trippedAt: String(d.trippedAt || ''),
		hard: d.hard === true,
		cooldownUntil: String(d.cooldownUntil || ''),
		probeAt: String(d.probeAt || ''),
		halfOpen: d.halfOpen === true,
	};
}

function windowFresh(s, now) {
	const at = Date.parse(s.windowAt);
	return Number.isFinite(at) && now - at < SOFT_WINDOW_MS;
}

function cooling(s, now) {
	const until = Date.parse(s.cooldownUntil);
	return Number.isFinite(until) && until > now;
}

/**
 * Should we refuse to plan this action on the network?
 * Returns "" when open, or a short skip/status reason: "throttled" | "throttled_hard" | "throttle_probe".
 * When reason is "throttle_probe", the caller may plan exactly one probe action.
 */
function blockReason(doc, now) {
	const s = state(doc);
	const t = Number(now) || Date.now();
	if (cooling(s, t)) return s.hard ? 'throttled_hard' : 'throttled';
	if (s.halfOpen) return 'throttle_probe';
	if (!windowFresh(s, t)) return '';
	const attempts = s.fails + s.ok;
	if (s.fails >= SOFT_FAIL_N && attempts >= SOFT_FAIL_N && s.fails / attempts > SOFT_FAIL_RATE) return 'throttled';
	return '';
}

/** Cap multiplier while half-open after a successful probe: 0.5, else 1 (or 0 when blocked). */
function budgetFactor(doc, now) {
	const reason = blockReason(doc, now);
	if (reason === 'throttled' || reason === 'throttled_hard') return 0;
	if (reason === 'throttle_probe') return 0; // caller allows one explicit probe
	const s = state(doc);
	if (s.halfOpen && s.ok > 0 && !cooling(s, now)) return 0.5;
	return 1;
}

/** Apply a failure: bump window counters and maybe trip. Returns the next state object. */
function onFailure(doc, message, now) {
	const t = Number(now) || Date.now();
	const at = new Date(t).toISOString();
	let s = state(doc);
	if (!windowFresh(s, t)) s = Object.assign(s, { fails: 0, ok: 0, windowAt: at });
	s.fails += 1;
	const hard = isHard(message);
	const auth = AUTH_RE.test(String(message || ''));
	const attempts = s.fails + s.ok;
	const softTrip =
		auth ||
		SEARCH_SOFT_RE.test(String(message || '')) ||
		(s.fails >= SOFT_FAIL_N && attempts >= SOFT_FAIL_N && s.fails / attempts > SOFT_FAIL_RATE);
	if (hard) {
		s.hard = true;
		s.trippedAt = at;
		s.cooldownUntil = new Date(t + HARD_COOLDOWN_MS).toISOString();
		s.halfOpen = false;
		s.probeAt = '';
	} else if (softTrip || s.halfOpen) {
		const backoff = s.halfOpen ? PROBE_BACKOFF_MS : SOFT_COOLDOWN_MS;
		s.hard = false;
		s.trippedAt = at;
		s.cooldownUntil = new Date(t + backoff).toISOString();
		s.halfOpen = false;
		s.probeAt = '';
	}
	return s;
}

/** Apply a success: reset soft window or open half → recover. */
function onSuccess(doc, now) {
	const t = Number(now) || Date.now();
	const at = new Date(t).toISOString();
	let s = state(doc);
	if (cooling(s, t) && !s.halfOpen) return s; // still frozen; ignore stray success
	if (!windowFresh(s, t)) s = Object.assign(s, { fails: 0, ok: 0, windowAt: at });
	s.ok += 1;
	if (s.halfOpen || s.probeAt) {
		// Successful probe → half capacity for a while (tracked via halfOpen + ok).
		s.halfOpen = true;
		s.probeAt = '';
		s.cooldownUntil = '';
		s.hard = false;
		if (s.ok >= 3) {
			s.halfOpen = false;
			s.fails = 0;
			s.ok = 0;
			s.windowAt = at;
		}
	} else if (s.fails > 0 && s.ok >= s.fails) {
		s.fails = 0;
		s.ok = 0;
		s.windowAt = at;
	}
	return s;
}

/** Move a cooled-down trip into half-open probe mode. */
function maybeOpenProbe(doc, now) {
	const t = Number(now) || Date.now();
	const s = state(doc);
	const until = Date.parse(s.cooldownUntil);
	if (!Number.isFinite(until) || until > t) return s;
	if (!s.trippedAt && !s.hard) return s;
	return Object.assign(s, {
		cooldownUntil: '',
		halfOpen: true,
		probeAt: new Date(t).toISOString(),
		fails: 0,
		ok: 0,
		windowAt: new Date(t).toISOString(),
	});
}

/**
 * Build a health map from engagement_private docs: { network: throttleState }.
 * privateDocs: { [network]: data } including optional .throttle and .error/.errorAt.
 */
function healthFromPrivate(privateDocs, now) {
	const t = Number(now) || Date.now();
	const out = {};
	Object.entries(privateDocs || {}).forEach(([network, data]) => {
		let s = maybeOpenProbe(state((data || {}).throttle), t);
		// A fresh hard poster error with no throttle yet still trips.
		if ((data || {}).error && isHard(data.error)) {
			const errAt = Date.parse(data.errorAt);
			if (Number.isFinite(errAt) && t - errAt < HARD_COOLDOWN_MS) {
				s = onFailure(s, data.error, errAt);
			}
		}
		out[network] = s;
	});
	return out;
}

/** Persist patch for engagement_private/<network>.throttle (merge). */
function privatePatch(next) {
	return { throttle: state(next), throttleAt: new Date().toISOString() };
}

module.exports = {
	SOFT_WINDOW_MS,
	SOFT_FAIL_N,
	SOFT_FAIL_RATE,
	SOFT_COOLDOWN_MS,
	HARD_COOLDOWN_MS,
	PROBE_BACKOFF_MS,
	isHard,
	isAuth,
	state,
	blockReason,
	budgetFactor,
	onFailure,
	onSuccess,
	maybeOpenProbe,
	healthFromPrivate,
	privatePatch,
	clip,
};
