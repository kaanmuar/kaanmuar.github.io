/**
 * Staging access for one run (#4712): intake parsing, sealed short-TTL hand-off to the browser, origin-only headers,
 * and Authorization / Cookie scrubbing from logs and HAR.
 *
 *   node --test tests/unit/url-review-staging-auth.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const access = require('../../functions/url-review-staging-auth');
const staging = require('../../functions/url-review-staging');
const har = require('../../functions/url-review-har');

const ORIGIN = 'https://staging.example.com';
const KEY = 'browser-key-for-tests';
const CF_ID = '0123456789abcdef0123456789abcdef.access';
const CF_SECRET = 'f'.repeat(64);

test.describe('reading the access off the intake', () => {
	test('a body without access gives none', () => {
		assert.deepEqual(access.readAuth({ staging: true }), { auth: null, errors: [] });
		assert.deepEqual(access.readAuth({}), { auth: null, errors: [] });
	});

	test('access is taken only for a staging run', () => {
		const out = access.readAuth({ stagingAuth: { kind: 'basic', username: 'qa', password: 'hunter22' } });
		assert.equal(out.auth, null);
		assert.equal(out.errors[0].field, 'stagingAuth');
	});

	test('Basic Auth becomes one Authorization header and its secrets', () => {
		const { auth, errors } = access.readAuth({
			staging: true,
			stagingAuth: { kind: 'basic', username: 'qa', password: 'hunter22' },
		});
		assert.equal(errors.length, 0);
		const token = Buffer.from('qa:hunter22').toString('base64');
		assert.deepEqual(auth.headers, { authorization: 'Basic ' + token });
		assert.deepEqual(auth.secrets, ['hunter22', token]);
	});

	test('Basic Auth refuses a colon in the username and empty or control-character values', () => {
		const bad = (stagingAuth) => access.readAuth({ staging: true, stagingAuth }).errors.length > 0;
		assert.ok(bad({ kind: 'basic', username: 'a:b', password: 'x' }));
		assert.ok(bad({ kind: 'basic', username: 'qa', password: '' }));
		assert.ok(bad({ kind: 'basic', username: 'qa', password: 'a\nb' }));
		assert.ok(bad({ kind: 'magic' }));
	});

	test('a Cloudflare Access service token becomes its two headers', () => {
		const { auth, errors } = access.readAuth({
			staging: true,
			stagingAuth: { kind: 'cf-access', clientId: CF_ID, clientSecret: CF_SECRET },
		});
		assert.equal(errors.length, 0);
		assert.deepEqual(auth.headers, { 'cf-access-client-id': CF_ID, 'cf-access-client-secret': CF_SECRET });
		assert.ok(access.readAuth({ staging: true, stagingAuth: { kind: 'cf-access', clientId: CF_ID } }).errors.length);
	});

	test('takeAuth removes the access from the body, so the intake value never sees it', () => {
		const body = { staging: true, stagingAuth: { kind: 'basic', username: 'qa', password: 'hunter22' } };
		const out = access.takeAuth(body);
		assert.ok(out.auth);
		assert.equal('stagingAuth' in body, false);
		assert.equal(JSON.stringify(body).includes('hunter22'), false);
	});
});

test.describe('the sealed hand-off to the browser', () => {
	const auth = { headers: { authorization: 'Basic cWE6aHVudGVyMjI=' }, secrets: ['hunter22'] };

	test('opens only with the same key, the same origin and inside its TTL', () => {
		const now = Date.parse('2026-12-07T12:00:00Z');
		const sealed = access.seal(auth, ORIGIN, KEY, now);
		assert.match(sealed, /^sa1\./);
		assert.equal(sealed.includes('cWE6aHVudGVyMjI'), false);
		assert.deepEqual(access.open(sealed, ORIGIN, KEY, now + 1000), auth.headers);
		assert.equal(access.open(sealed, 'https://other.example.com', KEY, now), null);
		assert.equal(access.open(sealed, ORIGIN, 'another-key', now), null);
		assert.equal(access.open(sealed, ORIGIN, KEY, now + access.TTL_MS + 1), null);
		// Flip a mid-token base64url char until the string actually changes (edge chars can be no-ops).
		let flipped = sealed;
		for (let i = Math.floor(sealed.length / 2); i < sealed.length && flipped === sealed; i++) {
			const ch = sealed[i] === 'A' ? 'B' : 'A';
			flipped = sealed.slice(0, i) + ch + sealed.slice(i + 1);
		}
		assert.notEqual(flipped, sealed);
		assert.equal(access.open(flipped, ORIGIN, KEY, now), null);
	});

	test('nothing is sealed without a key', () => {
		assert.equal(access.seal(auth, ORIGIN, ''), '');
		assert.equal(access.open('sa1.x', ORIGIN, ''), null);
	});
});

test.describe('headers go only to the staging origin', () => {
	test('originHeaders follows the active lock', () => {
		const headers = { authorization: 'Basic abc' };
		assert.equal(access.originHeaders(ORIGIN + '/'), null);
		staging.run({ origin: ORIGIN, headers }, () => {
			assert.equal(access.originHeaders(new URL(ORIGIN + '/pricing')), headers);
			assert.equal(access.originHeaders('https://cdn.example.net/app.js'), null);
			assert.equal(access.originHeaders('http://staging.example.com/'), null);
		});
		staging.run({ origin: ORIGIN }, () => assert.equal(access.originHeaders(ORIGIN + '/'), null));
	});

	test('wipe drops the headers and secrets the run held', () => {
		const holder = { headers: { authorization: 'Basic abc' }, secrets: ['abc'] };
		const shared = holder.headers;
		access.wipe(holder);
		assert.equal(holder.headers, null);
		assert.deepEqual(shared, {});
		assert.deepEqual(holder.secrets, []);
		assert.doesNotThrow(() => access.wipe(null));
	});
});

test.describe('scrubbing logs', () => {
	test('Authorization, Cookie, Set-Cookie and Access headers lose their values', () => {
		const text = [
			'Authorization: Basic cWE6aHVudGVyMjI=',
			'cookie: session=abc; theme=dark',
			'Set-Cookie: CF_Authorization=eyJhbGciOi.x.y; Path=/; Secure',
			'cf-access-client-secret=' + CF_SECRET,
			'sent Bearer abcdefghijklmnop',
		].join('\n');
		const out = access.scrubText(text);
		['cWE6aHVudGVyMjI', 'session=abc', 'eyJhbGciOi', CF_SECRET, 'abcdefghijklmnop'].forEach((value) =>
			assert.equal(out.includes(value), false, value)
		);
		assert.match(out, /Authorization: \[redacted\]/);
		assert.match(out, /cookie: \[redacted\]/);
	});

	test('URL userinfo and the secret values themselves are removed', () => {
		const out = access.scrubText('Opened https://qa:hunter22@staging.example.com/ with hunter22 in a message', {
			secrets: ['hunter22'],
		});
		assert.equal(out.includes('hunter22'), false);
		assert.equal(out.includes('qa:'), false);
		assert.match(out, /https:\/\/\[redacted\]@staging\.example\.com\//);
		assert.equal(access.scrubText('Opening /pricing.'), 'Opening /pricing.');
	});

	test('scrubHeaders keeps names and hides credential values', () => {
		const out = access.scrubHeaders({
			'Set-Cookie': ['a=1'],
			'content-type': 'text/html',
			authorization: 'Basic x',
			'CF-Access-Client-Secret': 's',
		});
		assert.deepEqual(out, {
			'Set-Cookie': access.REDACTED,
			'content-type': 'text/html',
			authorization: access.REDACTED,
			'CF-Access-Client-Secret': access.REDACTED,
		});
	});

	test('HAR rows keep no URL userinfo', () => {
		assert.equal(
			har.stripUrl('https://qa:hunter22@staging.example.com/app.js?x=1'),
			'https://staging.example.com/app.js'
		);
		assert.equal(har.stripUrl('https://staging.example.com/a@b'), 'https://staging.example.com/a@b');
	});
});
