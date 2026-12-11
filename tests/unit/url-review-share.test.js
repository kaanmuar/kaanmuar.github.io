'use strict';

const assert = require('node:assert/strict');
const { describe, test } = require('node:test');
const share = require('../../functions/url-review-share');

describe('url-review-share', () => {
	test('mint and verify round-trip', () => {
		const env = { REVIEW_SHARE_SECRET: 'unit-share-secret' };
		const now = Date.parse('2026-12-05T12:00:00.000Z');
		const id = 'a'.repeat(32);
		const minted = share.mintShareToken(id, 'owner@example.com', { env, now, ttlDays: 7 });
		assert.equal(minted.ok, true);
		assert.equal(minted.ttlDays, 7);
		const good = share.verifyShareToken(minted.token, id, { env, now: now + 1000 });
		assert.equal(good.ok, true);
		assert.equal(good.jti, minted.jti);
	});

	test('30-day ttl', () => {
		const env = { REVIEW_EVIDENCE_SECRET: 'fallback-evidence' };
		const now = Date.parse('2026-12-05T12:00:00.000Z');
		const id = 'b'.repeat(32);
		const minted = share.mintShareToken(id, 'owner@example.com', { env, now, ttlDays: 30 });
		assert.equal(minted.ok, true);
		assert.equal(minted.ttlDays, 30);
		assert.equal(minted.exp, now + share.TTL_MS[30]);
	});

	test('revoked row helper', () => {
		const row = share.shareRow({
			reportId: 'c'.repeat(32),
			ownerEmail: 'Owner@Example.com',
			exp: Date.now() + 1000,
		});
		assert.equal(row.ownerEmail, 'owner@example.com');
		assert.equal(share.shareRevoked(row), false);
		const patch = share.revokeSharePatch(Date.parse('2026-12-06T00:00:00.000Z'));
		assert.equal(patch.revokedAt, '2026-12-06T00:00:00.000Z');
		assert.equal(share.shareRevoked(Object.assign({}, row, patch)), true);
	});

	test('bad signature and expiry', () => {
		const env = { REVIEW_SHARE_SECRET: 'unit-share-secret' };
		const now = Date.parse('2026-12-05T12:00:00.000Z');
		const id = 'd'.repeat(32);
		const minted = share.mintShareToken(id, 'owner@example.com', { env, now });
		const bad = share.verifyShareToken(minted.token, 'e'.repeat(32), { env, now });
		assert.equal(bad.ok, false);
		const expired = share.verifyShareToken(minted.token, id, { env, now: now + 8 * 24 * 60 * 60 * 1000 });
		assert.equal(expired.reason, 'expired');
	});
});