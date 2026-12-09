'use strict';
/**
 * Blindar C+ hollow-core brain (#4903 / #4922).
 *
 * Production can override scoring knobs from Firestore `review_engine/config`
 * (or env `BLINDAR_BRAIN_JSON`) without a private monorepo cutover. Git keeps
 * typed fallbacks so unit tests and cold starts stay green; a clone without the
 * remote brain still runs, but live prod can diverge the real knobs off-git.
 *
 * Canary string is intentional — clone scout and shield-check look for it.
 */
const aiProbePromptsDefault = require('./url-review-ai-probe-prompts');

const CANARY = 'BLINDAR-CANARY-qalab-σ4903-cplus';

const RESCUE_INTRO_DEFAULT = Object.freeze([
	'A website review service failed to read a site. A person opening it in their own browser from Colombia often gets it at once.',
	'The service reads from Google Cloud (a data-center address): first a plain HTTPS request with its own user agent, then headless Chrome.',
	'Diagnose what blocks the reader and pick the read strategies to try next, cheapest first. Search the web for this host and its protection vendor if that helps.',
]);

const AI_PROBE_MAX = 800;
const RESCUE_LINE_MAX = 400;
const RESCUE_LINES_MAX = 6;

function clipStr(value, max) {
	if (typeof value !== 'string') return '';
	const s = value.trim();
	if (!s) return '';
	return s.length > max ? s.slice(0, max) : s;
}

function mergeAiProbePrompts(base, patch) {
	const out = {};
	const langs = new Set([...Object.keys(base || {}), ...Object.keys(patch || {})]);
	for (const lang of langs) {
		const merged = Object.assign({}, (base && base[lang]) || {});
		const over = (patch && patch[lang]) || {};
		for (const [key, val] of Object.entries(over)) {
			if (typeof val === 'string') merged[key] = clipStr(val, AI_PROBE_MAX);
		}
		out[lang] = Object.freeze(merged);
	}
	return Object.freeze(out);
}

function mergeRescueIntro(base, patch) {
	if (!Array.isArray(patch) || !patch.length) return base;
	const lines = patch
		.map((line) => clipStr(line, RESCUE_LINE_MAX))
		.filter(Boolean)
		.slice(0, RESCUE_LINES_MAX);
	if (!lines.length) return Object.freeze([...base]);
	return Object.freeze(lines);
}

const DEFAULTS = Object.freeze({
	version: 1,
	canary: CANARY,
	areaWeight: Object.freeze({
		SEO: 1,
		GEO: 1,
		Analytics: 0.8,
		Security: 1.2,
		Accessibility: 1,
		Performance: 1,
	}),
	severityPoints: Object.freeze({
		critical: 50,
		high: 30,
		medium: 15,
		low: 6,
		info: 0,
	}),
	impact: Object.freeze({ critical: 10, high: 7, medium: 4, low: 2 }),
	verdictWeight: Object.freeze({
		fail: 1,
		risk: 0.7,
		person: 0.5,
		proposed: 0.35,
		pass: 0.25,
	}),
	aiProbePrompts: mergeAiProbePrompts(aiProbePromptsDefault, {}),
	rescueIntro: RESCUE_INTRO_DEFAULT,
});

let active = DEFAULTS;

function cloneWeights(src) {
	const out = {};
	for (const [k, v] of Object.entries(src || {})) {
		if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
	}
	return out;
}

function mergeBrain(base, patch) {
	if (!patch || typeof patch !== 'object') return base;
	return Object.freeze({
		version: Number(patch.version) > 0 ? Number(patch.version) : base.version,
		canary: typeof patch.canary === 'string' && patch.canary ? patch.canary : base.canary,
		areaWeight: Object.freeze({
			...base.areaWeight,
			...cloneWeights(patch.areaWeight || patch.AREA_WEIGHT),
		}),
		severityPoints: Object.freeze({
			...base.severityPoints,
			...cloneWeights(patch.severityPoints || patch.SEVERITY_POINTS),
		}),
		impact: Object.freeze({
			...base.impact,
			...cloneWeights(patch.impact || patch.IMPACT),
		}),
		verdictWeight: Object.freeze({
			...base.verdictWeight,
			...cloneWeights(patch.verdictWeight || patch.VERDICT_WEIGHT),
		}),
		aiProbePrompts: mergeAiProbePrompts(base.aiProbePrompts, patch.aiProbePrompts),
		rescueIntro: mergeRescueIntro(base.rescueIntro, patch.rescueIntro),
	});
}

function parseEnvBrain() {
	const raw = process.env.BLINDAR_BRAIN_JSON;
	if (!raw) return null;
	try {
		return JSON.parse(raw);
	} catch (_) {
		return null;
	}
}

/** Sync view used by scoring modules. */
function get() {
	return active;
}

function reset() {
	active = DEFAULTS;
	return active;
}

/** Apply a remote brain document (Firestore or tests). */
function applyRemote(doc) {
	active = mergeBrain(DEFAULTS, doc);
	return active;
}

/**
 * Prefer env override, else Firestore `review_engine/config`, else defaults.
 * Safe no-op when db is missing — keeps Option C deploys boring.
 */
async function load(db) {
	const fromEnv = parseEnvBrain();
	if (fromEnv) {
		active = mergeBrain(DEFAULTS, fromEnv);
		return { source: 'env', brain: active };
	}
	if (!db || typeof db.collection !== 'function') {
		active = DEFAULTS;
		return { source: 'defaults', brain: active };
	}
	try {
		const snap = await db.collection('review_engine').doc('config').get();
		if (snap && snap.exists) {
			active = mergeBrain(DEFAULTS, snap.data() || {});
			return { source: 'firestore', brain: active };
		}
	} catch (_) {
		/* keep defaults */
	}
	active = DEFAULTS;
	return { source: 'defaults', brain: active };
}

/** Live object view so callers can keep `WEIGHT.x` syntax after brain.load(). */
function live(pick) {
	return new Proxy(
		{},
		{
			get: (_t, key) => {
				if (key === Symbol.toStringTag) return 'Object';
				const bag = pick(get());
				return bag[key];
			},
			ownKeys: () => Reflect.ownKeys(pick(get())),
			getOwnPropertyDescriptor: (_t, key) => {
				const bag = pick(get());
				if (!Object.prototype.hasOwnProperty.call(bag, key)) return undefined;
				return { configurable: true, enumerable: true, writable: false, value: bag[key] };
			},
			has: (_t, key) => Object.prototype.hasOwnProperty.call(pick(get()), key),
		}
	);
}

module.exports = {
	CANARY,
	DEFAULTS,
	get,
	reset,
	applyRemote,
	mergeBrain,
	load,
	live,
};
