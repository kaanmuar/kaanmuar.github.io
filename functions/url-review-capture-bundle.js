'use strict';

/* Shared Playwright capture_bundle.zip shape for non-cyber lanes (#4984 / parent #4904).
   Pure helpers only — browser boot and zip I/O wire in later PRs (#4981 / #4947). */

const BUNDLE_VERSION = 1;

const PARTS = Object.freeze(['dom', 'har', 'storage', 'console', 'screenshots']);

const REQUIRED_KEYS = Object.freeze(['version', ...PARTS]);

const LANES = Object.freeze(['seo', 'geo', 'forms', 'privacy', 'media', 'perf']);

/** Default artifact subsets each lane may read from a bundle (extensible via mergeLaneHints). */
const DEFAULT_LANE_HINTS = Object.freeze({
	seo: ['dom'],
	geo: ['dom'],
	forms: ['dom'],
	privacy: ['storage', 'har'],
	media: ['dom', 'screenshots'],
	perf: ['dom', 'har', 'console'],
});

function emptyBundle() {
	return {
		version: BUNDLE_VERSION,
		dom: null,
		har: null,
		storage: { cookies: [], local: [], session: [] },
		console: [],
		screenshots: [],
	};
}

function isPlainObject(value) {
	return value != null && typeof value === 'object' && !Array.isArray(value);
}

function pushError(errors, type, path, message) {
	errors.push({ type, path, message });
}

function partPopulated(bundle, part) {
	if (!bundle || !isPlainObject(bundle)) return false;
	switch (part) {
		case 'dom':
			return isPlainObject(bundle.dom) && bundle.dom.html != null && String(bundle.dom.html).length > 0;
		case 'har':
			return (
				isPlainObject(bundle.har) &&
				isPlainObject(bundle.har.log) &&
				Array.isArray(bundle.har.log.entries) &&
				bundle.har.log.entries.length > 0
			);
		case 'storage': {
			const storage = bundle.storage;
			if (!isPlainObject(storage)) return false;
			return ['cookies', 'local', 'session'].some((key) => Array.isArray(storage[key]) && storage[key].length > 0);
		}
		case 'console':
			return Array.isArray(bundle.console) && bundle.console.length > 0;
		case 'screenshots':
			return Array.isArray(bundle.screenshots) && bundle.screenshots.length > 0;
		default:
			return false;
	}
}

function validateDom(dom, errors) {
	if (dom == null) return;
	if (!isPlainObject(dom)) {
		pushError(errors, 'invalid_type', 'dom', 'dom must be null or an object');
		return;
	}
	if (dom.html != null && typeof dom.html !== 'string') pushError(errors, 'invalid_type', 'dom.html', 'dom.html must be a string when set');
	if (dom.url != null && typeof dom.url !== 'string') pushError(errors, 'invalid_type', 'dom.url', 'dom.url must be a string when set');
}

function validateHar(har, errors) {
	if (har == null) return;
	if (!isPlainObject(har)) {
		pushError(errors, 'invalid_type', 'har', 'har must be null or an object');
		return;
	}
	if (har.log != null && !isPlainObject(har.log)) pushError(errors, 'invalid_type', 'har.log', 'har.log must be an object when set');
	if (har.log != null && isPlainObject(har.log) && har.log.entries != null && !Array.isArray(har.log.entries))
		pushError(errors, 'invalid_type', 'har.log.entries', 'har.log.entries must be an array when set');
}

function validateStorage(storage, errors) {
	if (!isPlainObject(storage)) {
		pushError(errors, 'invalid_type', 'storage', 'storage must be an object');
		return;
	}
	for (const key of ['cookies', 'local', 'session']) {
		if (storage[key] == null) pushError(errors, 'missing_key', `storage.${key}`, `storage.${key} is required`);
		else if (!Array.isArray(storage[key])) pushError(errors, 'invalid_type', `storage.${key}`, `storage.${key} must be an array`);
	}
}

function validateConsole(entries, errors) {
	if (!Array.isArray(entries)) {
		pushError(errors, 'invalid_type', 'console', 'console must be an array');
		return;
	}
	for (let i = 0; i < entries.length; i++) {
		const row = entries[i];
		if (!isPlainObject(row)) pushError(errors, 'invalid_type', `console[${i}]`, `console[${i}] must be an object`);
		else if (row.type != null && typeof row.type !== 'string')
			pushError(errors, 'invalid_type', `console[${i}].type`, `console[${i}].type must be a string`);
	}
}

function validateScreenshots(shots, errors) {
	if (!Array.isArray(shots)) {
		pushError(errors, 'invalid_type', 'screenshots', 'screenshots must be an array');
		return;
	}
	for (let i = 0; i < shots.length; i++) {
		const row = shots[i];
		if (!isPlainObject(row)) pushError(errors, 'invalid_type', `screenshots[${i}]`, `screenshots[${i}] must be an object`);
		else if (row.name != null && typeof row.name !== 'string')
			pushError(errors, 'invalid_type', `screenshots[${i}].name`, `screenshots[${i}].name must be a string`);
	}
}

function validateVersion(version, errors) {
	if (typeof version !== 'number' || !Number.isInteger(version)) {
		pushError(errors, 'invalid_type', 'version', 'version must be an integer');
		return;
	}
	if (version !== BUNDLE_VERSION) {
		pushError(errors, 'unsupported_version', 'version', `version must be ${BUNDLE_VERSION}`);
	}
}

/** @returns {{ ok: boolean, errors: Array<{ type: string, path: string, message: string }> }} */
function validate(bundle) {
	const errors = [];
	if (!isPlainObject(bundle)) {
		return { ok: false, errors: [{ type: 'invalid_type', path: '', message: 'bundle must be an object' }] };
	}
	for (const key of REQUIRED_KEYS) {
		if (!Object.prototype.hasOwnProperty.call(bundle, key)) pushError(errors, 'missing_key', key, `missing key: ${key}`);
	}
	if (Object.prototype.hasOwnProperty.call(bundle, 'version')) validateVersion(bundle.version, errors);

	validateDom(bundle.dom, errors);
	validateHar(bundle.har, errors);
	if (Object.prototype.hasOwnProperty.call(bundle, 'storage')) validateStorage(bundle.storage, errors);
	if (Object.prototype.hasOwnProperty.call(bundle, 'console')) validateConsole(bundle.console, errors);
	if (Object.prototype.hasOwnProperty.call(bundle, 'screenshots')) validateScreenshots(bundle.screenshots, errors);
	return { ok: errors.length === 0, errors };
}

function normLane(lane) {
	return String(lane == null ? '' : lane)
		.trim()
		.toLowerCase();
}

function normParts(parts) {
	if (!Array.isArray(parts)) return [];
	const out = [];
	const seen = new Set();
	for (const raw of parts) {
		const part = String(raw == null ? '' : raw)
			.trim()
			.toLowerCase();
		if (!part || !PARTS.includes(part) || seen.has(part)) continue;
		seen.add(part);
		out.push(part);
	}
	return out;
}

/** Union lane → artifact lists from defaults and any hint maps (later wins on order, deduped). */
function mergeLaneHints(...sources) {
	const merged = {};
	const lanes = new Set(LANES);
	for (const src of sources) {
		if (!isPlainObject(src)) continue;
		for (const lane of Object.keys(src)) lanes.add(normLane(lane));
	}
	for (const lane of lanes) {
		if (!lane) continue;
		const acc = new Set();
		for (const src of sources) {
			if (!isPlainObject(src)) continue;
			const direct = src[lane];
			const keyed = src[normLane(lane)];
			for (const list of [direct, keyed]) {
				for (const part of normParts(list)) acc.add(part);
			}
		}
		if (acc.size) merged[lane] = PARTS.filter((part) => acc.has(part));
	}
	return merged;
}

/** JSON-friendly rollup for logs and lane readiness (#4984). */
function summarize(bundle) {
	const validation = validate(bundle);
	const warnings = [];
	const counts = {
		domHtmlChars: 0,
		harEntries: 0,
		cookies: 0,
		local: 0,
		session: 0,
		console: 0,
		screenshots: 0,
	};

	if (isPlainObject(bundle)) {
		if (isPlainObject(bundle.dom) && typeof bundle.dom.html === 'string') counts.domHtmlChars = bundle.dom.html.length;
		if (isPlainObject(bundle.har) && isPlainObject(bundle.har.log) && Array.isArray(bundle.har.log.entries))
			counts.harEntries = bundle.har.log.entries.length;
		if (isPlainObject(bundle.storage)) {
			for (const key of ['cookies', 'local', 'session']) {
				if (Array.isArray(bundle.storage[key])) counts[key] = bundle.storage[key].length;
			}
		}
		if (Array.isArray(bundle.console)) counts.console = bundle.console.length;
		if (Array.isArray(bundle.screenshots)) counts.screenshots = bundle.screenshots.length;
	}

	if (!validation.ok) warnings.push(`bundle invalid (${validation.errors.length} validation error(s))`);

	const hints = mergeLaneHints(DEFAULT_LANE_HINTS);
	const lanes = {};
	for (const lane of LANES) {
		const parts = hints[lane] || [];
		const missing = parts.filter((part) => !partPopulated(bundle, part));
		const ready = parts.length > 0 && missing.length === 0;
		lanes[lane] = { parts, ready, missing };
		if (validation.ok && parts.length && missing.length) {
			warnings.push(`${lane} lane missing populated: ${missing.join(', ')}`);
		}
	}

	return { ok: validation.ok, lanes, counts, warnings };
}

module.exports = {
	BUNDLE_VERSION,
	PARTS,
	REQUIRED_KEYS,
	LANES,
	DEFAULT_LANE_HINTS,
	emptyBundle,
	validate,
	summarize,
	mergeLaneHints,
};