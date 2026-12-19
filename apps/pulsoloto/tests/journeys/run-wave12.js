/**
 * Wave 12 — static hosting package + CI workflow paths.
 * J12.1 build-static exits 0 · J12.2 verify-dist · J12.3 pulsoloto-ci.yml paths
 */
'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const REPO_ROOT = path.resolve(ROOT, '../..');
const BUILD_SCRIPT = path.join(ROOT, 'scripts', 'build-static.js');
const VERIFY_SCRIPT = path.join(ROOT, 'scripts', 'verify-dist.js');
const WORKFLOW = path.join(REPO_ROOT, '.github', 'workflows', 'pulsoloto-ci.yml');

function runNode(script, env = {}) {
	const r = spawnSync(process.execPath, [script], {
		cwd: ROOT,
		env: { ...process.env, ...env },
		encoding: 'utf8',
	});
	return r;
}

async function main() {
	const results = [];

	// J12.1 build-static
	if (!fs.existsSync(BUILD_SCRIPT)) throw new Error('J12.1 missing scripts/build-static.js');
	const build = runNode(BUILD_SCRIPT, { PL_BUILD_STAMP: '2026-12-13T12:00:00.000Z' });
	if (build.status !== 0) {
		throw new Error(`J12.1 build-static failed exit ${build.status}\n${build.stdout}\n${build.stderr}`);
	}
	const distIndex = path.join(ROOT, 'dist', 'index.html');
	if (!fs.existsSync(distIndex)) throw new Error('J12.1 dist/index.html not created');
	const built = fs.readFileSync(distIndex, 'utf8');
	if (!built.includes('content="2026-12-13T12:00:00.000Z"')) {
		throw new Error('J12.1 build stamp meta not injected');
	}
	results.push({ id: 'J12.1', ok: true, note: 'build-static → dist + stamp' });

	// J12.2 verify-dist
	if (!fs.existsSync(VERIFY_SCRIPT)) throw new Error('J12.2 missing scripts/verify-dist.js');
	const verify = runNode(VERIFY_SCRIPT);
	if (verify.status !== 0) {
		throw new Error(`J12.2 verify-dist failed exit ${verify.status}\n${verify.stdout}\n${verify.stderr}`);
	}
	results.push({ id: 'J12.2', ok: true, note: 'index, sw, css, pulse-engine' });

	// J12.3 workflow YAML paths
	if (!fs.existsSync(WORKFLOW)) throw new Error('J12.3 missing .github/workflows/pulsoloto-ci.yml');
	const yaml = fs.readFileSync(WORKFLOW, 'utf8');
	if (!/apps\/pulsoloto/.test(yaml)) {
		throw new Error('J12.3 workflow must reference apps/pulsoloto');
	}
	if (!/working-directory:\s*apps\/pulsoloto/m.test(yaml)) {
		throw new Error('J12.3 workflow missing working-directory: apps/pulsoloto');
	}
	if (!/fix\/\*\*/.test(yaml)) {
		throw new Error('J12.3 workflow must trigger on fix/** pushes');
	}
	if (!/npm test/.test(yaml)) {
		throw new Error('J12.3 workflow must run npm test');
	}
	if (!/actions\/checkout@/.test(yaml) || !/actions\/setup-node@/.test(yaml)) {
		throw new Error('J12.3 workflow must use checkout and setup-node');
	}
	results.push({ id: 'J12.3', ok: true, note: 'pulsoloto-ci.yml paths + fix/**' });

	console.log(JSON.stringify({ wave: 12, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
