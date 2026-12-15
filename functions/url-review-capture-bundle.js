'use strict';

/* Shared Playwright capture_bundle.zip shape for non-cyber lanes (#4984 / parent #4904).
   Pure helpers only — browser boot and zip I/O wire in later PRs (#4981 / #4947). */

const BUNDLE_VERSION = 1;

const MAX_CAPTURE_REDIRECT_HOPS = 5;
const CAPTURE_DOM_HTML_MAX = 2000000;
const CAPTURE_FETCH_BODY_MAX = 2000000;
const CAPTURE_RESPONSE_HEADERS_MAX = 65536;
const CAPTURE_REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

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
	if (dom.html != null && typeof dom.html !== 'string')
		pushError(errors, 'invalid_type', 'dom.html', 'dom.html must be a string when set');
	if (dom.url != null && typeof dom.url !== 'string')
		pushError(errors, 'invalid_type', 'dom.url', 'dom.url must be a string when set');
}

function validateHar(har, errors) {
	if (har == null) return;
	if (!isPlainObject(har)) {
		pushError(errors, 'invalid_type', 'har', 'har must be null or an object');
		return;
	}
	if (har.log != null && !isPlainObject(har.log))
		pushError(errors, 'invalid_type', 'har.log', 'har.log must be an object when set');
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
		else if (!Array.isArray(storage[key]))
			pushError(errors, 'invalid_type', `storage.${key}`, `storage.${key} must be an array`);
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
		if (!isPlainObject(row))
			pushError(errors, 'invalid_type', `screenshots[${i}]`, `screenshots[${i}] must be an object`);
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
		if (!Object.prototype.hasOwnProperty.call(bundle, key))
			pushError(errors, 'missing_key', key, `missing key: ${key}`);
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

const { toHar } = require('./url-review-har');

const SHOT_META = Object.freeze([
	['desktop', 'desktop.jpg', 640, 400],
	['mobile', 'mobile.jpg', 390, 844],
	['tablet', 'tablet.jpg', 384, 512],
]);

/** Map recorder console/page errors to bundle console rows. */
function consoleRowsFromRecorder(rec) {
	const samples = (rec && rec.state && rec.state.errors) || [];
	return samples.map((text) => ({ type: 'error', text: String(text) }));
}

/** First-party cookies plus local/session key names from the start page (one evaluate). */
async function storageFromPage(page, cookies) {
	const storage = { cookies: Array.isArray(cookies) ? cookies : [], local: [], session: [] };
	if (!page || typeof page.evaluate !== 'function') return storage;
	try {
		const rows = await page.evaluate(() => {
			const read = (store) => {
				const out = [];
				try {
					for (let i = 0; i < store.length && out.length < 50; i++) {
						const key = store.key(i);
						if (key) out.push({ key: String(key).slice(0, 80) });
					}
				} catch (error) {
					/* cross-origin frame */
				}
				return out;
			};
			return { local: read(localStorage), session: read(sessionStorage) };
		});
		if (rows && Array.isArray(rows.local)) storage.local = rows.local;
		if (rows && Array.isArray(rows.session)) storage.session = rows.session;
	} catch (error) {
		/* keep cookies only */
	}
	return storage;
}

function harFromWaterfall(waterfall, title) {
	let entries = [];
	if (waterfall && typeof waterfall.entries === 'function') entries = waterfall.entries();
	else if (Array.isArray(waterfall)) entries = waterfall;
	if (!entries.length) return null;
	return toHar(entries, { title: title || '' });
}

function domFromBrowserStart(start) {
	if (!start || !isPlainObject(start)) return null;
	let html = start.html != null ? String(start.html) : '';
	const url = start.finalUrl || start.url || '';
	if (!html.length && !url) return null;
	let htmlCut = false;
	if (html.length > CAPTURE_DOM_HTML_MAX) {
		html = html.slice(0, CAPTURE_DOM_HTML_MAX);
		htmlCut = true;
	}
	const dom = { html, url: String(url) };
	if (htmlCut || start.htmlCut) dom.htmlCut = true;
	return dom;
}

function headerBytes(headers) {
	if (!headers) return 0;
	let size = 0;
	if (typeof headers.entries === 'function') {
		for (const [key, value] of headers.entries()) size += String(key).length + String(value).length + 4;
		return size;
	}
	if (typeof headers.get === 'function' && typeof headers.forEach === 'function') {
		headers.forEach((value, key) => {
			size += String(key).length + String(value).length + 4;
		});
	}
	return size;
}

function nextCaptureUrl(location, current, normalizeUrlFn) {
	const step = new URL(location, current);
	if (step.protocol === 'http:') step.protocol = 'https:';
	return normalizeUrlFn(step.toString());
}

async function publicHost(hostname, assertPublicFn) {
	await assertPublicFn(hostname);
}

/** Rebuild an https URL from a validated URL object so request-forgery taint stops at assertPublic (#5293 / CodeQL). */
function publicHttpsHref(urlObj) {
	if (!urlObj || typeof urlObj.hostname !== 'string' || !urlObj.hostname) throw new Error('missing host');
	const proto = String(urlObj.protocol || '');
	if (proto !== 'https:' && proto !== 'http:') throw new Error('http(s) only');
	const path = String(urlObj.pathname || '/') + String(urlObj.search || '');
	const port = urlObj.port ? ':' + urlObj.port : '';
	return 'https://' + urlObj.hostname + port + path;
}

/** Manual redirect follower for dom-only capture fetches — caps hops and re-checks each public target. */
async function fetchCaptureUrl(rawUrl, options) {
	const opts = options || {};
	const fetchFn = opts.fetch || globalThis.fetch;
	if (typeof fetchFn !== 'function' || !rawUrl) return { ok: false, reason: 'no-fetch' };
	const core = opts.core || require('./url-review-core');
	const normalizeUrlFn = opts.normalizeUrl || core.normalizeUrl;
	const assertPublicFn = opts.assertPublic || core.assertPublic;
	const timeoutMs = opts.timeoutMs || 30000;
	let current;
	try {
		current = normalizeUrlFn(rawUrl);
	} catch (error) {
		return { ok: false, reason: 'invalid-url', message: String((error && error.message) || error).slice(0, 120) };
	}
	try {
		await publicHost(current.hostname, assertPublicFn);
	} catch (error) {
		return { ok: false, reason: 'private-target', message: String((error && error.message) || error).slice(0, 120) };
	}
	for (let hop = 0; hop <= MAX_CAPTURE_REDIRECT_HOPS; hop += 1) {
		let res;
		let href;
		try {
			href = publicHttpsHref(current);
		} catch (error) {
			return {
				ok: false,
				reason: 'invalid-url',
				message: String((error && error.message) || error).slice(0, 120),
				hops: hop,
			};
		}
		try {
			res = await fetchFn(href, { signal: AbortSignal.timeout(timeoutMs), redirect: 'manual', headers: opts.headers });
		} catch (error) {
			return {
				ok: false,
				reason: 'fetch-error',
				error: String((error && error.message) || error).slice(0, 120),
				hops: hop,
			};
		}
		const status = res.status || 0;
		if (headerBytes(res.headers) > CAPTURE_RESPONSE_HEADERS_MAX) {
			return { ok: false, reason: 'oversized-headers', hops: hop, status };
		}
		if (CAPTURE_REDIRECT_STATUS.has(status)) {
			const location = res.headers && res.headers.get && res.headers.get('location');
			if (!location) return { ok: false, reason: 'redirect-no-location', hops: hop, status };
			let next;
			try {
				next = nextCaptureUrl(location, current, normalizeUrlFn);
			} catch (error) {
				return {
					ok: false,
					reason: 'redirect-invalid',
					hops: hop,
					message: String((error && error.message) || error).slice(0, 120),
				};
			}
			try {
				await publicHost(next.hostname, assertPublicFn);
			} catch (error) {
				return {
					ok: false,
					reason: 'redirect-private',
					hops: hop + 1,
					message: String((error && error.message) || error).slice(0, 120),
				};
			}
			current = next;
			continue;
		}
		let ctype = '';
		if (res.headers && typeof res.headers.get === 'function') {
			ctype = String(res.headers.get('content-type') || '').toLowerCase();
		}
		let body = '';
		if (status >= 200 && status < 300 && (!ctype || ctype.includes('text/html') || ctype.includes('text/plain'))) {
			const len = Number(res.headers && res.headers.get && res.headers.get('content-length'));
			if (Number.isFinite(len) && len > CAPTURE_FETCH_BODY_MAX) {
				return { ok: false, reason: 'oversized-body', hops: hop, status };
			}
			try {
				const text = await res.text();
				if (text.length > CAPTURE_FETCH_BODY_MAX) {
					return { ok: false, reason: 'oversized-body', hops: hop, status };
				}
				body = text;
			} catch (error) {
				return {
					ok: false,
					reason: 'fetch-error',
					hops: hop,
					error: String((error && error.message) || error).slice(0, 120),
				};
			}
		}
		return { ok: status >= 200 && status < 300, status, url: current.toString(), body, hops: hop };
	}
	return { ok: false, reason: 'too-many-redirects', hops: MAX_CAPTURE_REDIRECT_HOPS + 1 };
}

function responseFromCapture(hit, url) {
	const status = hit.status || 0;
	const body = hit.body || '';
	return {
		ok: hit.ok,
		status,
		headers: { get: () => null },
		text: async () => body,
		json: async () => JSON.parse(body || '{}'),
		url: hit.url || url,
	};
}

/** fetch-like wrapper: GET/HEAD use fetchCaptureUrl; other methods pin assertPublic and refuse redirects (#5099). */
function outboundFetch(fetchFn, options) {
	const opts = options || {};
	const baseFetch = fetchFn || globalThis.fetch;
	if (typeof baseFetch !== 'function') return null;
	const core = opts.core || require('./url-review-core');
	const assertPublicFn = opts.assertPublic || core.assertPublic;
	const normalizeUrlFn = opts.normalizeUrl || core.normalizeUrl;
	const timeoutMs = opts.timeoutMs || 30000;
	// JSON API GETs (Brave Search, etc.) must not go through page capture (#5114 / #5118).
	const direct = !!opts.direct;
	return async function guardedFetch(url, init) {
		const method = String((init && init.method) || 'GET').toUpperCase();
		const isGetLike = method === 'GET' || method === 'HEAD';
		if (!direct && isGetLike && !(init && init.body)) {
			const hit = await fetchCaptureUrl(url, {
				fetch: baseFetch,
				timeoutMs,
				assertPublic: assertPublicFn,
				normalizeUrl: normalizeUrlFn,
				headers: init && init.headers,
				core,
			});
			if (!hit.ok) return responseFromCapture(hit, url);
			return responseFromCapture(hit, url);
		}
		let target;
		try {
			target = normalizeUrlFn(url);
		} catch (error) {
			return { ok: false, status: 0, text: async () => '', json: async () => ({}) };
		}
		try {
			await publicHost(target.hostname, assertPublicFn);
		} catch (error) {
			return { ok: false, status: 0, text: async () => '', json: async () => ({}) };
		}
		let res;
		try {
			res = await baseFetch(target.toString(), Object.assign({}, init, { redirect: 'manual' }));
		} catch (error) {
			return { ok: false, status: 0, text: async () => '', json: async () => ({}) };
		}
		if (CAPTURE_REDIRECT_STATUS.has(res.status || 0)) {
			return { ok: false, status: res.status, text: async () => '', json: async () => ({}) };
		}
		return res;
	};
}

/** Metadata plus optional base64 JPEG payloads for zip packing. */
function screenshotsFromShots(shots) {
	if (!shots || !isPlainObject(shots)) return [];
	const out = [];
	for (const [key, name, width, height] of SHOT_META) {
		const dataUrl = shots[key];
		if (!dataUrl || typeof dataUrl !== 'string') continue;
		const match = /^data:image\/jpeg;base64,(.+)$/i.exec(dataUrl);
		const base64 = match ? match[1] : dataUrl.replace(/^data:[^,]+,/, '');
		out.push({ name, viewport: key, width, height, base64 });
	}
	return out;
}

/** Assemble the shared five-part bundle from an existing browser pass (no I/O). */
function bundleFromBrowserStart({ start, waterfall, consoleRows, storage, shots }) {
	const bundle = emptyBundle();
	bundle.dom = domFromBrowserStart(start);
	bundle.har = harFromWaterfall(waterfall != null ? waterfall : start && start.waterfall, start && start.finalPath);
	bundle.storage =
		storage && isPlainObject(storage) && Array.isArray(storage.cookies)
			? {
					cookies: storage.cookies,
					local: Array.isArray(storage.local) ? storage.local : [],
					session: Array.isArray(storage.session) ? storage.session : [],
				}
			: emptyBundle().storage;
	bundle.console = Array.isArray(consoleRows) ? consoleRows : [];
	bundle.screenshots = screenshotsFromShots(shots);
	return bundle;
}

function bundleJsonForZip(bundle) {
	return {
		version: bundle.version,
		dom: bundle.dom,
		har: bundle.har,
		storage: bundle.storage,
		console: bundle.console,
		screenshots: (bundle.screenshots || []).map((row) => {
			const { base64, ...meta } = row;
			return meta;
		}),
	};
}

/** Zip bundle.json plus screenshot files; returns base64 payload for optional report attachment. */
function packCaptureBundleZip(bundle) {
	const { strToU8, zipSync } = require('fflate');
	const files = Object.create(null);
	files['bundle.json'] = strToU8(JSON.stringify(bundleJsonForZip(bundle)));
	const entries = ['bundle.json'];
	for (const row of bundle.screenshots || []) {
		if (!row || !row.base64 || !row.name) continue;
		const path = 'screenshots/' + row.name;
		entries.push(path);
		files[path] = Buffer.from(String(row.base64), 'base64');
	}
	const zipped = zipSync(files, { level: 1 });
	const buffer = Buffer.from(zipped);
	return {
		bytes: buffer.length,
		base64: buffer.toString('base64'),
		entries,
		buffer,
	};
}

const CAPTURE_ZIP_BASE64_MAX = 400000;
const zipStorage = require('./url-review-capture-bundle-storage');

/** Inline base64, object-storage ref, or skipped — shared by attachCaptureBundleToResult and browse(). */
async function attachCaptureBundleZipToResult(result, raw, options) {
	const opts = options || {};
	if (!result || !isPlainObject(result)) return;
	try {
		const zip = (opts.packCaptureBundleZip || packCaptureBundleZip)(raw);
		if (zip.base64.length <= CAPTURE_ZIP_BASE64_MAX) {
			result.captureBundleZip = { bytes: zip.bytes, base64: zip.base64, entries: zip.entries };
			delete result.captureBundleZipRef;
			delete result.captureBundleZipSkipped;
			return;
		}
		const storage = opts.storage != null ? opts.storage : zipStorage.storageFromFirebase();
		const save = opts.saveCaptureBundleZip || zipStorage.saveCaptureBundleZip;
		const ref = await save(zip.buffer, {
			storage,
			reportId: opts.reportId,
			entries: zip.entries,
		});
		if (ref && ref.path) {
			result.captureBundleZipRef = ref;
			result.captureBundleZip = { bytes: zip.bytes, entries: zip.entries };
			delete result.captureBundleZipSkipped;
			return;
		}
		result.captureBundleZipSkipped = { reason: 'size', bytes: zip.bytes };
		delete result.captureBundleZip;
		delete result.captureBundleZipRef;
	} catch (error) {
		result.captureBundleZipSkipped = {
			reason: refReason(error, opts),
			message: String((error && error.message) || error).slice(0, 80),
		};
		delete result.captureBundleZip;
		delete result.captureBundleZipRef;
	}
}

function refReason(error, opts) {
	if (opts && opts.saveCaptureBundleZip) return 'upload_error';
	const msg = String((error && error.message) || error);
	return /empty zip/i.test(msg) ? 'zip_error' : 'upload_error';
}

/** Validate, summarize, and optionally attach zip to a browser result object. */
async function attachCaptureBundleToResult(
	result,
	{ page, rec, waterfall, cookies, shots, allowZip = true, reportId, zipUploadStorage }
) {
	if (!result || !isPlainObject(result)) return null;
	const storage = page
		? await storageFromPage(page, cookies || [])
		: { cookies: cookies || [], local: [], session: [] };
	const raw = bundleFromBrowserStart({
		start: result.start,
		waterfall,
		consoleRows: rec ? consoleRowsFromRecorder(rec) : [],
		storage,
		shots: shots != null ? shots : result.shots,
	});
	const summary = summarize(raw);
	result.captureBundle = summary;
	if (allowZip && summary.ok && (summary.counts.screenshots > 0 || summary.counts.domHtmlChars > 0)) {
		await attachCaptureBundleZipToResult(result, raw, { reportId, storage: zipUploadStorage });
	}
	return summary;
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
	partPopulated,
	consoleRowsFromRecorder,
	storageFromPage,
	harFromWaterfall,
	domFromBrowserStart,
	screenshotsFromShots,
	bundleFromBrowserStart,
	bundleJsonForZip,
	packCaptureBundleZip,
	attachCaptureBundleZipToResult,
	attachCaptureBundleToResult,
	CAPTURE_ZIP_BASE64_MAX,
	MAX_CAPTURE_REDIRECT_HOPS,
	CAPTURE_DOM_HTML_MAX,
	CAPTURE_FETCH_BODY_MAX,
	CAPTURE_RESPONSE_HEADERS_MAX,
	fetchCaptureUrl,
	outboundFetch,
};
