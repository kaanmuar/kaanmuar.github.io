// Fix-first action queue at the top of the report (#4696).
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ff = require('../../js/qa-review-fix-first.js');

const ROOT = path.join(__dirname, '../..');
const AREAS = ['SEO', 'GEO', 'Analytics', 'Security', 'Accessibility', 'Performance', 'other'];
const row = (id, extra) =>
	Object.assign({ id, verdict: 'fail', severity: 'medium', area: 'SEO', effort: 'hours' }, extra);

test('queue keeps only open findings, in the server rank order', () => {
	const findings = [
		row('F-03', { rank: 3 }),
		row('F-01', { rank: 1 }),
		row('F-09', { verdict: 'pass' }),
		row('F-02', { rank: 2, verdict: 'risk' }),
		row('F-08', { verdict: 'person' }),
	];
	assert.deepEqual(
		ff.queue(findings).map((item) => item.id),
		['F-01', 'F-02', 'F-03']
	);
});

test('queue stops at five and never goes past the cap', () => {
	const findings = Array.from({ length: 12 }, (_, i) => row('F-' + (i + 1), { rank: i + 1 }));
	assert.equal(ff.queue(findings).length, 5);
	assert.equal(ff.queue(findings, 3).length, 3);
	assert.equal(ff.queue(findings, 50).length, 5);
	assert.equal(ff.queue(findings, 0).length, 1);
	assert.equal(ff.openCount(findings), 12);
});

test('queue falls back to priority, then severity, for a report saved without ranks', () => {
	const findings = [
		row('low-prio', { priority: 2 }),
		row('high-prio', { priority: 30 }),
		row('tie-medium', { priority: 10, severity: 'medium' }),
		row('tie-critical', { priority: 10, severity: 'critical' }),
	];
	assert.deepEqual(
		ff.queue(findings).map((item) => item.id),
		['high-prio', 'tie-critical', 'tie-medium', 'low-prio']
	);
});

test('a ranked finding comes before one without a rank', () => {
	const findings = [row('unranked', { priority: 99 }), row('ranked', { rank: 7, priority: 1 })];
	assert.deepEqual(
		ff.queue(findings).map((item) => item.id),
		['ranked', 'unranked']
	);
});

test('queue tolerates missing or odd input and does not mutate it', () => {
	assert.deepEqual(ff.queue(undefined), []);
	assert.deepEqual(ff.queue(null), []);
	assert.deepEqual(ff.queue([null, {}]), []);
	const findings = [row('b', { rank: 2 }), row('a', { rank: 1 })];
	ff.queue(findings);
	assert.equal(findings[0].id, 'b');
});

test('every language has the lede, the impact for each area, and an effort hint (#4696)', () => {
	assert.deepEqual(Object.keys(ff.T).sort(), ['de', 'en', 'es', 'fr', 'it', 'pt']);
	Object.keys(ff.T).forEach((lang) => {
		const words = ff.T[lang];
		['lede', 'more', 'why'].forEach((key) => assert.ok(words[key], lang + ' missing ' + key));
		assert.match(words.lede, /\{n\}/, lang + ' lede takes the count');
		assert.match(words.more, /\{n\}/, lang + ' more takes the count');
		AREAS.forEach((area) => assert.ok(words.impact[area], lang + ' missing impact for ' + area));
		['minutes', 'hours', 'days', 'none'].forEach((key) =>
			assert.ok(words.effort[key], lang + ' missing effort ' + key)
		);
	});
});

test('impact and effort read in the page language and fall back to English', () => {
	assert.equal(ff.impact({ area: 'SEO' }, 'es'), ff.T.es.impact.SEO);
	assert.equal(ff.impact({ area: 'Nope' }, 'de'), ff.T.de.impact.other);
	assert.equal(ff.impact({ area: 'SEO' }, 'xx'), ff.T.en.impact.SEO);
	assert.equal(ff.effort({ effort: 'days' }, 'fr'), ff.T.fr.effort.days);
	assert.equal(ff.effort({}, 'en'), ff.T.en.effort.none);
});

test('the report page mounts the queue and the pages in every language carry it', () => {
	[
		'qa-review.html',
		'qa-review-es.html',
		'qa-review-pt.html',
		'qa-review-de.html',
		'qa-review-fr.html',
		'qa-review-it.html',
	].forEach((file) => {
		const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
		assert.match(html, /id="fix-queue"/, file);
		assert.match(html, /js\/qa-review-fix-first\.js/, file);
	});
	const copy = fs.readFileSync(path.join(ROOT, 'js/qa-review-report-copy.js'), 'utf8');
	assert.equal((copy.match(/queueTitle:/g) || []).length, 6);
});
