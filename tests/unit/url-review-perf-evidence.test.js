'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const perfEvidence = require('../../functions/url-review-perf-evidence');
const evidencePdf = require('../../functions/url-review-evidence-pdf');
const headOrder = require('../../functions/url-review-head-order');
const carbon = require('../../functions/url-review-carbon');

const LATE_META_HTML =
	'<html><head>' +
	'<script src="/app.js"></script>' +
	'<link rel="stylesheet" href="/a.css">' +
	'<link rel="preconnect" href="https://cdn.example.com">' +
	'<title>Hi</title>' +
	'<meta charset="utf-8">' +
	'</head><body></body></html>';

function finding(key, verdict, severity, extra) {
	return Object.assign(
		{
			key,
			area: 'Performance',
			verdict,
			severity,
			title: key + ' title',
			evidence: key + ' evidence',
			fix: key + ' fix',
		},
		extra
	);
}

function record(findings, insights) {
	return {
		paid: true,
		status: 'complete',
		lang: 'en',
		id: 'abc123',
		report: {
			id: 'abc123',
			host: 'shop.example.com',
			fetchedAt: '2026-12-08T12:00:00.000Z',
			insights: Object.assign({ findings }, insights),
		},
	};
}

test('only open perf findings are picked; a passing head order and light carbon are not', () => {
	const list = [
		finding('perf-head-order', 'pass', 'info', { fix: '' }),
		finding('perf-carbon', 'pass', 'info', { fix: '' }),
		finding('pf-lcp', 'fail', 'medium'),
		finding('pf-field', 'risk', 'low'),
		finding('pf-lighthouse', 'pass', 'info', { fix: '' }),
		finding('sec-hsts', 'fail', 'medium'),
	];
	const picked = perfEvidence.pick(record(list).report);
	assert.deepEqual(
		picked.findings.map((row) => row.key),
		['pf-lcp', 'pf-field']
	);
	assert.equal(picked.carbon, null);
	assert.equal(picked.headOrder, null);
});

test('a heavy-page carbon finding is open because it carries advice, though its verdict is pass', () => {
	assert.equal(perfEvidence.isOpen(finding('perf-carbon', 'pass', 'info')), true);
	assert.equal(perfEvidence.isOpen(finding('perf-carbon', 'pass', 'info', { fix: '' })), false);
	const blocks = perfEvidence.pick(
		record([finding('perf-carbon', 'pass', 'info')], { carbon: carbon.estimate(4e6, 'browser') }).report
	);
	assert.equal(blocks.carbon.rating, 'F');
	assert.equal(blocks.carbon.bytes, 4000000);
	assert.equal(blocks.carbon.source, 'browser');
});

test('head-order fix lists each move, in the order the check scores', () => {
	const report = headOrder.analyze(LATE_META_HTML, { detail: true });
	assert.ok(report.inversions > 0);
	const fix = perfEvidence.headOrderFix(report);
	assert.equal(fix.truncated, false);
	assert.equal(fix.before.length, 5);
	assert.equal(fix.after.length, 5);
	// The title and charset lead the "after" list.
	assert.match(fix.after[0].snippet, /<title>|<meta charset/);
	assert.ok(fix.moves.every((move) => move.from !== move.to));
	// The preconnect already sits where the weights put it, so only the other four elements move.
	assert.ok(!fix.moves.some((move) => /preconnect/.test(move.snippet)));
	const title = fix.moves.find((move) => /<title>/.test(move.snippet));
	assert.deepEqual([title.from, title.to], [4, 1]);
	const script = fix.moves.find((move) => /app\.js/.test(move.snippet));
	assert.deepEqual([script.from, script.to], [1, 4]);
	// Deterministic: the same HTML gives the same fix.
	assert.deepEqual(fix, perfEvidence.headOrderFix(headOrder.analyze(LATE_META_HTML, { detail: true })));
});

test('head-order fix needs the detail list and an inversion; a long head is marked truncated', () => {
	assert.equal(perfEvidence.headOrderFix(headOrder.analyze(LATE_META_HTML)), null);
	assert.equal(perfEvidence.headOrderFix(null), null);
	const ordered = Array.from({ length: 40 }, (_, i) => ({
		snippet: '<meta n=' + i + '>',
		kind: 'meta',
		from: i + 2,
		to: i + 1,
	}));
	const fix = perfEvidence.headOrderFix({ inversions: 3, total: 55, ordered });
	assert.equal(fix.truncated, true);
	assert.deepEqual(fix.before, []);
	assert.equal(fix.moves.length, 40);
});

test('head-order block is dropped when nothing is out of order', () => {
	const clean = headOrder.analyze(
		'<head><meta charset="utf-8"><title>t</title><link rel="stylesheet" href="/a.css"><script defer src="/a.js"></script></head>',
		{ detail: true }
	);
	assert.equal(clean.inversions, 0);
	assert.equal(perfEvidence.headOrderFix(clean), null);
});

test('evidence PDF gate: perf-only paid report passes, attack-less and perf-less one does not', () => {
	const perfOnly = record([finding('pf-lcp', 'fail', 'medium')]);
	assert.equal(evidencePdf.meta(perfOnly).ok, true);
	const none = record([finding('sec-hsts', 'fail', 'medium'), finding('pf-lcp', 'pass', 'info', { fix: '' })]);
	assert.equal(evidencePdf.meta(none).ok, false);
	const unpaid = record([finding('pf-lcp', 'fail', 'medium')]);
	unpaid.paid = false;
	assert.equal(evidencePdf.meta(unpaid).ok, false);
});

test('PDF page for a perf-only report carries the perf section, head-order moves and carbon line', () => {
	const head = headOrder.analyze(LATE_META_HTML, { detail: true });
	const rec = record(
		[
			finding('perf-head-order', 'risk', 'low', { evidence: '3 moves' }),
			finding('perf-carbon', 'pass', 'info'),
			finding('pf-lcp', 'fail', 'medium', { title: 'LCP 5.1 s <slow>' }),
		],
		{ headOrder: head, carbon: carbon.estimate(4e6, 'browser') }
	);
	const built = evidencePdf.page(rec, { lang: 'en' });
	assert.match(built.html, /Performance evidence/);
	assert.match(built.html, /Suggested &lt;head&gt; order/);
	assert.match(built.html, /LCP 5\.1 s &lt;slow&gt;/);
	assert.match(built.html, /4000 kB · F/);
	assert.ok(!/Sources checked/.test(built.html));
	assert.match(built.filename, /perf-evidence\.pdf$/);
});

test('executive audience keeps the perf findings but not the reorder list', () => {
	const head = headOrder.analyze(LATE_META_HTML, { detail: true });
	const rec = record([finding('perf-head-order', 'risk', 'low'), finding('pf-lcp', 'fail', 'medium')], {
		headOrder: head,
	});
	const built = evidencePdf.page(rec, { lang: 'en', audience: 'executive' });
	assert.match(built.html, /pf-lcp title/);
	assert.ok(!/Suggested &lt;head&gt; order/.test(built.html));
});

test('manifest: perf section with structured blocks; attack-source reports without perf stay unchanged', () => {
	const head = headOrder.analyze(LATE_META_HTML, { detail: true });
	const rec = record([finding('perf-head-order', 'risk', 'low'), finding('pf-field', 'risk', 'low')], {
		headOrder: head,
	});
	const out = evidencePdf.manifest(rec, { lang: 'en' });
	assert.equal(out.ok, true);
	assert.equal(out.pack.kind, 'perf');
	assert.equal(out.pack.integrity.perfFindingCount, 2);
	assert.equal(out.pack.perf.headOrder.inversions, head.inversions);
	assert.ok(out.pack.perf.headOrderFix.moves.length > 0);
	assert.deepEqual(out.pack.perf.findings.map((row) => row.kind).sort(), ['cwv', 'head-order']);
	assert.match(out.filename, /perf-evidence\.json$/);

	const attackOnly = evidencePdf.manifest(
		record([finding('sec-kev', 'fail', 'critical', { title: 'KEV', evidence: 'CVE' })]),
		{ lang: 'en' }
	);
	// No targeted block means no attack rows either, so this gate stays closed.
	assert.equal(attackOnly.ok, false);
});

test('perf keys cover what the insights lane emits for head order and carbon', () => {
	assert.ok(perfEvidence.PERF_KEYS.includes('perf-head-order'));
	assert.ok(perfEvidence.PERF_KEYS.includes('perf-carbon'));
	assert.ok(perfEvidence.PERF_KEYS.includes('pf-cwv'));
});
