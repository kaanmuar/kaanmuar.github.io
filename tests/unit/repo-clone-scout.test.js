'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const scout = require('../../scripts/repo-clone-scout');

test('isOurs keeps our owner and exact repo out of lookalike lists', () => {
	assert.equal(scout.isOurs('kaanmuar/kaanmuar.github.io'), true);
	assert.equal(scout.isOurs('kaanmuar/other'), true);
	assert.equal(scout.isOurs('Maiiiry/kaanmuar.github.io'), false);
	assert.equal(scout.isOurs(''), true);
});

test('scoreHit ranks forks above bare fingerprint hits', () => {
	const base = { full_name: 'x/y', stargazers_count: 0, pushed_at: '2026-12-01T00:00:00Z', description: '' };
	assert.ok(scout.scoreHit(base, 'fork') > scout.scoreHit(base, 'fingerprint'));
});

test('normalizeRepo maps GitHub fork payloads', () => {
	const n = scout.normalizeRepo({
		full_name: 'a/b',
		html_url: 'https://github.com/a/b',
		fork: true,
		stargazers_count: 2,
		pushed_at: '2026-01-01T00:00:00Z',
		created_at: '2025-01-01T00:00:00Z',
		owner: { login: 'a' },
	});
	assert.equal(n.full_name, 'a/b');
	assert.equal(n.owner, 'a');
	assert.equal(n.fork, true);
});

test('reportMarkdown lists fork count and fingerprints', () => {
	const md = scout.reportMarkdown({
		at: '2026-12-08',
		forks: [
			{
				full_name: 'Maiiiry/kaanmuar.github.io',
				html_url: 'https://github.com/Maiiiry/kaanmuar.github.io',
				stargazers_count: 0,
				pushed_at: '2026-11-01T00:00:00Z',
			},
		],
		ranked: [],
		fingerprintHits: [],
	});
	assert.match(md, /Repo clone scout/);
	assert.match(md, /Maiiiry\/kaanmuar\.github\.io/);
	assert.match(md, /url-review-core/);
});

test('parseArgs reads dry-run, date, and alert', () => {
	const o = scout.parseArgs(['node', 'x', '--dry-run', '--date', '2026-12-01', '--alert']);
	assert.equal(o.dryRun, true);
	assert.equal(o.date, '2026-12-01');
	assert.equal(o.alert, true);
});

test('alertCandidates ignores bare forks; fires on canary and high fingerprint', () => {
	const forkOnly = {
		score: 55,
		reasons: ['fork'],
		details: ['Listed as fork'],
		repo: { full_name: 'Maiiiry/kaanmuar.github.io', html_url: 'https://github.com/Maiiiry/kaanmuar.github.io' },
	};
	const canary = {
		score: 35,
		reasons: ['fingerprint'],
		details: ['blindar-canary → NOTICE'],
		repo: { full_name: 'evil/copy', html_url: 'https://github.com/evil/copy' },
	};
	const product = {
		score: 80,
		reasons: ['fingerprint'],
		details: ['product-url-review → functions/url-review-core.js'],
		repo: { full_name: 'evil/engine', html_url: 'https://github.com/evil/engine' },
	};
	const alerts = scout.alertCandidates({
		ranked: [forkOnly, canary, product],
		fingerprintHits: [
			{ id: 'blindar-canary', repo: 'evil/copy', path: 'NOTICE' },
			{ id: 'product-url-review', repo: 'evil/engine', path: 'functions/url-review-core.js' },
		],
	});
	const names = alerts.map((a) => a.repo.full_name).sort();
	assert.deepEqual(names, ['evil/copy', 'evil/engine']);
});

test('FINGERPRINTS stay high-precision product strings', () => {
	assert.ok(scout.FINGERPRINTS.some((f) => /url-review-core/.test(f.q)));
	assert.ok(scout.FINGERPRINTS.some((f) => /BLINDAR-CANARY/.test(f.q)));
	assert.ok(scout.FINGERPRINTS.every((f) => f.id && f.q && f.kind));
});
