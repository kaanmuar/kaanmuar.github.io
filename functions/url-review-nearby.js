'use strict';

// Nearby rivals from Google Maps (#5190). Engaged paths only (soft preview, paid review): up to three operating
// places near the site's Business Profile, returning place IDs and https hosts only — never names, addresses, or
// ratings from Places.

const sweep = require('./url-review-sweep');
const resilience = require('./http-resilience');

// Same platform filter as url-review-prospects.js (not the business's own site).
const PLATFORM_HOST =
	/(^|\.)(facebook|instagram|linktr|wa|whatsapp|google|goo|youtube|tiktok|twitter|x|linkedin|yelp|tripadvisor|doctoralia|doctolib|jameda|booksy|fresha|treatwell|planity|ubereats|rappi|ifood|deliveroo|justeat|glovoapp|opentable|thefork|resy|zocdoc|healthgrades|houzz|angi|homeadvisor|thumbtack|idealista|fotocasa|zillow|realtor|rightmove|immobilienscout24|seloger|immobiliare|wixsite|business\.site|square|squareup|toasttab|beacons|carrd|bio)\.[a-z.]{1,25}$/i;

const NEARBY_API = 'https://places.googleapis.com/v1/places:searchNearby';
const AUTOCOMPLETE_API = 'https://places.googleapis.com/v1/places:autocomplete';
const PLACE_FIELDS_LOCATION = 'location,primaryType';
const PLACE_FIELDS_WEBSITE = 'id,websiteUri';
const NEARBY_FIELDS = 'places.id,places.websiteUri';
const AUTOCOMPLETE_FIELDS = 'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text';
const MAX = 3;
const NEARBY_RADIUS_M = 1500;
const DEFAULT_FETCH = (...args) => fetch(...args);

function bare(host) {
	return String(host || '')
		.toLowerCase()
		.replace(/^www\./, '');
}

function normalizePlaceId(placeId) {
	const raw = String(placeId || '')
		.trim()
		.replace(/^places\//, '')
		.slice(0, 200);
	return raw || '';
}

function hostOfWebsite(uri) {
	const text = String(uri || '').trim();
	if (!text) return '';
	try {
		const host = sweep.hostOf(text.replace(/^http:/i, 'https:'));
		return host || '';
	} catch (error) {
		return '';
	}
}

function rivalOfPlace(place, ownHost, exclude) {
	if (!place || !place.id) return null;
	const id = normalizePlaceId(place.id);
	if (!id || (exclude && exclude.has(id))) return null;
	const host = hostOfWebsite(place.websiteUri);
	if (!host || bare(host) === bare(ownHost)) return null;
	if (PLATFORM_HOST.test(host)) return null;
	if (sweep.BLOCKED && sweep.BLOCKED.test(host)) return null;
	if (sweep.RESERVED && sweep.RESERVED.test(host)) return null;
	return { placeId: id, host: bare(host) };
}

async function placesFetch(url, init, key, fetchImpl) {
	if (!key) return null;
	const fetchFn = fetchImpl || DEFAULT_FETCH;
	let res;
	try {
		res = await resilience.resilientFetch(url, init, {
			retries: 2,
			baseMs: 300,
			maxMs: 2000,
			maxRetryAfterMs: 3000,
			timeoutMs: 12000,
			noRetryStatuses: [429],
			breaker: resilience.breakers.places,
			fetchImpl: fetchFn,
		});
	} catch (error) {
		if (error instanceof resilience.BreakerOpenError) return { ok: false, error: 'paused after repeated failures' };
		throw error;
	}
	if (!res.ok) return { ok: false, error: 'status ' + res.status };
	const data = await res.json();
	return { ok: true, data };
}

function placeResource(id) {
	const pid = normalizePlaceId(id);
	return pid ? 'https://places.googleapis.com/v1/places/' + encodeURIComponent(pid) : '';
}

// Essentials SKU: location + primaryType for a known place ID.
async function placeContext(placeId, key, fetchImpl) {
	const url = placeResource(placeId);
	if (!url || !key) return null;
	const answer = await placesFetch(
		url,
		{
			method: 'GET',
			headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': PLACE_FIELDS_LOCATION },
		},
		key,
		fetchImpl
	);
	if (!answer || !answer.ok) return answer;
	const data = answer.data || {};
	return {
		ok: true,
		location: data.location || null,
		primaryType: String(data.primaryType || '').slice(0, 80),
	};
}

async function nearbyRivals({ placeId, location, type, fetch, key, ownHost, excludePlaceIds }) {
	if (!key) return [];
	const own = bare(ownHost);
	const exclude = new Set((excludePlaceIds || []).map(normalizePlaceId).filter(Boolean));
	if (placeId) exclude.add(normalizePlaceId(placeId));
	let center = location;
	let primaryType = type;
	if ((!center || !center.latitude) && placeId) {
		const ctx = await placeContext(placeId, key, fetch);
		if (!ctx || !ctx.ok || !ctx.location) return [];
		center = ctx.location;
		if (!primaryType && ctx.primaryType) primaryType = ctx.primaryType;
	}
	if (!center || center.latitude == null || center.longitude == null) return [];
	const body = {
		locationRestriction: {
			circle: {
				center: { latitude: Number(center.latitude), longitude: Number(center.longitude) },
				radius: NEARBY_RADIUS_M,
			},
		},
		maxResultCount: MAX + 3,
		rankPreference: 'POPULARITY',
	};
	if (primaryType) body.includedPrimaryTypes = [String(primaryType).slice(0, 80)];
	const answer = await placesFetch(
		NEARBY_API,
		{
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'X-Goog-Api-Key': key,
				'X-Goog-FieldMask': NEARBY_FIELDS,
			},
			body: JSON.stringify(body),
		},
		key,
		fetch
	);
	if (!answer || !answer.ok) return [];
	const places = Array.isArray(answer.data && answer.data.places) ? answer.data.places : [];
	const out = [];
	for (const place of places) {
		const row = rivalOfPlace(place, own, exclude);
		if (!row) continue;
		exclude.add(row.placeId);
		out.push(row);
		if (out.length >= MAX) break;
	}
	return out;
}

// Essentials: website URI for autocomplete → soft preview.
async function resolvePlaceWebsite(placeId, key, fetch) {
	const url = placeResource(placeId);
	if (!url || !key) return { ok: false, error: 'no key' };
	const answer = await placesFetch(
		url,
		{
			method: 'GET',
			headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': PLACE_FIELDS_WEBSITE },
		},
		key,
		fetch
	);
	if (!answer || !answer.ok) return answer || { ok: false, error: 'no answer' };
	const data = answer.data || {};
	const host = hostOfWebsite(data.websiteUri);
	if (!host) return { ok: false, error: 'no website', placeId: normalizePlaceId(data.id || placeId) };
	const https = 'https://' + bare(host) + '/';
	return { ok: true, placeId: normalizePlaceId(data.id || placeId), host: bare(host), url: https };
}

async function autocomplete({ input, sessionToken, languageCode, key, fetch }) {
	const text = String(input || '').trim();
	if (!key || text.length < 2) return { ok: true, suggestions: [] };
	const body = { input: text.slice(0, 120) };
	if (sessionToken) body.sessionToken = String(sessionToken).slice(0, 80);
	if (languageCode) body.languageCode = String(languageCode).slice(0, 5);
	const answer = await placesFetch(
		AUTOCOMPLETE_API,
		{
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'X-Goog-Api-Key': key,
				'X-Goog-FieldMask': AUTOCOMPLETE_FIELDS,
			},
			body: JSON.stringify(body),
		},
		key,
		fetch
	);
	if (!answer || !answer.ok) return answer || { ok: false, error: 'no answer' };
	const suggestions = (answer.data && answer.data.suggestions) || [];
	const list = [];
	for (const item of suggestions) {
		const pred = item && item.placePrediction;
		if (!pred || !pred.placeId) continue;
		list.push({
			placeId: normalizePlaceId(pred.placeId),
			label: String((pred.text && pred.text.text) || '').slice(0, 160),
		});
		if (list.length >= 6) break;
	}
	return { ok: true, suggestions: list };
}

function rivalsSeed(rows) {
	if (!rows || !rows.length) return null;
	return {
		at: new Date().toISOString(),
		source: 'nearby',
		queries: 1,
		list: rows.map((row) => ({ host: row.host, score: 1, nearby: true })),
	};
}

// Singular geolocation ping (#2067), not Maps Places autocomplete/resolve (#5190, #5203).
function isRunPlacePingPath(pathName) {
	return String(pathName || '').endsWith('/place');
}

module.exports = {
	MAX,
	NEARBY_RADIUS_M,
	nearbyRivals,
	resolvePlaceWebsite,
	autocomplete,
	placeContext,
	rivalsSeed,
	normalizePlaceId,
	bare,
	isRunPlacePingPath,
};