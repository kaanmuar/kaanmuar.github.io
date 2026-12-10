'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const brief = require('../../functions/url-review-agency-outcome-brief');

const GSC_MAP = {
	version: 1,
	queries: 1,
	byQuery: {
		widgets: { owner: '/', rivals: ['/blog/widgets'] },
	},
};

test('payload locks GSC without extras.gsc', () => {
	const data = brief.payload({ host: 'shop.example.com', insights: { score: { overall: 72, grade: 'C' } } });
	assert.equal(data.sections.gscCannibal.status, 'locked');
});

test('payload includes cannibal rows when GSC connected', () => {
	const data = brief.payload({
		host: 'shop.example.com',
		extras: { gsc: { ok: true } },
		insights: { cannibalMap: GSC_MAP, score: { overall: 80, grade: 'B' } },
	});
	assert.equal(data.sections.gscCannibal.status, 'ready');
	assert.equal(data.sections.gscCannibal.rows[0].query, 'widgets');
});

test('payload locks IndexNow gap without owner proof', () => {
	const data = brief.payload({
		host: 'shop.example.com',
		insights: { contentGap: { rows: [{ path: '/new', action: 'create' }] } },
	});
	assert.equal(data.sections.indexNowGap.status, 'locked');
});

test('html escapes host and includes branding eyebrow', () => {
	const data = brief.payload({ host: 'safe.example.com', statement: 'Summary <test>' });
	const page = brief.html(data, { companyName: 'Acme Agency', byline: 'By Acme' });
	assert.match(page, /Acme Agency/);
	assert.match(page, /Summary &lt;test&gt;/);
	assert.doesNotMatch(page, /<test>/);
});

test('briefPagePath builds agency-outcome-brief share URL', () => {
	const url = brief.briefPagePath('https://carlosandmunoz.com/agency-outcome-brief.html', 'abc123', 'tok.en');
	assert.match(url, /agency-outcome-brief\.html\?share=abc123/);
});

test('reportContext includes owner-proof and probe-scope chips when proof is on the report', () => {
	const data = brief.payload({
		host: 'shop.example.com',
		ownerProof: { kind: 'site', how: 'dns', checked: true },
		insights: {
			findings: [{ key: 'sec-cors-wildcard', verdict: 'risk', title: 'CORS' }],
			score: { overall: 70, grade: 'C' },
		},
	});
	assert.ok(data.reportContext);
	assert.match(data.reportContext.ownerProofLabel, /Site DNS verified/);
	assert.deepEqual(data.reportContext.probeChips, ['Passive checks ran', 'Active probes ran']);
});

test('reportContext notes ruleStats soft demotion when feedbackDemote is set', () => {
	const data = brief.payload({
		host: 'shop.example.com',
		ownerProof: { kind: 'own' },
		insights: {
			findings: [
				{ key: 'seo-title', verdict: 'fail', title: 'Title', feedbackDemote: 0.42 },
				{ key: 'seo-meta', verdict: 'pass', title: 'Meta' },
			],
			score: { overall: 70, grade: 'C' },
		},
	});
	assert.equal(data.reportContext.feedbackDemoteCount, 1);
	assert.match(data.reportContext.feedbackDemoteNote, /ruleStats/);
	const page = brief.html(data);
	assert.match(page, /report-chips/);
	assert.match(page, /demote-note/);
	assert.match(page, /soft-demoted priority/);
});

test('clientSummaryMarkdown lists chips, demote note, and section highlights', () => {
	const data = brief.payload({
		host: 'shop.example.com',
		statement: 'Executive summary line.',
		fetchedAt: '2026-11-14T12:00:00.000Z',
		ownerProof: { kind: 'site', how: 'dns', checked: true },
		extras: { gsc: { ok: true } },
		insights: {
			cannibalMap: GSC_MAP,
			findings: [
				{ key: 'seo-title', verdict: 'fail', title: 'Title', feedbackDemote: 0.42 },
				{ key: 'sec-csp-bypass', verdict: 'fail', severity: 'high', title: 'CSP bypass pattern' },
			],
			score: { overall: 70, grade: 'C' },
		},
	});
	const text = brief.clientSummaryMarkdown(data, { companyName: 'Acme Agency' });
	assert.match(text, /Acme Agency — shop\.example\.com/);
	assert.match(text, /Executive summary line\./);
	assert.match(text, /Site DNS verified/);
	assert.match(text, /Passive checks ran/);
	assert.match(text, /ruleStats/);
	assert.match(text, /Query "widgets"/);
	assert.match(text, /high: CSP bypass pattern/);
});

test('html includes copy client summary control and embedded plaintext', () => {
	const data = brief.payload({
		host: 'shop.example.com',
		ownerProof: { kind: 'own' },
		insights: { score: { overall: 70, grade: 'C' }, findings: [] },
	});
	const page = brief.html(data, { companyName: 'Acme' });
	assert.match(page, /id="agency-brief-copy"/);
	assert.match(page, /Copy client summary/);
	assert.match(page, /id="agency-client-summary"/);
	assert.match(page, /agency-outcome-brief-page\.js/);
	assert.match(page, /Scope &amp; verification/);
});

test('html is print-ready and hides internal finding keys', () => {
	const data = brief.payload({
		host: 'shop.example.com',
		ownerProof: { kind: 'site' },
		extras: { gsc: { ok: true } },
		insights: {
			cannibalMap: GSC_MAP,
			findings: [
				{
					key: 'sec-csp-bypass',
					verdict: 'fail',
					severity: 'high',
					title: 'CSP bypass pattern',
					fix: '--- a/.htaccess\n+++ b/.htaccess\n@@\n+Header set Content-Security-Policy "default-src self"',
				},
			],
			score: { overall: 70, grade: 'C' },
		},
	});
	const page = brief.html(data, { companyName: 'Acme' });
	assert.match(page, /@media print/);
	assert.match(page, /Print or save as PDF/);
	assert.match(page, /class="fix-diff"/);
	assert.match(page, /badge-proof/);
	assert.doesNotMatch(page, /sec-csp-bypass/);
});