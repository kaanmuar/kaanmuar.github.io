'use strict';

/* Shared Playwright capture_bundle.zip shape for non-cyber lanes (#4984 / parent #4904).
   Pure helpers only — browser boot and zip I/O wire in later PRs (#4981 / #4947). */

const PARTS = Object.freeze(['dom', 'har', 'storage', 'console', 'screenshots']);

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

function validateDom(dom, errors) {
	if (dom == null) return;
	if (!isPlainObject(dom)) {
		errors.push('dom must be null or an object');
		return;
	}
	if (dom.html != null && typeof dom.html !== 'string') errors.push('dom.html must be a string when set');
	if (dom.url != null && typeof dom.url !== 'string') errors.push('dom.url must be a string when set');
}

function validateHar(har, errors) {
	if (har == null) return;
	if (!isPlainObject(har)) {
		errors.push('har must be null or an object');
		return;
	}
	if (har.log != null && !isPlainObject(har.log)) errors.push('har.log must be an object when set');
}

function validateStorage(storage, errors) {
	if (!isPlainObject(storage)) {
		errors.push('storage must be an object');
		return;
	}
	for (const key of ['cookies', 'local', 'session']) {
		if (storage[key] != null && !Array.isArray(storage[key])) errors.push(`storage.${key} must be an array`);
	}
}

function validateConsole(entries, errors) {
	if (!Array.isArray(entries)) {
		errors.push('console must be an array');
		return;
	}
	for (let i = 0; i < entries.length; i++) {
		const row = entries[i];
		if (!isPlainObject(row)) errors.push(`console[${i}] must be an object`);
		else if (row.type != null && typeof row.type !== 'string') errors.push(`console[${i}].type must be a string`);
	}
}

function validateScreenshots(shots, errors) {
	if (!Array.isArray(shots)) {
		errors.push('screenshots must be an array');
		return;
	}
	for (let i = 0; i < shots.length; i++) {
		const row = shots[i];
		if (!isPlainObject(row)) errors.push(`screenshots[${i}] must be an object`);
		else if (row.name != null && typeof row.name !== 'string') errors.push(`screenshots[${i}].name must be a string`);
	}
}

/** @returns {{ ok: boolean, errors: string[] }} */
function validate(bundle) {
	const errors = [];
	if (!isPlainObject(bundle)) {
		return { ok: false, errors: ['bundle must be an object'] };
	}
	for (const part of PARTS) {
		if (!Object.prototype.hasOwnProperty.call(bundle, part)) errors.push(`missing key: ${part}`);
	}
	validateDom(bundle.dom, errors);
	validateHar(bundle.har, errors);
	validateStorage(bundle.storage, errors);
	validateConsole(bundle.console, errors);
	validateScreenshots(bundle.screenshots, errors);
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

module.exports = {
	PARTS,
	LANES,
	DEFAULT_LANE_HINTS,
	emptyBundle,
	validate,
	mergeLaneHints,
};