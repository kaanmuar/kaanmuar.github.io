'use strict';

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');

const egress = require('../../functions/url-review-egress-cooldown');
const scrape = require('../../functions/url-review-scrape-guard');
const evidence = require('../../functions/url-review-evidence-download');

describe('url-review-egress-cooldown', () => {
	test('hostOfUrl uses registrable host', () => {
		assert.equal(egress.hostOfUrl('https://www.example.co.uk/path'), 'example.co.uk');
	});

	test('skipSource allowlists internal schedulers', () => {
		assert.equal(egress.skipSource('watch'), true);
		assert.equal(egress.skipSource('intake'), false);
	});

	test('cooldownState blocks until window ends', () => {
		const now = Date.parse('2026-12-05T12:00:00.000Z');
		const until = '2026-12-05T12:10:00.000Z';
		const blocked = egress.cooldownState({ until }, now, egress.cooldownMs({ URL_REVIEW_EGRESS_COOLDOWN_MINUTES: '15' }));
		assert.equal(blocked.ok, false);
		assert.equal(blocked.retryAfterSec, 600);
		const open = egress.cooldownState({ until }, Date.parse(until) + 1, 15 * 60 * 1000);
		assert.equal(open.ok, true);
	});

	test('memory store enforces cooldown then clears after mark ages out', async () => {
		const store = egress.memoryStore();
		const host = 'cooldown.test';
		const env = { URL_REVIEW_EGRESS_COOLDOWN_MINUTES: '1' };
		const t0 = Date.parse('2026-12-05T12:00:00.000Z');
		await store.mark(host, 'abc', { now: t0, env });
		const blocked = await store.assert(host, { now: t0 + 30 * 1000, env });
		assert.equal(blocked.ok, false);
		assert.equal(blocked.code, 'egress-cooldown');
		const later = await store.assert(host, { now: t0 + 61 * 1000, env });
		assert.equal(later.ok, true);
	});
});

describe('url-review-scrape-guard', () => {
	test('rateState resets each hour', () => {
		const cap = 3;
		const a = scrape.rateState({ hourKey: '2026-12-05T11', count: 99 }, Date.parse('2026-12-05T12:01:00Z'), cap);
		assert.equal(a.count, 0);
		assert.equal(a.limited, false);
		const b = scrape.rateState({ hourKey: '2026-12-05T12', count: 3 }, Date.parse('2026-12-05T12:01:00Z'), cap);
		assert.equal(b.limited, true);
	});

	test('memory store throttles anonymous reads', async () => {
		const store = scrape.memoryStore();
		const env = { URL_REVIEW_SCRAPE_ANON_PER_HOUR: '2' };
		const ip = '203.0.113.9';
		assert.equal((await store.take(ip, { env })).ok, true);
		assert.equal((await store.take(ip, { env })).ok, true);
		const third = await store.take(ip, { env });
		assert.equal(third.ok, false);
		assert.equal(third.code, 'scrape-throttle');
	});
});

describe('url-review-evidence-download', () => {
	test('mint and verify round-trip', () => {
		const env = { REVIEW_EVIDENCE_SECRET: 'unit-test-secret', REVIEW_EVIDENCE_TTL_SEC: '900' };
		const now = Date.parse('2026-12-05T12:00:00.000Z');
		const minted = evidence.mintDownloadToken('a'.repeat(32), 'owner@example.com', { env, now });
		assert.equal(minted.ok, true);
		const good = evidence.verifyDownloadToken(minted.token, 'a'.repeat(32), 'owner@example.com', { env, now: now + 1000 });
		assert.equal(good.ok, true);
		const bad = evidence.verifyDownloadToken(minted.token, 'b'.repeat(32), 'owner@example.com', { env, now: now + 1000 });
		assert.equal(bad.ok, false);
		const expired = evidence.verifyDownloadToken(minted.token, 'a'.repeat(32), 'owner@example.com', {
			env,
			now: now + 20 * 60 * 1000,
		});
		assert.equal(expired.reason, 'expired');
	});
});