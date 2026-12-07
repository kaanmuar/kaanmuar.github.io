/**
 * Consent before/after proof on findings (#4709).
 *
 *   npm run test:review
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const consentProof = require('../../js/qa-review-consent-proof.js');
const insights = require('../../functions/url-review-insights');
const core = require('../../functions/url-review-core');

const URL_ = 'https://www.example.org/';
const HEADERS = { 'content-type': 'text/html' };
const GTM = '<script src="https://www.googletagmanager.com/gtm.js?id=GTM-TEST"></script>';
const COOKIEBOT =
	'<script src="https://consent.cookiebot.com/uc.js" data-cbid="cb-test"></script>';

const sampleConsent = {
	banner: 'Cookiebot',
	rejectLabel: 'Decline',
	rejected: true,
	before: {
		vendors: [{ name: 'Google Tag Manager', hits: 3, denied: 0, loads: 1 }],
		cookies: [{ name: '_ga', domain: '.example.org', third: false }],
	},
	after: {
		vendors: [{ name: 'Google Tag Manager', hits: 1, denied: 0, loads: 0 }],
		cookies: [{ name: '_gid', domain: '.example.org', third: false }],
		kept: 1,
	},
};

test('fromConsent keeps before/after vendor and cookie rows', () => {
	const proof = consentProof.fromConsent(sampleConsent);
	assert.equal(proof.banner, 'Cookiebot');
	assert.equal(proof.before.vendors[0].name, 'Google Tag Manager');
	assert.equal(proof.before.vendors[0].hits, 3);
	assert.equal(proof.after.cookies[0].name, '_gid');
	assert.equal(proof.after.kept, 1);
});

test('attach sets consentProof only on analytics consent keys', () => {
	const findings = [
		{ key: 'an-firing', title: 'a' },
		{ key: 'an-reject', title: 'b' },
		{ key: 'sec-hsts', title: 'c' },
	];
	consentProof.attach(findings, sampleConsent);
	assert.ok(findings[0].consentProof);
	assert.ok(findings[1].consentProof);
	assert.equal(findings[2].consentProof, undefined);
});

test('html renders before and after columns with tracking cookies row', () => {
	const html = consentProof.html(consentProof.fromConsent(sampleConsent), {
		t: (key, vars) => {
			const map = {
				consentProofTitle: 'Network and storage proof (browser pass)',
				thTool: 'Tool',
				tileBefore: 'Before a choice',
				tileAfter: 'After Reject',
				trackingCookies: 'Tracking cookies',
				requests: '{n} tracking requests',
				pings: '{n} cookieless pings',
				loadedNothing: 'script loaded, nothing sent',
				none: 'None',
				keptBefore: '{n} kept from before',
				bannerShowing: '{banner} was showing.',
				bannerRejected: 'Pressed “{label}”.',
				pingsNote: 'Cookieless pings note.',
			};
			let text = map[key] || key;
			Object.entries(vars || {}).forEach(([k, v]) => {
				text = text.replace('{' + k + '}', String(v));
			});
			return text;
		},
		esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'),
	});
	assert.match(html, /consent-proof/);
	assert.match(html, /Google Tag Manager/);
	assert.match(html, /_ga/);
	assert.match(html, /_gid/);
	assert.match(html, /Before a choice/);
	assert.match(html, /After Reject/);
});

test('insights analyze attaches consentProof to browser consent findings', () => {
	const result = insights.analyze({
		pages: [
			{
				url: URL_,
				path: '/',
				status: 200,
				ms: 120,
				depth: 0,
				inspect: core.analyzeHtml(GTM + COOKIEBOT, HEADERS, URL_),
			},
		],
		browser: { ok: true, consent: sampleConsent, start: { status: 200 } },
	});
	const firing = result.findings.find((item) => item.key === 'an-firing');
	const hsts = result.findings.find((item) => item.key === 'sec-hsts');
	if (firing) assert.ok(firing.consentProof, 'an-firing should carry proof when browser consent exists');
	if (hsts) assert.equal(hsts.consentProof, undefined);
});