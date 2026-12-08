'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const fixVerify = require('../../functions/url-review-fix-verify');
const core = require('../../functions/url-review-core');

function report(host, overall, findings) {
	return {
		host: host || 'example.com',
		insights: {
			score: { overall: overall || 0, areas: {} },
			findings: findings || [],
		},
	};
}

function finding(key, verdict, title) {
	return { key, verdict, title: title || key, area: 'Security', severity: 'high' };
}

test('diff classifies resolved, persisted, regressed, and new', () => {
	const before = report('shop.example', 55, [
		finding('a', 'fail', 'Missing HSTS'),
		finding('b', 'risk', 'Weak TLS'),
		finding('c', 'pass', 'OK header'),
		finding('d', 'fail', 'Old problem'),
	]);
	const after = report('shop.example', 72, [
		finding('b', 'fail', 'Weak TLS'),
		finding('c', 'fail', 'OK header'),
		finding('e', 'fail', 'New leak'),
		finding('d', 'fail', 'Old problem'),
	]);
	const out = fixVerify.diff(before, after);
	assert.deepEqual(out.counts, { resolved: 1, persisted: 1, regressed: 2, neu: 1 });
	assert.deepEqual(
		out.resolved.map((row) => row.key),
		['a']
	);
	assert.deepEqual(
		out.persisted.map((row) => row.key),
		['d']
	);
	assert.deepEqual(
		out.regressed.map((row) => row.key).sort(),
		['b', 'c']
	);
	assert.deepEqual(
		out.neu.map((row) => row.key),
		['e']
	);
	assert.match(out.clientSummary, /shop\.example/);
	assert.match(out.clientSummary, /55 → 72/);
	assert.match(out.clientSummary, /Resolved \(1\):/);
	assert.match(out.clientSummary, /Regressed \(2\):/);
});

test('compareRuns attaches fixVerify on history', () => {
	const previous = Object.assign(report('x.test', 60, [finding('k', 'fail', 'One')]), {
		id: 'p1',
		fetchedAt: '2026-11-01',
	});
	const now = Object.assign(report('x.test', 80, []), { id: 'n1' });
	const history = core.compareRuns(previous, now);
	assert.ok(history.fixVerify);
	assert.equal(history.fixVerify.counts.resolved, 1);
	assert.equal(history.fixVerify.counts.persisted, 0);
});