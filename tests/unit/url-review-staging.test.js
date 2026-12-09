/**
 * Staging / pre-prod mode gating (#4711): origin lock, path denylist, GET/HEAD only, intake attestation, re-run guards.
 *
 *   node --test tests/unit/url-review-staging.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const staging = require('../../functions/url-review-staging');
const core = require('../../functions/url-review-core');
const failures = require('../../functions/url-review-failures');
const promise = require('../../functions/url-review-promise');
const rerunPast = require('../../functions/url-review-rerun-past');

const ORIGIN = 'https://staging.example.com';

test.describe('the origin lock', () => {
	test('reads the entered origin and nothing else', () => {
		assert.equal(staging.refusal('https://staging.example.com/pricing?x=1', ORIGIN), '');
		assert.equal(staging.refusal('https://STAGING.example.com/', ORIGIN), '');
		assert.equal(staging.refusal('https://www.example.com/', ORIGIN), 'off-origin');
		assert.equal(staging.refusal('http://staging.example.com/', ORIGIN), 'off-origin');
		assert.equal(staging.refusal('https://staging.example.com:8443/', ORIGIN), 'off-origin');
		assert.equal(staging.refusal('https://staging.example.com.evil.test/', ORIGIN), 'off-origin');
		assert.equal(staging.refusal('https://user:pass@staging.example.com/', ORIGIN), 'userinfo');
		assert.equal(staging.refusal('not a url', ORIGIN), 'invalid');
		assert.equal(staging.refusal('https://staging.example.com/', ''), 'off-origin');
	});

	test('never opens sign-out, delete, admin, billing or password-reset paths', () => {
		[
			'/logout',
			'/account/delete',
			'/Admin/users',
			'/wp-admin/',
			'/billing',
			'/reset-password?token=1',
			'/sign-out',
			'/users/7/destroy',
			'/logout.php',
			'/%61dmin',
			'/wp-login.php?action=logout',
			'/index.php?do=delete&id=4',
		].forEach((path) => assert.equal(staging.refusal(ORIGIN + path, ORIGIN), 'denied-path', path));
		['/', '/administration-guide', '/blog/how-we-delete-old-data', '/billing-faq', '/docs/admins'].forEach((path) =>
			assert.equal(staging.refusal(ORIGIN + path, ORIGIN), '', path)
		);
	});

	test('reads with GET and HEAD only', () => {
		assert.equal(staging.methodAllowed('GET'), true);
		assert.equal(staging.methodAllowed('head'), true);
		['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].forEach((method) =>
			assert.equal(staging.methodAllowed(method), false, method)
		);
	});

	test('the browser aborts other methods and refused navigations, and keeps third-party subresources', () => {
		const lock = { origin: ORIGIN };
		const rule = (method, url, navigation, mainFrame) =>
			staging.browserRule(lock, { method, url, navigation, mainFrame });
		assert.equal(rule('GET', ORIGIN + '/about', true, true), '');
		assert.equal(rule('POST', ORIGIN + '/api/cart', false, false), 'method');
		assert.equal(rule('POST', 'https://analytics.example.net/collect', false, false), 'method');
		assert.equal(rule('GET', 'https://cdn.example.net/app.js', false, false), '');
		assert.equal(rule('GET', 'https://www.example.com/', true, true), 'off-origin');
		assert.equal(rule('GET', 'https://www.youtube.com/embed/x', true, false), '');
		assert.equal(rule('GET', ORIGIN + '/logout', true, false), 'denied-path');
		assert.equal(staging.browserRule(null, { method: 'POST', url: ORIGIN, navigation: true, mainFrame: true }), '');
	});

	test('a browser job lock must match its start address', () => {
		assert.equal(staging.jobLock({ url: ORIGIN + '/' }), null);
		assert.deepEqual(staging.jobLock({ url: ORIGIN + '/x', staging: { origin: ORIGIN } }), { origin: ORIGIN });
		assert.equal(staging.jobLock({ url: 'https://other.example.com/', staging: { origin: ORIGIN } }), false);
		assert.equal(staging.jobLock({ url: ORIGIN, staging: {} }), false);
	});

	test('plain reads under the lock refuse another origin before any request', async () => {
		await assert.rejects(
			staging.run({ origin: ORIGIN }, () => core.fetchPublic('https://other.example.com/')),
			(error) => error.code === 'STAGING_BLOCKED' && error.why === 'off-origin'
		);
		await assert.rejects(
			staging.run({ origin: ORIGIN }, () => core.fetchPublic(ORIGIN + '/account/delete')),
			(error) => error.code === 'STAGING_BLOCKED' && error.why === 'denied-path'
		);
		assert.equal(staging.current(), null);
		assert.doesNotThrow(() => staging.assertAllowed('https://anything.example.com/logout'));
	});
});

test.describe('the staging intake', () => {
	const body = (extra) =>
		Object.assign(
			{
				termsAccepted: true,
				termsVersion: core.TERMS_VERSION,
				name: 'Ana Ruiz',
				email: 'ana@example.com',
				reasonCode: 'release',
				frameworks: ['Playwright'],
				url: 'https://staging.example.com/',
				pages: 100,
				depth: 6,
			},
			extra
		);

	test('a production run carries no staging fields', () => {
		const out = core.validateIntake(body());
		assert.equal(out.errors.length, 0);
		assert.equal('staging' in out.value, false);
		assert.equal(out.value.pages, 100);
	});

	test('staging mode needs the attestation', () => {
		const out = core.validateIntake(body({ staging: true }));
		assert.ok(out.errors.some((row) => row.field === 'stagingAttest'));
		assert.equal(out.value, null);
		const stale = core.validateIntake(body({ staging: true, stagingAttest: true, stagingAttestVersion: 'old' }));
		assert.ok(stale.errors.some((row) => row.field === 'stagingAttest'));
	});

	test('an attested staging run is flagged and held under the staging caps', () => {
		const out = core.validateIntake(
			body({ staging: true, stagingAttest: true, stagingAttestVersion: staging.ATTEST_VERSION })
		);
		assert.equal(out.errors.length, 0);
		assert.equal(out.value.staging, true);
		assert.equal(out.value.stagingAttestVersion, staging.ATTEST_VERSION);
		assert.equal(out.value.pages, staging.CAPS.pages);
		assert.equal(out.value.depth, staging.CAPS.depth);
	});

	test('staging accepts optional baselineUrl for production parity', () => {
		const attested = { staging: true, stagingAttest: true, stagingAttestVersion: staging.ATTEST_VERSION };
		const out = core.validateIntake(
			body(Object.assign({ baselineUrl: 'https://www.example.com/pricing' }, attested))
		);
		assert.equal(out.errors.length, 0);
		assert.equal(out.value.baselineUrl, 'https://www.example.com/pricing');
	});

	test('staging intake resolves baselineUrl and omits it when empty', () => {
		const attested = { staging: true, stagingAttest: true, stagingAttestVersion: staging.ATTEST_VERSION };
		const normalized = core.validateIntake(
			body(Object.assign({ baselineUrl: 'WWW.example.com/pricing/' }, attested))
		);
		assert.equal(normalized.errors.length, 0);
		assert.equal(normalized.value.baselineUrl, 'https://www.example.com/pricing');
		const bare = core.validateIntake(body(attested));
		assert.equal(bare.errors.length, 0);
		assert.equal('baselineUrl' in bare.value, false);
		const cred = core.validateIntake(
			body(Object.assign({ baselineUrl: 'https://u:p@www.example.com/' }, attested))
		);
		assert.ok(cred.errors.some((row) => row.field === 'baselineUrl'));
	});

	test('staging refuses comparisons and URL credentials', () => {
		const attested = { staging: true, stagingAttest: true, stagingAttestVersion: staging.ATTEST_VERSION };
		const compare = core.validateIntake(
			body(Object.assign({ reasonCode: 'compare', compareWith: 'abc123' }, attested))
		);
		assert.ok(compare.errors.some((row) => row.field === 'staging'));
		const userinfo = core.validateIntake(body(Object.assign({ url: 'https://u:p@staging.example.com/' }, attested)));
		assert.ok(userinfo.errors.some((row) => row.field === 'url'));
	});

	test('the saved record and its failure log keep the flag, and nothing re-runs a staging review on its own', () => {
		const failed = failures.failureRecord({ kind: 'failed', url: ORIGIN + '/', email: 'a@b.co', staging: true });
		assert.equal(failed.intake.staging, true);
		assert.equal(failures.failureRecord({ kind: 'failed', url: ORIGIN + '/' }).intake.staging, undefined);
		assert.equal(
			promise.promised({ kind: 'failed', email: 'a@b.co', cause: { id: 'timeout' }, intake: { staging: true } }),
			false
		);
		const rows = rerunPast.hostsFromReviews([
			{ id: '1', status: 'complete', requestedUrl: ORIGIN + '/', staging: true, createdAt: '2026-12-01T00:00:00Z' },
		]);
		assert.equal(rows.length, 0);
	});
});
