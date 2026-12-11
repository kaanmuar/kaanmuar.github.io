'use strict';
// #4749: the OSV gate blocks only fixable high/critical advisories in direct production npm dependencies.
const test = require('node:test');
const assert = require('node:assert/strict');
const { classify, directProdDeps, fixedVersions, groupSeverity, why } = require('../../scripts/appsec-osv-gate.js');

const vuln = (id, name, fixed, severity) => ({
	id,
	database_specific: severity ? { severity } : {},
	affected: [{ package: { name }, ranges: [{ events: fixed ? [{ introduced: '0' }, { fixed }] : [{ introduced: '0' }] }] }],
});

const pkg = (name, version, { score = '7.5', fixed = '9.9.9', groups, severity } = {}) => ({
	package: { name, version, ecosystem: 'npm' },
	dependency_groups: groups,
	groups: [{ ids: [`GHSA-${name}`], max_severity: score }],
	vulnerabilities: [vuln(`GHSA-${name}`, name, fixed, severity)],
});

const LOCK = {
	packages: {
		'': { dependencies: { ws: '^8.0.0', express: '^4' }, optionalDependencies: { sharp: '*' }, devDependencies: { vitest: '*' } },
		'node_modules/ws': { version: '8.22.0' },
		'node_modules/express': { version: '4.0.0' },
		'node_modules/sharp': { version: '0.1.0' },
		'node_modules/vitest': { version: '1.0.0', dev: true },
		'node_modules/express/node_modules/ws': { version: '7.0.0' },
	},
};

const report = (source, packages) => ({ results: [{ source: { path: source }, packages }] });
const run = (r, lock = LOCK) => classify(r, () => lock);

test('directProdDeps lists dependencies and optionalDependencies at their top-level versions', () => {
	const m = directProdDeps(LOCK);
	assert.deepEqual([...m.entries()].sort(), [
		['express', '4.0.0'],
		['sharp', '0.1.0'],
		['ws', '8.22.0'],
	]);
	assert.equal(directProdDeps(null).size, 0);
});

test('a fixable high advisory in a direct production dependency blocks', () => {
	const { blocking, warnings } = run(report('/r/package-lock.json', [pkg('ws', '8.22.0')]));
	assert.equal(blocking.length, 1);
	assert.equal(warnings.length, 0);
	assert.equal(why(blocking[0]), 'blocking');
});

test('critical by GHSA label blocks when there is no CVSS score', () => {
	const { blocking } = run(report('/r/package-lock.json', [pkg('express', '4.0.0', { score: '', severity: 'CRITICAL' })]));
	assert.equal(blocking.length, 1);
});

test('dev-only, transitive, nested older copy, medium and unfixed findings only warn', () => {
	const cases = [
		[pkg('vitest', '1.0.0', { groups: ['dev'] }), 'dev-only'],
		[pkg('minimatch', '1.0.0'), 'transitive'],
		[pkg('ws', '7.0.0'), 'transitive'],
		[pkg('ws', '8.22.0', { score: '6.9' }), 'below high'],
		[pkg('ws', '8.22.0', { score: '', severity: 'MODERATE' }), 'below high'],
		[pkg('ws', '8.22.0', { fixed: null }), 'no fixed release'],
	];
	for (const [p, reason] of cases) {
		const { blocking, warnings } = run(report('/r/package-lock.json', [p]));
		assert.equal(blocking.length, 0, reason);
		assert.equal(why(warnings[0]), reason);
	}
});

test('Gradle and Python sources never block', () => {
	const gradle = pkg('com.example:lib', '1.0', { score: '9.8' });
	gradle.package.ecosystem = 'Maven';
	const { blocking, warnings } = run(report('/r/android/app/gradle.lockfile', [gradle]));
	assert.equal(blocking.length, 0);
	assert.equal(why(warnings[0]), 'not an npm lockfile');
});

test('an unreadable lockfile cannot block', () => {
	const { blocking } = classify(report('/r/package-lock.json', [pkg('ws', '8.22.0')]), () => null);
	assert.equal(blocking.length, 0);
});

test('groupSeverity and fixedVersions read only the advisories in the group', () => {
	const vulns = [vuln('A', 'ws', '1.2.3', 'LOW'), vuln('B', 'ws', '2.0.0', 'HIGH'), vuln('C', 'other', '3.0.0')];
	assert.deepEqual(groupSeverity({ ids: ['A'], max_severity: '' }, vulns), { score: null, high: false });
	assert.deepEqual(groupSeverity({ ids: ['B'], max_severity: '' }, vulns), { score: null, high: true });
	assert.deepEqual(groupSeverity({ ids: ['A'], max_severity: '9.1' }, vulns), { score: 9.1, high: true });
	assert.deepEqual(fixedVersions({ ids: ['A', 'B', 'C'] }, vulns, 'ws').sort(), ['1.2.3', '2.0.0']);
});
