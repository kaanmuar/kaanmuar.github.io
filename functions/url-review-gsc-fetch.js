'use strict';

/* Live Search Console Search Analytics for URL Review (#4884).
   Read-only: customer OAuth token + bound property. Degrades to skip when unavailable. */

const reviewAuth = require('./url-review-auth');
const gscOauth = require('./url-review-gsc-oauth');
const gscProp = require('./url-review-gsc-property');
const { pageKey } = require('./url-review-gsc-outcomes');

const DAY_MS = 24 * 60 * 60 * 1000;
const GSC_LAG_DAYS = 2;
const WINDOW_DAYS = 28;
const ROW_LIMIT_PAGE = 200;
const ROW_LIMIT_QUERY_PAGE = 400;
const TIMEOUT_MS = 15000;
const ANALYTICS_BASE =
	'https://searchconsole.googleapis.com/webmasters/v3/sites/';

function isoDay(ms) {
	return new Date(ms).toISOString().slice(0, 10);
}

/** @returns {{ current: {startDate:string,endDate:string}, prior: {startDate:string,endDate:string} }} */
function analyticsWindows(now) {
	const endMs = (now || Date.now()) - GSC_LAG_DAYS * DAY_MS;
	const endDate = isoDay(endMs);
	const currentStartMs = endMs - WINDOW_DAYS * DAY_MS;
	const currentStart = isoDay(currentStartMs);
	const priorEndMs = currentStartMs - DAY_MS;
	const priorEnd = isoDay(priorEndMs);
	const priorStart = isoDay(priorEndMs - WINDOW_DAYS * DAY_MS);
	return {
		current: { startDate: currentStart, endDate },
		prior: { startDate: priorStart, endDate: priorEnd },
	};
}

function analyticsQueryUrl(siteUrl) {
	return ANALYTICS_BASE + encodeURIComponent(siteUrl) + '/searchAnalytics/query';
}

function pageFromGscKey(key, reviewUrl) {
	const raw = String(key || '').trim();
	if (!raw) return '';
	if (/^https?:\/\//i.test(raw)) return pageKey(raw);
	try {
		const origin = new URL(reviewUrl).origin;
		const path = raw.startsWith('/') ? raw : '/' + raw.replace(/^\/+/, '');
		return pageKey(origin + path);
	} catch (_) {
		return pageKey(raw);
	}
}

function mapPageRows(apiRows, reviewUrl, cap) {
	const limit = cap == null ? ROW_LIMIT_PAGE : cap;
	return (apiRows || []).slice(0, limit).map((row) => ({
		page: pageFromGscKey(row.keys && row.keys[0], reviewUrl),
		clicks: Number(row.clicks) || 0,
		impressions: Number(row.impressions) || 0,
		position: Number(row.position) || 0,
	}));
}

function mapQueryPageRows(apiRows, reviewUrl, cap) {
	const limit = cap == null ? ROW_LIMIT_QUERY_PAGE : cap;
	const out = [];
	for (const row of apiRows || []) {
		if (out.length >= limit) break;
		const keys = row.keys || [];
		const query = String(keys[0] || '').trim();
		const path = pageFromGscKey(keys[1], reviewUrl);
		if (!query || !path) continue;
		out.push({
			query,
			page: path,
			clicks: Number(row.clicks) || 0,
			impressions: Number(row.impressions) || 0,
			position: Number(row.position) || 0,
		});
	}
	return out;
}

async function postAnalytics(fetcher, accessToken, siteUrl, body) {
	const res = await fetcher(analyticsQueryUrl(siteUrl), {
		method: 'POST',
		headers: {
			authorization: 'Bearer ' + accessToken,
			'content-type': 'application/json',
			accept: 'application/json',
		},
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok) {
		const msg =
			(data.error && (data.error.message || data.error.status)) ||
			'Search Console analytics ' + res.status;
		const err = new Error(String(msg).slice(0, 200));
		err.status = res.status;
		throw err;
	}
	return data;
}

/**
 * Pull page + query×page rows for decay and cannibalization helpers.
 * @param {object} input
 * @param {string} input.accessToken
 * @param {string} input.siteUrl GSC property id
 * @param {string} input.reviewUrl
 * @param {function} input.fetch
 * @param {number} [input.now]
 */
async function fetchSearchAnalyticsBundle(input) {
	const fetcher = input.fetch || fetch;
	const windows = analyticsWindows(input.now);
	const siteUrl = input.siteUrl;
	const reviewUrl = input.reviewUrl;
	const token = input.accessToken;
	const base = (range, dimensions, rowLimit) =>
		postAnalytics(fetcher, token, siteUrl, Object.assign({}, range, { dimensions, rowLimit }));

	const [currentRes, priorRes, queryPageRes] = await Promise.all([
		base(windows.current, ['page'], ROW_LIMIT_PAGE),
		base(windows.prior, ['page'], ROW_LIMIT_PAGE),
		base(windows.current, ['query', 'page'], ROW_LIMIT_QUERY_PAGE),
	]);

	return {
		ok: true,
		siteUrl,
		windows,
		current: mapPageRows(currentRes.rows, reviewUrl),
		prior: mapPageRows(priorRes.rows, reviewUrl),
		queryPages: mapQueryPageRows(queryPageRes.rows, reviewUrl),
	};
}

/**
 * @param {object} input
 * @param {*} input.store Firestore-backed auth store
 * @param {string} input.email
 * @param {object} input.env
 * @param {string} input.reviewUrl
 * @param {function} [input.fetch]
 * @param {number} [input.now]
 * @param {boolean} [input.passive] skip competitor / passive runs
 */
async function fetchCustomerGscExtras(input) {
	if (!input || input.passive) return null;
	const reviewUrl = String(input.reviewUrl || '').trim();
	if (!reviewUrl) return null;
	const email = reviewAuth.cleanEmail(input.email);
	if (!email) return null;
	if (!gscOauth.ready(input.env || {})) return null;

	const store = input.store;
	const now = input.now || Date.now();
	const fetcher = input.fetch || fetch;

	const account = await store.get(gscOauth.COL_ACCOUNTS, email);
	const bound = gscOauth.publicBind(account);
	if (!bound || !bound.siteUrl) return null;
	if (!gscProp.propertyCoversSite(bound.siteUrl, reviewUrl)) return null;

	const access = await gscOauth.ensureAccess(store, email, input.env || {}, fetcher, now);
	if (!access.ok) return null;

	try {
		return await fetchSearchAnalyticsBundle({
			accessToken: access.accessToken,
			siteUrl: bound.siteUrl,
			reviewUrl,
			fetch: fetcher,
			now,
		});
	} catch (error) {
		console.error('GSC live fetch for review failed:', error.message);
		return null;
	}
}

module.exports = {
	DAY_MS,
	GSC_LAG_DAYS,
	WINDOW_DAYS,
	ROW_LIMIT_PAGE,
	ROW_LIMIT_QUERY_PAGE,
	isoDay,
	analyticsWindows,
	analyticsQueryUrl,
	pageFromGscKey,
	mapPageRows,
	mapQueryPageRows,
	postAnalytics,
	fetchSearchAnalyticsBundle,
	fetchCustomerGscExtras,
};