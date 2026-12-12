'use strict';

// Weekly Place Details vs owner-approved canonical NAP/hours (#5192 / #5186). Paying or opted-in local sites
// store placeId and the owner's facts only — never Google display strings. Ephemeral Places fields exist only
// in memory for compare(); Firestore keeps placeId, canonical, lastCheckAt and lastDiffKeys.

const local = require('./url-review-local');
const resilience = require('./http-resilience');

const ENV_KEY = 'PLACE_DRIFT_WATCH_LIVE';
const COLLECTION = 'url_review_place_canonical';
const ALERTS = 'url_review_place_drift_alerts';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const CAP = 40;
const PAUSE_MS = 800;
const PLACE_DETAILS = 'https://places.googleapis.com/v1/';
const FIELD_MASK = [
	'id',
	'businessStatus',
	'nationalPhoneNumber',
	'internationalPhoneNumber',
	'websiteUri',
	'regularOpeningHours',
	'displayName',
	'formattedAddress',
].join(',');

const STATUS_KEYS = new Set(['OPERATIONAL', 'CLOSED_TEMPORARILY', 'CLOSED_PERMANENTLY']);

const clip = (value, max) =>
	String(value == null ? '' : value)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, max);

function hostOnly(value) {
	const text = String(value || '').trim();
	if (!text) return '';
	try {
		const url = /^https?:\/\//i.test(text) ? text : 'https://' + text;
		return String(new URL(url).hostname || '')
			.toLowerCase()
			.replace(/^www\./, '');
	} catch (error) {
		return text
			.toLowerCase()
			.replace(/^www\./, '')
			.split('/')[0];
	}
}

function truthy(value) {
	if (value === true || value === 1) return true;
	const text = String(value == null ? '' : value)
		.trim()
		.toLowerCase();
	return text === '1' || text === 'true' || text === 'yes' || text === 'on';
}

function live(env) {
	const e = env || process.env;
	if (Object.prototype.hasOwnProperty.call(e, ENV_KEY) && !truthy(e[ENV_KEY])) return false;
	return truthy(e[ENV_KEY]);
}

function normalizeStatus(value) {
	const status = String(value || 'OPERATIONAL')
		.trim()
		.toUpperCase();
	return STATUS_KEYS.has(status) ? status : 'OPERATIONAL';
}

/** Owner-approved canonical profile shape for compare and persistence. */
function sanitizeCanonical(input) {
	const c = input && typeof input === 'object' ? input : {};
	const hours = Array.isArray(c.hours) && c.hours.length === 7 ? c.hours.map((day) => (Array.isArray(day) ? [...day] : [])) : null;
	const out = {
		status: normalizeStatus(c.status),
		phone: clip(c.phone, 40),
		website: clip(c.website, 200),
		name: clip(c.name, 120),
		street: clip(c.street, 160),
	};
	if (hours) out.hours = hours;
	return out;
}

/** Ephemeral Place Details fields normalized for compare only (not stored). */
function ephemeralFromPlace(place) {
	const p = place && typeof place === 'object' ? place : {};
	const phones = [p.nationalPhoneNumber, p.internationalPhoneNumber].filter(Boolean);
	return {
		status: normalizeStatus(p.businessStatus),
		phone: phones[0] || '',
		website: p.websiteUri || '',
		name: (p.displayName && p.displayName.text) || '',
		street: p.formattedAddress || '',
		hours: local.placeHours(p.regularOpeningHours),
	};
}

function hoursDiffer(canonicalHours, ephemeralHours) {
	if (!canonicalHours || !ephemeralHours) return false;
	return [0, 1, 2, 3, 4, 5, 6].some(
		(day) => (canonicalHours[day] || []).join(' ') !== (ephemeralHours[day] || []).join(' ')
	);
}

/**
 * Compare user-approved canonical facts to ephemeral Places attributes.
 * @returns {{ keys: string[], changed: boolean }}
 */
function compare(canonical, ephemeral) {
	const keys = [];
	const c = sanitizeCanonical(canonical);
	const e = ephemeral && typeof ephemeral === 'object' ? ephemeral : {};
	if (c.status !== normalizeStatus(e.status)) keys.push('local-status');
	if (c.website) {
		const site = hostOnly(c.website);
		if (site && e.website && !sameSiteUri(e.website, site)) keys.push('local-website');
		else if (site && !e.website) keys.push('local-website');
	}
	if (c.phone && e.phone && !samePhone(c.phone, e.phone)) keys.push('local-nap');
	if (c.name && e.name && namesDifferOwner(c.name, e.name)) keys.push('local-nap');
	if (c.street && e.street && streetDiffersOwner(c.street, e.street)) keys.push('local-nap');
	if (c.hours && hoursDiffer(c.hours, e.hours)) keys.push('local-hours');
	const uniq = [...new Set(keys)];
	return { keys: uniq, changed: uniq.length > 0 };
}

function samePhone(a, b) {
	const x = String(a || '').replace(/\D/g, '');
	const y = String(b || '').replace(/\D/g, '');
	return x.length >= 7 && y.length >= 7 && x.slice(-7) === y.slice(-7);
}

function sameSiteUri(uri, host) {
	try {
		const site = String(host || '')
			.toLowerCase()
			.replace(/^www\./, '');
		const linked = String(new URL(uri).hostname || '')
			.toLowerCase()
			.replace(/^www\./, '');
		return linked === site || linked.endsWith('.' + site) || site.endsWith('.' + linked);
	} catch (error) {
		return false;
	}
}

const NAME_NOISE = new Set([
	'the',
	'and',
	'de',
	'del',
	'la',
	'el',
	'los',
	'las',
	'y',
	'e',
	'llc',
	'ltd',
	'inc',
	'sas',
	'sa',
	'gmbh',
]);

function nameWords(name) {
	return String(name || '')
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.split(/[^a-z0-9.]+/)
		.map((word) => word.replace(/(?<!\.)\.+$/, ''))
		.filter((word) => word && !NAME_NOISE.has(word));
}

function namesDifferOwner(site, profile) {
	const a = nameWords(site);
	const b = new Set(nameWords(profile));
	if (!a.length || !b.size) return false;
	const shared = a.filter((word) => b.has(word)).length;
	return shared / Math.min(a.length, b.size) < 0.5;
}

function streetDiffersOwner(street, formatted) {
	const numbers = (text) => String(text || '').match(/\d+/g) || [];
	const a = numbers(street);
	if (!a.length || !formatted) return false;
	const profile = new Set(numbers(formatted));
	return a.some((number) => !profile.has(number));
}

/** Firestore merge slice: placeId, owner canonical, last check, categorical diff keys only. */
function storeFields({ placeId, canonical, lastCheckAt, lastDiffKeys }) {
	return {
		placeId: clip(placeId, 200),
		canonical: sanitizeCanonical(canonical),
		lastCheckAt: lastCheckAt || null,
		lastDiffKeys: Array.isArray(lastDiffKeys)
			? [...new Set(lastDiffKeys.map((key) => String(key || '').trim()).filter(Boolean))].slice(0, 8)
			: [],
	};
}

function parseAt(value) {
	if (value == null || value === '') return 0;
	const n = Date.parse(String(value));
	return Number.isFinite(n) ? n : 0;
}

function isDue(row, nowMs, intervalMs) {
	if (!row || row.enabled === false) return false;
	if (!row.placeId || !row.canonical) return false;
	const last = parseAt(row.lastCheckAt);
	return !last || nowMs - last >= (intervalMs || WEEK_MS);
}

async function placeDetails(key, placeId, fetchImpl) {
	const id = String(placeId || '').trim();
	if (!key || !id) return { ok: false, error: 'missing key or placeId' };
	const bare = id.replace(/^places\//, '');
	const resource = 'places/' + encodeURIComponent(bare);
	const url = PLACE_DETAILS + resource;
	const headers = { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELD_MASK };
	let res;
	try {
		if (fetchImpl) res = await fetchImpl(url, { method: 'GET', headers });
		else {
			res = await resilience.resilientFetch(
				url,
				{ method: 'GET', headers },
				{
					retries: 2,
					baseMs: 300,
					maxMs: 2000,
					maxRetryAfterMs: 3000,
					timeoutMs: 10000,
					noRetryStatuses: [429],
					breaker: resilience.breakers.places,
				}
			);
		}
	} catch (error) {
		if (error instanceof resilience.BreakerOpenError) return { ok: false, error: 'paused after repeated failures' };
		return { ok: false, error: String((error && error.message) || error).slice(0, 120) };
	}
	if (!res.ok) return { ok: false, error: 'status ' + res.status };
	const data = await res.json();
	if (!data || !data.id) return { ok: false, error: 'empty place' };
	return { ok: true, place: data };
}

function alertDoc({ host, uid, placeId, keys, at }) {
	return {
		host: clip(host, 120),
		uid: clip(uid, 128),
		placeId: clip(placeId, 200),
		keys: [...new Set(keys || [])].slice(0, 8),
		at: at || new Date().toISOString(),
	};
}

function logLine(out) {
	if (!out) return 'Place drift: no result.';
	if (!out.live) return 'Place drift: dry run, ' + (out.due || 0) + ' due (set ' + ENV_KEY + '=1).';
	if (out.reason === 'no-key') return 'Place drift: skipped (no PLACES_KEY).';
	if (out.reason === 'no-db') return 'Place drift: skipped (no Firestore).';
	const tally = out.tally || {};
	return (
		'Place drift: checked ' +
		(tally.checked || 0) +
		', drift ' +
		(tally.drift || 0) +
		', errors ' +
		(tally.errors || 0) +
		(tally.alerts ? ', alerts ' + tally.alerts : '') +
		'.'
	);
}

async function listEnabled(db) {
	const snap = await db.collection(COLLECTION).where('enabled', '==', true).limit(500).get();
	return snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
}

function pickDue(rows, nowMs, cap, intervalMs) {
	return (rows || [])
		.filter((row) => isDue(row, nowMs, intervalMs))
		.sort((a, b) => parseAt(a.lastCheckAt) - parseAt(b.lastCheckAt))
		.slice(0, cap || CAP);
}

async function run(ctx) {
	const at = (ctx && ctx.now) || new Date().toISOString();
	const nowMs = Date.parse(at);
	const db = ctx && ctx.db;
	const key = ctx && ctx.key;
	const isLive = ctx && ctx.live != null ? !!ctx.live : live(ctx && ctx.env);
	if (!db) return { reason: 'no-db', live: isLive, note: logLine({ live: isLive, reason: 'no-db' }) };
	const all = await listEnabled(db);
	const due = pickDue(all, nowMs, ctx && ctx.cap, ctx && ctx.intervalMs);
	if (!isLive) {
		return {
			live: false,
			due: due.length,
			note: logLine({ live: false, due: due.length }),
		};
	}
	if (!key) {
		return { live: true, reason: 'no-key', due: due.length, note: logLine({ live: true, reason: 'no-key' }) };
	}
	const tally = { checked: 0, drift: 0, errors: 0, alerts: 0, skipped: due.length };
	const pause = ctx && ctx.pause !== undefined ? ctx.pause : PAUSE_MS;
	const onAlert = ctx && ctx.onAlert;
	for (let i = 0; i < due.length; i++) {
		if (i && pause) await new Promise((resolve) => setTimeout(resolve, pause));
		const row = due[i];
		const ref = db.collection(COLLECTION).doc(row.id);
		const details = await placeDetails(key, row.placeId, ctx && ctx.fetchImpl);
		tally.checked += 1;
		if (!details.ok) {
			tally.errors += 1;
			await ref.set({ lastCheckAt: at, lastError: clip(details.error, 120) }, { merge: true });
			continue;
		}
		const ephemeral = ephemeralFromPlace(details.place);
		const { keys, changed } = compare(row.canonical, ephemeral);
		const stored = storeFields({
			placeId: details.place.id || row.placeId,
			canonical: row.canonical,
			lastCheckAt: at,
			lastDiffKeys: keys,
		});
		await ref.set(Object.assign(stored, { lastError: null }), { merge: true });
		if (changed) {
			tally.drift += 1;
			const payload = alertDoc({ host: row.host, uid: row.uid, placeId: stored.placeId, keys, at });
			await db.collection(ALERTS).add(payload);
			tally.alerts += 1;
			if (onAlert) await onAlert(payload);
		}
	}
	const out = { live: true, tally, note: logLine({ live: true, tally }) };
	if (tally.checked > 0 && tally.errors === tally.checked) out.warn = true;
	return out;
}

module.exports = {
	ENV_KEY,
	COLLECTION,
	ALERTS,
	WEEK_MS,
	CAP,
	live,
	sanitizeCanonical,
	ephemeralFromPlace,
	compare,
	storeFields,
	placeDetails,
	alertDoc,
	isDue,
	pickDue,
	logLine,
	run,
};