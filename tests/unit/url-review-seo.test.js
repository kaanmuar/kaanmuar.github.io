'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const seo = require('../../functions/url-review-seo');

function collect(pages, opts) {
	const findings = [];
	const add = (area, verdict, severity, key, title, evidence, fix, extra) => {
		findings.push(Object.assign({ area, verdict, severity, key, title, evidence, fix }, extra || {}));
	};
	seo.metaFindings(pages, add, opts);
	return findings;
}

function page(path, fields) {
	const inspect = Object.assign({ title: '', description: '', seo: {} }, fields || {});
	return { path, url: 'https://acme.test' + path, inspect };
}

test('metaFindings flags missing titles and descriptions', () => {
	const findings = collect([
		page('/', { title: '', description: '' }),
		page('/about', { title: 'About', description: 'We build widgets.' }),
	]);
	const missingTitle = findings.find((f) => f.key === 'seo-title-missing' && f.verdict === 'fail');
	const missingDesc = findings.find((f) => f.key === 'seo-description-missing' && f.verdict === 'risk');
	assert.ok(missingTitle);
	assert.deepEqual(missingTitle.pages, ['/']);
	assert.ok(missingDesc);
	assert.ok(missingDesc.pages.includes('/'));
});

test('metaFindings passes when every page has title and description', () => {
	const findings = collect([
		page('/', { title: 'Home', description: 'Welcome.' }),
		page('/about', { title: 'About', description: 'About us.' }),
	]);
	assert.equal(findings.find((f) => f.key === 'seo-title-missing').verdict, 'pass');
	assert.equal(findings.find((f) => f.key === 'seo-description-missing').verdict, 'pass');
});

test('metaFindings reports duplicate titles across indexable URLs', () => {
	const findings = collect(
		[page('/', { title: 'Same', description: 'A' }), page('/b', { title: 'Same', description: 'B' })],
		{ indexablePaths: new Set(['/', '/b']) }
	);
	const dup = findings.find((f) => f.key === 'seo-duplicate-titles');
	assert.ok(dup);
	assert.equal(dup.verdict, 'risk');
	assert.ok(dup.pages.includes('/') && dup.pages.includes('/b'));
});

test('metaFindings skips canonical on noindex paths', () => {
	const findings = collect([page('/private', { title: 'Private', description: 'Hidden', seo: {} })], {
		indexablePaths: new Set(),
		noindexPaths: new Set(['/private']),
	});
	assert.equal(
		findings.find((f) => f.key === 'seo-canonical-missing'),
		undefined
	);
});

test('metaFindings flags long titles', () => {
	const long = 'A'.repeat(seo.TITLE_MAX + 1);
	const findings = collect([
		page('/', { title: long, description: 'ok', seo: { canonicalAbs: 'https://acme.test/' } }),
	]);
	const row = findings.find((f) => f.key === 'seo-title-length');
	assert.ok(row);
	assert.equal(row.severity, 'low');
});

test('groupBy ignores non-indexable pages', () => {
	const pages = [page('/', { title: 'Same' }), page('/hidden', { title: 'Same' })];
	const groups = seo.groupBy(pages, new Set(['/']), (page) => page.inspect.title);
	assert.equal(groups.length, 0);
});
