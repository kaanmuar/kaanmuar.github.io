'use strict';

// Every key shape here is synthetic and built at runtime, so no fixture is a real secret and no scanner flags the file.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const secrets = require('../../functions/url-review-secrets');
const core = require('../../functions/url-review-core');
const insights = require('../../functions/url-review-insights');
const { english } = require('../../functions/url-review-findings-en');

const ALNUM = 'aB3dE5gH7jK9mN2pQ4sT6vW8yZ';
const HEX = '0123456789abcdef';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ234567';
const B64 = 'AbCdEfGh1234IjKlMnOp5678QrStUvWx9+Yz/';

// A deterministic string with no repeated runs, so the filler check does not skip it.
function fake(n, chars = ALNUM) {
	return Array.from({ length: n }, (_, i) => chars[(i * 7 + 3) % chars.length]).join('');
}

const b64url = (value) =>
	Buffer.from(JSON.stringify(value)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const jwt = (claims) => [b64url({ alg: 'HS256', typ: 'JWT' }), b64url(claims), fake(43)].join('.');

const LEAKS = {
	'aws-access-key': () => 'AK' + 'IA' + fake(16, UPPER),
	'stripe-secret': () => 'sk_' + 'live_' + fake(24),
	'openai-key': () => 'sk-' + 'proj-' + fake(40) + 'T3Blbk' + 'FJ' + fake(40),
	'anthropic-key': () => 'sk-' + 'ant-api03-' + fake(93),
	'private-key': () => '-----BEGIN ' + 'RSA PRIVATE KEY-----\n' + fake(64, B64),
	'gcp-service-account': () => '{"type": "service' + '_account", "project_id": "demo"}',
	'google-oauth-secret': () => 'GOC' + 'SPX-' + fake(28),
	'slack-token': () => 'xo' + 'xb-' + '1234567890123-' + fake(24),
	'slack-webhook': () =>
		'https://hooks.' + 'slack.com/services/T0' + fake(8, UPPER) + '/B0' + fake(8, UPPER) + '/' + fake(24),
	'twilio-key': () => "twilio.init('S" + 'K' + fake(32, HEX) + "')",
	'sendgrid-key': () => 'S' + 'G.' + fake(22) + '.' + fake(43),
	'github-token': () => 'gh' + 'p_' + fake(36),
	'gitlab-token': () => 'gl' + 'pat-' + fake(20),
	'mailgun-key': () => "mailgun.client({ key: 'ke" + 'y-' + fake(32, HEX) + "' })",
	'shopify-token': () => 'shp' + 'at_' + fake(32, HEX),
	'npm-token': () => 'np' + 'm_' + fake(36),
	jwt: () => jwt({ role: 'service_role', iss: 'supabase' }),
};

test('each leak shape is found with its type and at most a 4-character tail', () => {
	Object.entries(LEAKS).forEach(([type, make]) => {
		const value = make();
		const hits = secrets.scan('<script>var cfg = ' + JSON.stringify(value) + ';</script>', 'https://shop.example.com/');
		const hit = hits.find((row) => row.type === type);
		assert.ok(hit, type + ' not found');
		assert.equal(hit.level, 'leak', type);
		assert.ok(hit.tail.length <= 4, type);
		assert.ok(!JSON.stringify(hits).includes(value.slice(0, 12)), type + ' leaked into the hit');
	});
});

test('the private-key and service-account hits keep no tail', () => {
	const pem = secrets.scan(LEAKS['private-key'](), '/');
	assert.equal(pem[0].tail, '');
	const sa = secrets.scan(LEAKS['gcp-service-account'](), '/');
	assert.equal(sa[0].tail, '');
});

test('a private-key header with no key body (a crypto library constant) is not a leak', () => {
	const lib = 'var H="-----BEGIN ' + 'RSA PRIVATE KEY-----";if(s.indexOf(H)===0)parse(s)';
	assert.deepEqual(secrets.scan(lib, '/app.js'), []);
});

test('public-by-design keys are listed as public, never as a leak', () => {
	const text = [
		'pk_' + 'live_' + fake(24),
		"apiKey: 'AI" + 'za' + fake(35) + "'",
		'https://' + fake(32, HEX) + '@o12345.ingest.sentry.io/678',
	].join('\n');
	const hits = secrets.scan(text, '/');
	assert.deepEqual(hits.map((hit) => hit.type).sort(), ['google-api-key', 'sentry-dsn', 'stripe-publishable']);
	assert.ok(hits.every((hit) => hit.level === 'public' && hit.severity === 'info'));
});

test('filler and documentation samples are skipped', () => {
	const text = [
		'sk_' + 'live_' + 'x'.repeat(24),
		'AK' + 'IA' + 'IOSFODNN7' + 'EXAMPLE',
		'gh' + 'p_' + '0'.repeat(36),
	].join(' ');
	assert.deepEqual(secrets.scan(text, '/'), []);
});

test('generic shapes need their provider named nearby', () => {
	assert.deepEqual(secrets.scan("var k='ke" + 'y-' + fake(32, HEX) + "'", '/'), []);
	assert.deepEqual(secrets.scan("id='S" + 'K' + fake(32, HEX) + "'", '/'), []);
});

test('only JWTs with admin claims count', () => {
	assert.equal(secrets.jwtAdmin(jwt({ role: 'anon', iss: 'supabase' })), '');
	assert.equal(secrets.jwtAdmin(jwt({ sub: '42' })), '');
	assert.equal(secrets.jwtAdmin(jwt({ role: 'service_role' })), 'Supabase service_role');
	assert.equal(secrets.jwtAdmin(jwt({ admin: true })), 'JWT admin');
	assert.equal(secrets.jwtAdmin(jwt({ roles: ['user', 'Admin'] })), 'JWT admin');
	assert.equal(secrets.jwtAdmin('eyJ.not-base64.x'), '');
});

test('a script address loses its query and fragment', () => {
	assert.equal(secrets.where('https://cdn.example.com/app.js?token=abc#x'), 'https://cdn.example.com/app.js');
});

test('hits are merged once per type, tail and place, and capped', () => {
	const one = { type: 'github-token', level: 'leak', tail: 'abcd', where: '/' };
	assert.equal(secrets.merge([[one], [Object.assign({}, one)]]).length, 1);
	const many = Array.from({ length: 40 }, (_, i) => Object.assign({}, one, { tail: String(i) }));
	assert.equal(secrets.merge([many]).length, secrets.MAX_HITS);
});

test('a long run of key-like text scans quickly', () => {
	const started = Date.now();
	secrets.scan('sk-' + 'a'.repeat(200000) + ' eyJ' + 'b'.repeat(200000) + '-----BEGIN ' + 'A '.repeat(50000), '/');
	assert.ok(Date.now() - started < 1500);
});

const PAGE_URL = 'https://shop.example.com/';
const HEADERS = { 'content-type': 'text/html', 'strict-transport-security': 'max-age=63072000' };

function review(html, browser) {
	const page = {
		url: PAGE_URL,
		path: '/',
		status: 200,
		ms: 100,
		depth: 0,
		inspect: core.analyzeHtml(html, HEADERS, PAGE_URL),
	};
	return insights.analyze({ pages: [page], robotsText: '', browser }).findings;
}

test('a leak in the HTML becomes one failing finding with masked evidence in English', () => {
	const value = LEAKS['github-token']();
	const findings = review(
		'<html lang="en"><head><title>Shop</title></head><body><script>window.t="' + value + '"</script></body></html>'
	);
	const row = findings.find((item) => item.key === 'sec-secrets');
	assert.ok(row);
	assert.equal(row.verdict, 'fail');
	assert.equal(row.severity, 'critical');
	const text = english(row.titleMsg || row.title) + ' ' + english(row.evidenceMsg || row.evidence);
	assert.match(text, /GitHub access token in \/ \(ends in /);
	assert.ok(!JSON.stringify(row).includes(value.slice(0, 12)));
	assert.ok(!findings.some((item) => item.key === 'sec-secrets-public'));
});

test('keys seen in browser-read scripts reach the finding, and public keys only add a pass note', () => {
	const browser = {
		ok: true,
		secrets: secrets.scan(LEAKS['stripe-secret']() + ' pk_' + 'live_' + fake(24), 'https://cdn.example.com/app.js?v=1'),
	};
	const findings = review('<html lang="en"><head><title>Shop</title></head><body>Hi</body></html>', browser);
	const leak = findings.find((item) => item.key === 'sec-secrets');
	assert.ok(leak);
	assert.match(
		english(leak.evidenceMsg || leak.evidence),
		/Stripe secret key in https:\/\/cdn\.example\.com\/app\.js \(ends in/
	);
	const open = findings.find((item) => item.key === 'sec-secrets-public');
	assert.equal(open.verdict, 'pass');
	assert.equal(open.severity, 'info');
});

test('an older cloud-key alert is not listed twice next to the new finding', () => {
	const value = LEAKS['aws-access-key']();
	const html = '<html lang="en"><head><title>Shop</title></head><body>' + value + '</body></html>';
	const page = {
		url: PAGE_URL,
		path: '/',
		status: 200,
		ms: 100,
		depth: 0,
		inspect: core.analyzeHtml(html, HEADERS, PAGE_URL),
	};
	const alerts = [
		{
			id: 'AL-01',
			level: 'Leak',
			title: 'A cloud-key shape is in the public HTML',
			detail: 'x',
			secret: 'aws-access-key',
		},
	];
	const findings = insights.analyze({ pages: [page], robotsText: '', alerts }).findings;
	assert.ok(findings.some((item) => item.key === 'sec-secrets'));
	assert.ok(!findings.some((item) => /^sec-leak-/.test(item.key)));
});
