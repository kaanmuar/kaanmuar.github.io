'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const gscFetch = require('../../functions/url-review-gsc-fetch');
const gscOauth = require('../../functions/url-review-gsc-oauth');
const gscCrypto = require('../../functions/url-review-gsc-token-crypto');

const ENV = {
	REVIEW_GSC_OAUTH_CLIENT_ID: 'cid',
	REVIEW_GSC_OAUTH_CLIENT_SECRET: 'sec',
	REVIEW_GSC_TOKEN_ENCRYPTION_KEY: gscCrypto.generateDevKey(),
};
const EMAIL = 'owner@example.com';
const REVIEW_URL = 'https://www.example.com/pricing';
const SITE = 'sc-domain:example.com';
const NOW = Date.parse('2026-06-15T12:00:00Z');

function memoryStore(seed) {
	const data = new Map(Object.entries(seed || {}));
	return {
		async get(col, id) {
			const key = col + ':' + id;
			return data.has(key) ? JSON.parse(JSON.stringify(data.get(key))) : null;
		},
		async set(col, id, row) {
			data.set(col + ':' + id, JSON.parse(JSON.stringify(row)));
		},
	};
}

test('analyticsWindows uses lagged 28-day current and prior ranges', () => {
	const w = gscFetch.analyticsWindows(NOW);
	assert.equal(w.current.endDate, '2026-06-13');
	assert.equal(w.current.startDate, '2026-05-16');
	assert.equal(w.prior.endDate, '2026-05-15');
	assert.equal(w.prior.startDate, '2026-04-17');
});

test('mapPageRows and mapQueryPageRows normalize paths', () => {
	const pages = gscFetch.mapPageRows(
		[{ keys: ['https://www.example.com/blog/post'], clicks: 3, impressions: 40, position: 5.2 }],
		REVIEW_URL
	);
	assert.equal(pages[0].page, '/blog/post');
	const qp = gscFetch.mapQueryPageRows(
		[{ keys: ['widgets', 'https://www.example.com/'], clicks: 1, impressions: 10, position: 2 }],
		REVIEW_URL
	);
	assert.equal(qp[0].query, 'widgets');
	assert.equal(qp[0].page, '/');
});

test('fetchSearchAnalyticsBundle posts three analytics queries', async () => {
	const calls = [];
	const fetcher = async (url, init) => {
		calls.push({ url, body: JSON.parse(init.body) });
		const dims = calls[calls.length - 1].body.dimensions;
		if (dims.length === 1 && dims[0] === 'page') {
			const prior = calls[calls.length - 1].body.startDate === '2026-04-17';
			return {
				ok: true,
				json: async () => ({
					rows: prior
						? [{ keys: ['https://www.example.com/'], clicks: 50, impressions: 200, position: 4 }]
						: [{ keys: ['https://www.example.com/'], clicks: 10, impressions: 200, position: 9 }],
				}),
			};
		}
		return {
			ok: true,
			json: async () => ({
				rows: [
					{
						keys: ['crm software', 'https://www.example.com/pricing'],
						clicks: 5,
						impressions: 80,
						position: 6,
					},
					{
						keys: ['crm software', 'https://www.example.com/blog/crm'],
						clicks: 2,
						impressions: 70,
						position: 11,
					},
				],
			}),
		};
	};
	const out = await gscFetch.fetchSearchAnalyticsBundle({
		accessToken: 'at',
		siteUrl: SITE,
		reviewUrl: REVIEW_URL,
		fetch: fetcher,
		now: NOW,
	});
	assert.equal(out.ok, true);
	assert.equal(out.current[0].clicks, 10);
	assert.equal(out.prior[0].clicks, 50);
	assert.equal(out.queryPages.length, 2);
	assert.equal(calls.length, 3);
	assert.match(calls[0].url, /searchAnalytics/);
});

test('fetchCustomerGscExtras degrades without bind or token', async () => {
	const store = memoryStore();
	assert.equal(
		await gscFetch.fetchCustomerGscExtras({ store, email: EMAIL, env: ENV, reviewUrl: REVIEW_URL }),
		null
	);
	await store.set(gscOauth.COL_ACCOUNTS, EMAIL, {
		gsc: { siteUrl: SITE, kind: 'domain', host: 'example.com', boundAt: '2026-01-01T00:00:00.000Z' },
	});
	assert.equal(
		await gscFetch.fetchCustomerGscExtras({ store, email: EMAIL, env: ENV, reviewUrl: REVIEW_URL }),
		null
	);
});

test('fetchCustomerGscExtras skips passive runs and wrong host', async () => {
	const store = memoryStore({
		[gscOauth.COL_ACCOUNTS + ':' + EMAIL]: {
			gsc: { siteUrl: SITE, kind: 'domain', host: 'example.com', boundAt: '2026-01-01T00:00:00.000Z' },
		},
		[gscOauth.COL_TOKENS + ':' + EMAIL]: {
			refreshToken: 'rt',
			accessToken: 'fresh',
			accessExpiresAt: new Date(NOW + 3600_000).toISOString(),
		},
	});
	assert.equal(
		await gscFetch.fetchCustomerGscExtras({
			store,
			email: EMAIL,
			env: ENV,
			reviewUrl: REVIEW_URL,
			passive: true,
			now: NOW,
		}),
		null
	);
	assert.equal(
		await gscFetch.fetchCustomerGscExtras({
			store,
			email: EMAIL,
			env: ENV,
			reviewUrl: 'https://rival.test/',
			now: NOW,
			fetch: async () => ({ ok: false, json: async () => ({}) }),
		}),
		null
	);
});

test('fetchCustomerGscExtras returns bundle when OAuth and property match', async () => {
	const sealed = gscCrypto.sealTokenRow(
		{
			refreshToken: 'rt-live',
			accessToken: 'access-live',
			accessExpiresAt: new Date(NOW + 3600_000).toISOString(),
		},
		ENV,
		{ strict: true }
	);
	const store = memoryStore({
		[gscOauth.COL_ACCOUNTS + ':' + EMAIL]: {
			gsc: { siteUrl: SITE, kind: 'domain', host: 'example.com', boundAt: '2026-01-01T00:00:00.000Z' },
		},
		[gscOauth.COL_TOKENS + ':' + EMAIL]: sealed,
	});
	const fetcher = async (url, init) => {
		const body = JSON.parse(init.body);
		const prior = body.startDate === '2026-04-17';
		if ((body.dimensions || []).length === 2) {
			return {
				ok: true,
				json: async () => ({
					rows: [
						{ keys: ['widgets', 'https://www.example.com/'], clicks: 4, impressions: 90, position: 3 },
						{ keys: ['widgets', 'https://www.example.com/blog'], clicks: 1, impressions: 85, position: 8 },
					],
				}),
			};
		}
		return {
			ok: true,
			json: async () => ({
				rows: [{ keys: ['https://www.example.com/'], clicks: prior ? 30 : 8, impressions: 100, position: prior ? 5 : 12 }],
			}),
		};
	};
	const out = await gscFetch.fetchCustomerGscExtras({
		store,
		email: EMAIL,
		env: ENV,
		reviewUrl: REVIEW_URL,
		fetch: fetcher,
		now: NOW,
	});
	assert.ok(out && out.ok);
	assert.equal(out.current[0].clicks, 8);
	assert.equal(out.prior[0].clicks, 30);
	assert.equal(out.queryPages.length, 2);
});