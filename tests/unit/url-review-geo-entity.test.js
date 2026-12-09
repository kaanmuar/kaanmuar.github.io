'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const geoEntity = require('../../functions/url-review-geo-entity');
const { english } = require('../../functions/url-review-findings-en');

function page(url, schemaItems) {
	return {
		url,
		inspect: { schema: { items: schemaItems } },
	};
}

function collectFinding(input) {
	const rows = [];
	const report = geoEntity.findings(input, (area, verdict, severity, key, title, evidence, fix, meta) =>
		rows.push({
			area,
			verdict,
			severity,
			key,
			title: english(title),
			evidence: english(evidence),
			fix: fix ? english(fix) : '',
			meta,
		})
	);
	return { rows, report };
}

const completeOrg = {
	types: ['Organization'],
	props: ['name', 'url', 'logo', 'sameAs'],
	sameAs: ['https://twitter.com/acme'],
};

test('resolveEntity prefers home schema then crawled pages', () => {
	const home = page('https://acme.test/', []);
	const about = page('https://acme.test/about', [completeOrg]);
	const resolved = geoEntity.resolveEntity({ home, read: [home, about], face: {} });
	assert.equal(resolved.entityPage.url, about.url);
	assert.equal(resolved.entity.types[0], 'Organization');
});

test('findings pass when the entity is complete and profiles are listed', () => {
	const home = page('https://acme.test/', [completeOrg]);
	const face = { schema: { items: [completeOrg] }, socialLinks: ['https://twitter.com/acme'] };
	const { rows, report } = collectFinding({ home, read: [home], face });
	assert.equal(rows.length, 1);
	assert.equal(rows[0].key, 'geo-entity');
	assert.equal(rows[0].verdict, 'pass');
	assert.ok(report.entity);
});

test('findings flag missing props and unlisted social profiles', () => {
	const partial = {
		types: ['Organization'],
		props: ['name', 'url'],
		sameAs: [],
	};
	const home = page('https://acme.test/', [partial]);
	const face = {
		schema: { items: [partial] },
		socialLinks: ['https://linkedin.com/company/acme'],
	};
	const { rows } = collectFinding({ home, read: [home], face });
	assert.equal(rows.length, 2);
	assert.equal(rows[0].key, 'geo-entity-present');
	assert.equal(rows[1].key, 'geo-entity');
	assert.equal(rows[1].severity, 'low');
	assert.match(rows[1].evidence, /sameAs/);
	assert.match(rows[1].evidence, /linkedin\.com/);
});

test('findings emit none when no entity is published', () => {
	const home = page('https://acme.test/', []);
	const face = { schema: { items: [] }, socialLinks: ['https://x.com/acme', 'https://github.com/acme'] };
	const { rows } = collectFinding({ home, read: [home], face });
	assert.equal(rows.length, 1);
	assert.equal(rows[0].key, 'geo-entity');
	assert.equal(rows[0].severity, 'medium');
	assert.match(rows[0].evidence, /2 profiles/);
});