'use strict';
// #4749: append-only owner-verification audit rows and the 30-day re-verification window.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const audit = require('../../functions/url-review-verify-audit.js');
const proofs = require('../../functions/url-review-owner-proof.js');

const NOW = Date.parse('2026-12-06T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const TOKEN = proofs.siteToken('test-key', 'Ana@Example.com', 'shop.example.com');

test('a DNS verification row names the TXT records and a token fingerprint, never the token or email', () => {
	const row = audit.auditRecord(
		{
			event: 'verified',
			method: 'dns',
			source: 'account',
			host: 'https://www.Shop.Example.com/',
			email: 'Ana@Example.com',
			token: TOKEN,
			txtNames: ['shop.example.com', 'example.com', 'example.com'],
		},
		NOW
	);
	assert.equal(row.v, audit.VERSION);
	assert.equal(row.event, 'verified');
	assert.equal(row.method, 'dns');
	assert.equal(row.source, 'account');
	assert.equal(row.host, 'shop.example.com');
	assert.equal(row.at, '2026-12-06T12:00:00.000Z');
	assert.equal(row.expireAt.getTime(), NOW + audit.RETAIN_MS);
	assert.deepEqual(row.evidence, {
		record: 'TXT',
		names: ['shop.example.com', 'example.com'],
		prefix: 'qa-lab-verify=',
		tokenFp: audit.tokenFingerprint(TOKEN),
	});
	assert.match(row.emailHash, /^[0-9a-f]{32}$/);
	assert.equal(row.emailHash, audit.emailHash('ana@example.com'), 'case-insensitive and stable');
	const json = JSON.stringify(row);
	assert.ok(!json.includes(TOKEN), 'the token is not stored');
	assert.ok(!json.toLowerCase().includes('ana@example.com'), 'the email is not stored');
	assert.equal(audit.tokenFingerprint(TOKEN).length, 12);
	assert.notEqual(audit.tokenFingerprint(TOKEN), TOKEN.slice(0, 12));
});

test('meta and operator rows carry their own evidence summary', () => {
	const meta = audit.auditRecord(
		{
			event: 'verified',
			method: 'meta',
			source: 'review',
			host: 'shop.example.com',
			email: 'ana@example.com',
			token: TOKEN,
		},
		NOW
	);
	assert.deepEqual(meta.evidence, {
		record: 'meta',
		page: 'https://shop.example.com/',
		name: 'qa-lab-verify',
		tokenFp: audit.tokenFingerprint(TOKEN),
	});
	const desk = audit.auditRecord(
		{
			event: 'revoked',
			method: 'operator',
			source: 'desk',
			host: 'shop.example.com',
			email: 'ana@example.com',
			by: 'Op@Example.org',
		},
		NOW
	);
	assert.equal(desk.event, 'revoked');
	assert.deepEqual(desk.evidence, { record: 'desk', byHash: audit.emailHash('op@example.org') });
	assert.ok(!JSON.stringify(desk).includes('op@example.org'));
});

test('rows that cannot be attributed are refused', () => {
	const ok = { event: 'verified', method: 'dns', host: 'shop.example.com', email: 'ana@example.com' };
	assert.ok(audit.auditRecord(ok, NOW));
	assert.equal(audit.auditRecord(ok, NOW).source, 'unknown');
	for (const bad of [
		{ event: 'deleted' },
		{ method: 'password' },
		{ host: 'localhost' },
		{ host: '' },
		{ email: 'not-an-email' },
	]) {
		assert.equal(audit.auditRecord(Object.assign({}, ok, bad), NOW), null, JSON.stringify(bad));
	}
	assert.equal(audit.auditRecord(null, NOW), null);
});

test('appendAudit adds with an auto id and never throws', async () => {
	const added = [];
	const db = {
		collection(name) {
			assert.equal(name, 'url_review_verify_audit');
			return {
				add: async (row) => {
					added.push(row);
					return { id: 'auto-1' };
				},
				doc: () => assert.fail('append-only: no doc().set/update'),
			};
		},
	};
	const input = {
		event: 'verified',
		method: 'meta',
		source: 'account',
		host: 'shop.example.com',
		email: 'ana@example.com',
	};
	const out = await audit.appendAudit(db, input, NOW);
	assert.equal(out.id, 'auto-1');
	assert.equal(added.length, 1);
	assert.equal(await audit.appendAudit(db, Object.assign({}, input, { host: '' }), NOW), null);
	assert.equal(added.length, 1);

	const broken = { collection: () => ({ add: async () => Promise.reject(new Error('quota')) }) };
	const original = console.error;
	console.error = () => {};
	try {
		assert.equal(await audit.appendAudit(broken, input, NOW), null);
	} finally {
		console.error = original;
	}
	assert.equal(await audit.appendAudit(null, input, NOW), null);
});

test('isStale and freshness use the 30-day site proof window', () => {
	assert.equal(audit.STALE_MS, 30 * DAY);
	assert.equal(audit.STALE_MS, proofs.SITE_MS);
	const fresh = new Date(NOW - 29 * DAY).toISOString();
	const old = new Date(NOW - 31 * DAY).toISOString();
	assert.equal(audit.isStale(fresh, NOW), false);
	assert.equal(audit.isStale(old, NOW), true);
	assert.equal(audit.isStale({ toDate: () => new Date(NOW - DAY) }, NOW), false, 'Firestore Timestamp');
	assert.equal(audit.isStale('', NOW), true, 'unknown time is stale');
	assert.equal(audit.isStale(old, NOW, 60 * DAY), false, 'custom window');
	assert.deepEqual(audit.freshness({ at: fresh }, NOW), {
		stale: false,
		ageMs: 29 * DAY,
		reverifyBy: new Date(NOW + DAY).toISOString(),
	});
	assert.deepEqual(audit.freshness({}, NOW), { stale: true, ageMs: null, reverifyBy: '' });
	const row = proofs.siteRecord({ email: 'ana@example.com', host: 'shop.example.com', how: 'dns' }, NOW - 31 * DAY);
	assert.equal(audit.freshness(row, NOW).stale, true);
});

test('firestore.rules deny every client read and write on the audit collection', () => {
	const rules = fs.readFileSync(path.join(__dirname, '..', '..', 'firestore.rules'), 'utf8');
	const start = rules.indexOf('match /' + audit.COLLECTION + '/{id}');
	assert.ok(start > 0, 'explicit rules block');
	const block = rules.slice(start, rules.indexOf('\n    }', start));
	assert.match(block, /allow read, write: if false;/);
	assert.doesNotMatch(block, /if (true|isOwner)/);
});

test('functions/index.js appends audit rows where proofs are saved or withdrawn, and for owner probes', () => {
	const index = fs.readFileSync(path.join(__dirname, '..', '..', 'functions', 'index.js'), 'utf8');
	const calls = index.match(/verifyAudit\.appendAudit\(/g) || [];
	assert.equal(calls.length, 4, 'site proof save, desk operator proof, desk revoke, owner probe (#4779)');
	assert.match(index, /rememberSiteProof\(signedIn\.email, host, found\.how, 'account'\)/);
	assert.match(index, /rememberSiteProof\([^)]*'review'\)/);
	assert.doesNotMatch(index, /collection\(verifyAudit\.COLLECTION\)\.(doc|set|update|delete)/);
});
