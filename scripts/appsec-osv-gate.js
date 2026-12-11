#!/usr/bin/env node
'use strict';
/* OSV-Scanner gate (#4749). Reads `osv-scanner scan --format json` output and fails only on a fixable high or
   critical advisory in a direct production dependency of an npm lockfile (the root package's dependencies or
   optionalDependencies, at the version the lockfile installs at the top level). Everything else is printed as a
   GitHub warning annotation: dev-only and transitive packages, medium and lower severities, advisories with no
   fixed version, and Gradle / Python sources (their lockfiles do not say what is direct or production-only).
   Usage: node scripts/appsec-osv-gate.js osv.json */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const HIGH_SCORE = 7;
const HIGH_LABELS = new Set(['HIGH', 'CRITICAL']);

/** Highest severity of one OSV group: the CVSS score osv-scanner puts in max_severity, else the GHSA label. */
const groupSeverity = (group, vulns) => {
	const score = Number.parseFloat(group?.max_severity);
	if (Number.isFinite(score)) return { score, high: score >= HIGH_SCORE };
	const ids = new Set(group?.ids || []);
	const labels = (vulns || [])
		.filter((v) => ids.has(v.id))
		.map((v) => String(v.database_specific?.severity || '').toUpperCase());
	return { score: null, high: labels.some((l) => HIGH_LABELS.has(l)) };
};

/** Fixed versions the group's advisories name for this package (empty when no release fixes it). */
const fixedVersions = (group, vulns, name) => {
	const ids = new Set(group?.ids || []);
	const out = new Set();
	for (const v of vulns || []) {
		if (!ids.has(v.id)) continue;
		for (const a of v.affected || []) {
			if (a.package?.name !== name) continue;
			for (const r of a.ranges || []) {
				for (const e of r.events || []) if (e.fixed) out.add(e.fixed);
			}
		}
	}
	return [...out];
};

/** name -> installed top-level version for the root package's production dependencies in a v2/v3 npm lockfile. */
const directProdDeps = (lock) => {
	const pkgs = lock?.packages || {};
	const root = pkgs[''] || {};
	const names = [...Object.keys(root.dependencies || {}), ...Object.keys(root.optionalDependencies || {})];
	const out = new Map();
	for (const n of names) {
		const entry = pkgs[`node_modules/${n}`];
		if (entry && !entry.dev) out.set(n, entry.version);
	}
	return out;
};

const isNpmLock = (source) => path.basename(source || '') === 'package-lock.json';

/**
 * Splits osv-scanner JSON into blocking findings and warnings.
 * readLock(sourcePath) returns the parsed lockfile, or null when it cannot be read (then nothing there blocks).
 */
const classify = (report, readLock) => {
	const blocking = [];
	const warnings = [];
	const lockCache = new Map();
	for (const res of report?.results || []) {
		const source = res.source?.path || '';
		const npm = isNpmLock(source);
		if (npm && !lockCache.has(source)) lockCache.set(source, directProdDeps(readLock(source)));
		const direct = npm ? lockCache.get(source) : new Map();
		for (const p of res.packages || []) {
			const { name, version, ecosystem } = p.package || {};
			const dev = (p.dependency_groups || []).includes('dev');
			const isDirectProd = !dev && direct.get(name) === version;
			for (const g of p.groups || []) {
				const sev = groupSeverity(g, p.vulnerabilities);
				const fixed = fixedVersions(g, p.vulnerabilities, name);
				const finding = {
					source,
					name,
					version,
					ecosystem,
					ids: g.ids || [],
					score: sev.score,
					high: sev.high,
					fixed,
					dev,
					directProd: isDirectProd,
				};
				if (npm && sev.high && fixed.length && isDirectProd) blocking.push(finding);
				else warnings.push(finding);
			}
		}
	}
	return { blocking, warnings };
};

const why = (f) => {
	if (!isNpmLock(f.source)) return 'not an npm lockfile';
	if (!f.high) return 'below high';
	if (f.dev) return 'dev-only';
	if (!f.directProd) return 'transitive';
	if (!f.fixed.length) return 'no fixed release';
	return 'blocking';
};

const esc = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

const annotation = (level, f, root) => {
	const file = path.relative(root, f.source) || f.source;
	const score = f.score === null ? 'n/a' : f.score;
	const fix = f.fixed.length ? `fixed in ${f.fixed.join(', ')}` : 'no fixed release';
	return `::${level} file=${esc(file)},title=${esc(`OSV ${f.name}@${f.version}`)}::${esc(
		`${f.ids.join(' ')} score ${score}, ${fix} (${why(f)})`,
	)}`;
};

function main() {
	const file = process.argv[2];
	if (!file) {
		console.error('usage: node scripts/appsec-osv-gate.js osv.json');
		process.exit(2);
	}
	const report = JSON.parse(fs.readFileSync(file, 'utf8'));
	const readLock = (p) => {
		try {
			return JSON.parse(fs.readFileSync(path.isAbsolute(p) ? p : path.join(ROOT, p), 'utf8'));
		} catch {
			return null;
		}
	};
	const { blocking, warnings } = classify(report, readLock);
	const root = process.cwd();
	for (const f of warnings) console.log(annotation('warning', f, root));
	for (const f of blocking) console.log(annotation('error', f, root));
	console.log(`osv gate: ${blocking.length} blocking, ${warnings.length} warning finding(s)`);
	process.exit(blocking.length ? 1 : 0);
}

if (require.main === module) main();
else module.exports = { classify, directProdDeps, fixedVersions, groupSeverity, why };
