/**
 * Staging intake wire (#4695).
 *
 *   node --test tests/unit/qa-review-staging-intake.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const intake = require('../../js/qa-review-staging-intake.js');
const staging = require('../../functions/url-review-staging.js');
const access = require('../../functions/url-review-staging-auth.js');

test('ATTEST_VERSION and CAPS match the server staging modules', () => {
	assert.equal(intake.ATTEST_VERSION, staging.ATTEST_VERSION);
	assert.deepEqual(intake.CAPS, staging.CAPS);
});

test('extras posts staging, attestation, and optional basic auth', () => {
	const body = intake.extras({
		staging: true,
		attest: true,
		authKind: 'basic',
		basic: { username: 'qa', password: 'secret' },
		cf: { clientId: '', clientSecret: '' },
	});
	assert.equal(body.staging, true);
	assert.equal(body.stagingAttest, true);
	assert.equal(body.stagingAttestVersion, staging.ATTEST_VERSION);
	assert.deepEqual(body.stagingAuth, { kind: 'basic', username: 'qa', password: 'secret' });
	const withBaseline = intake.extras({
		staging: true,
		attest: true,
		authKind: 'none',
		baselineUrl: 'https://www.example.com/',
	});
	assert.equal(withBaseline.baselineUrl, 'https://www.example.com/');
	const parsed = intake.extras({ staging: false, attest: false, authKind: 'none' });
	assert.equal('staging' in parsed, false);
});

test('the review page loads the staging mount on every locale', () => {
	const root = path.join(__dirname, '../..');
	['qa-review.html', 'qa-review-es.html', 'qa-review-pt.html', 'qa-review-de.html', 'qa-review-fr.html', 'qa-review-it.html'].forEach(
		(file) => {
			const html = fs.readFileSync(path.join(root, file), 'utf8');
			assert.match(html, /id="staging-mount"/, file);
			assert.match(html, /qa-review-staging-intake\.js/, file);
		}
	);
});

test('extras match what readAuth accepts on the server', () => {
	const body = intake.extras({
		staging: true,
		attest: true,
		authKind: 'cf-access',
		basic: { username: '', password: '' },
		cf: { clientId: 'clientid12', clientSecret: 'x'.repeat(20) },
	});
	const check = access.readAuth(Object.assign({}, body));
	assert.equal(check.errors.length, 0);
	assert.equal(check.auth.kind, 'cf-access');
});