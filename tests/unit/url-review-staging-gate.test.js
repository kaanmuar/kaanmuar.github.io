/**
 * What a staging / pre-prod review leaves out or tones down (#4713): no Live Reports, owner outreach, threat map,
 * fix-diff desk or IndexNow; lookalike/GBP dropped, threat lists never critical, mail auth informational;
 * 72 h retention; the STAGING / PRE-PROD mark on the PDF, the report page and generated scripts.
 *
 *   node --test tests/unit/url-review-staging-gate.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const gate = require('../../functions/url-review-staging-gate');
const core = require('../../functions/url-review-core');
const publish = require('../../functions/url-review-publish');
const ownerNotice = require('../../functions/url-review-owner-notice');
const threats = require('../../functions/url-review-threats');
const fixDiffWire = require('../../functions/url-review-fix-diff-wire');
const failures = require('../../functions/url-review-failures');
const insights = require('../../functions/url-review-insights');
const evidencePdf = require('../../functions/url-review-evidence-pdf');
const scripts = require('../../js/qa-review-scripts.js');
const staging = require('../../functions/url-review-staging');

const ORIGIN = 'https://staging.example.com';
const record = (extra) =>
	Object.assign(
		{
			id: 'r1',
			status: 'complete',
			createdAt: '2026-12-07T12:00:00.000Z',
			staging: true,
			report: { id: 'r1', host: 'staging.example.com', status: 'complete', staging: { origin: ORIGIN } },
		},
		extra
	);

test.describe('the finding rules', () => {
	test('lookalike and Business Profile findings are dropped', () => {
		assert.equal(gate.stagingSeverity('sec-lookalike', 'high'), null);
		assert.equal(gate.stagingSeverity('local-nap', 'medium'), null);
		assert.equal(gate.stagingSeverity('local-profile', 'low'), null);
	});

	test('threat and block lists are never critical, mail authentication is information only', () => {
		assert.equal(gate.stagingSeverity('sec-safebrowsing', 'critical'), 'low');
		assert.equal(gate.stagingSeverity('sec-threatlists', 'critical'), 'low');
		assert.equal(gate.stagingSeverity('sec-blocklist-spamhaus', 'high'), 'low');
		assert.equal(gate.stagingSeverity('sec-feodo', 'info'), 'info');
		assert.equal(gate.stagingSeverity('sec-spf-all', 'high'), 'info');
		assert.equal(gate.stagingSeverity('sec-dmarc', 'medium'), 'info');
		assert.equal(gate.stagingSeverity('sec-mta-sts', 'low'), 'info');
	});

	test('other findings keep their severity', () => {
		assert.equal(gate.stagingSeverity('sec-hsts', 'medium'), 'medium');
		assert.equal(gate.stagingSeverity('sec-secret-aws-access-key', 'critical'), 'critical');
		assert.equal(gate.findingRule('a11y-contrast'), '');
	});

	test('the analysis applies them only to a staging run', () => {
		const extras = {
			threatLists: {
				sources: [
					{
						ok: true,
						listed: true,
						source: 'urlhaus',
						count: 2,
						host: 'staging.example.com',
						since: '2026-12-01',
						urls: [ORIGIN + '/x'],
						delist: 'https://urlhaus.abuse.ch',
					},
				],
			},
		};
		const level = (stagingRun) =>
			insights
				.analyze({ pages: [{ url: ORIGIN + '/', status: 200, inspect: {} }], extras, limits: {}, staging: stagingRun })
				.findings.find((row) => row.key === 'sec-threatlists').severity;
		assert.equal(level(false), 'critical');
		assert.equal(level(true), 'low');
	});
});

test.describe('nothing public or outbound', () => {
	test('a staging review is held from Live Reports and from owner notices', () => {
		assert.equal(publish.heldReason(record(), []), 'staging');
		assert.equal(ownerNotice.heldBack(record(), {}), 'staging');
		assert.deepEqual(publish.selectPublishable([record()], []).held, { staging: 1 });
		assert.notEqual(publish.heldReason(record({ staging: false, report: { host: 'www.example.com' } }), []), 'staging');
	});

	test('a staging review feeds neither the threat map nor the fix-diff desk', async () => {
		assert.deepEqual(threats.recordsFromReview(record()), []);
		assert.equal(await fixDiffWire.enqueueFromRecord({}, record()), null);
	});

	test('a staging intake drops the IndexNow key', () => {
		const out = core.validateIntake({
			termsAccepted: true,
			termsVersion: core.TERMS_VERSION,
			name: 'Ana Ruiz',
			email: 'ana@example.com',
			reasonCode: 'release',
			frameworks: ['Playwright'],
			url: ORIGIN + '/',
			indexNowKey: 'a'.repeat(32),
			staging: true,
			stagingAttest: true,
			stagingAttestVersion: staging.ATTEST_VERSION,
		});
		assert.equal(out.errors.length, 0);
		assert.equal(out.value.indexNowKey, '');
	});
});

test.describe('short retention', () => {
	test('a staging record is kept 72 hours and is unlisted', () => {
		const before = Date.now();
		const saved = core.intakeRecord(
			{ url: ORIGIN + '/', frameworks: ['Playwright'], pages: 20, depth: 2, staging: true },
			{ id: 'r1', host: 'staging.example.com', status: 'complete' },
			{}
		);
		const kept = saved.expireAt.getTime() - before;
		assert.ok(kept <= gate.RETAIN_MS + 1000 && kept > gate.RETAIN_MS - 60000, String(kept));
		assert.equal(saved.unlisted, true);
		assert.equal(saved.staging, true);
	});

	test('its failure log is kept 72 hours too', () => {
		const ended = Date.parse('2026-12-07T12:00:00Z');
		const failed = failures.failureRecord({ kind: 'failed', url: ORIGIN + '/', staging: true, endedAt: ended });
		assert.equal(failed.expireAt.getTime(), ended + gate.RETAIN_MS);
		const prod = failures.failureRecord({ kind: 'failed', url: ORIGIN + '/', endedAt: ended });
		assert.ok(prod.expireAt.getTime() > ended + gate.RETAIN_MS);
	});
});

test.describe('the STAGING / PRE-PROD mark', () => {
	test('is on the evidence PDF title, body and file name', () => {
		const out = evidencePdf.page(record());
		assert.ok(out.html.includes('<title>' + gate.WATERMARK + ' · '));
		assert.ok(out.html.includes('<p class="stg">' + gate.WATERMARK + '</p>'));
		assert.ok(out.html.includes('class="wm"'));
		assert.match(out.filename, /^qa-lab-staging-/);
		const prod = evidencePdf.page(record({ staging: false, report: { id: 'r1', host: 'www.example.com' } }));
		assert.equal(prod.html.includes(gate.WATERMARK), false);
	});

	test('heads every generated script', () => {
		const report = { host: 'staging.example.com', finalUrl: ORIGIN + '/', pages: [{ url: ORIGIN + '/' }] };
		assert.equal(
			scripts.context(Object.assign({ staging: { origin: ORIGIN } }, report)).label.includes(gate.WATERMARK),
			true
		);
		assert.equal(scripts.context(report).label.includes(gate.WATERMARK), false);
	});

	test('is painted on the report page', () => {
		const source = fs.readFileSync(path.join(__dirname, '../../js/qa-review.js'), 'utf8');
		assert.match(source, /function paintStagingMark\(report\)/);
		assert.match(
			source,
			/paintStagingMark\(report\);\n\t\tpaintStagingParity\(report\);\n\t\tpaintVisuals\(report, paid\);/
		);
		assert.ok(source.includes("'STAGING / PRE-PROD · ' + origin"));
	});
});
