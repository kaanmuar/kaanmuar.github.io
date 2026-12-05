'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const evidenceSarif = require('../../functions/url-review-evidence-sarif');
const evidencePdf = require('../../functions/url-review-evidence-pdf');

const SAMPLE_TARGETED = {
	checkedAt: '2026-11-19T12:00:00.000Z',
	sourcesRead: ['CISA KEV', 'Feodo Tracker'],
	kevHits: [{ cve: 'CVE-2024-9999', software: 'jquery', added: '2026-01-15' }],
	feodoHit: { ip: '45.155.205.42', lastOnline: '2026-11-18' },
};

const PAID_RECORD = {
	paid: true,
	status: 'complete',
	lang: 'en',
	report: {
		id: 'abc123',
		host: 'shop.example.com',
		fetchedAt: '2026-11-19T12:00:00.000Z',
		targeted: SAMPLE_TARGETED,
		insights: {
			findings: [
				{ key: 'sec-kev', verdict: 'fail', severity: 'critical', title: 'KEV', evidence: 'CVE-2024-9999 (jquery)' },
				{ key: 'sec-feodo', verdict: 'fail', severity: 'critical', title: 'Feodo', evidence: '45.155.205.42' },
				{ key: 'sec-hsts', verdict: 'fail', severity: 'medium', title: 'HSTS', evidence: 'missing' },
			],
		},
	},
};

const UNPAID = JSON.parse(JSON.stringify(PAID_RECORD));
UNPAID.paid = false;

test('unpaid report yields no SARIF (#1136)', () => {
	const out = evidenceSarif.sarif(UNPAID, { lang: 'en' });
	assert.equal(out.ok, false);
	assert.equal(out.log, null);
});

test('SARIF 2.1.0 shape: tool.driver and one result per evidence row', () => {
	const gate = evidencePdf.meta(PAID_RECORD);
	assert.equal(gate.ok, true);
	const built = evidenceSarif.sarif(PAID_RECORD, { lang: 'en' });
	assert.equal(built.ok, true);
	const log = built.log;
	assert.equal(log.version, '2.1.0');
	assert.equal(log.runs.length, 1);
	const run = log.runs[0];
	assert.ok(run.tool && run.tool.driver);
	assert.equal(run.tool.driver.name, evidenceSarif.TOOL.name);
	assert.ok(Array.isArray(run.tool.driver.rules));
	assert.ok(run.tool.driver.rules.length >= 1);
	assert.equal(run.results.length, gate.rows.length);
	for (const result of run.results) {
		assert.ok(result.ruleId);
		assert.ok(['error', 'warning', 'note'].includes(result.level));
		assert.ok(result.message && result.message.text);
		const loc = result.locations && result.locations[0];
		const uri = loc.physicalLocation.artifactLocation.uri;
		assert.equal(new URL(uri).hostname, 'shop.example.com');
	}
	assert.ok(built.filename.endsWith('.sarif.json'));
	const parsed = JSON.parse(built.json);
	assert.equal(parsed.version, '2.1.0');
});

test('severity maps to SARIF level', () => {
	assert.equal(evidenceSarif.sarifLevel('critical'), 'error');
	assert.equal(evidenceSarif.sarifLevel('high'), 'error');
	assert.equal(evidenceSarif.sarifLevel('medium'), 'warning');
	assert.equal(evidenceSarif.sarifLevel('low'), 'note');
});

test('empty attack-source findings yield no SARIF', () => {
	const empty = JSON.parse(JSON.stringify(PAID_RECORD));
	empty.report.insights.findings = [{ key: 'sec-hsts', severity: 'medium', title: 'HSTS', evidence: 'missing' }];
	const out = evidenceSarif.sarif(empty, { lang: 'en' });
	assert.equal(out.ok, false);
});