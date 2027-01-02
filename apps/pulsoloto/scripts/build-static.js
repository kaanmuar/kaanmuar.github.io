/**
 * Copy web/ → dist/ for static hosting; inject build-stamp meta in HTML; forbid ref-shot assets.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const WEB = path.join(ROOT, 'web');
const DIST = path.join(ROOT, 'dist');
const STAMP = process.env.PL_BUILD_STAMP || new Date().toISOString();
const BUILD_META = `<meta name="x-pulsoloto-build" content="${STAMP}"/>`;

function rmDist() {
	if (fs.existsSync(DIST)) fs.rmSync(DIST, { recursive: true, force: true });
}

function copyEntry(src, dest) {
	const st = fs.statSync(src);
	if (st.isDirectory()) {
		fs.mkdirSync(dest, { recursive: true });
		for (const name of fs.readdirSync(src)) {
			copyEntry(path.join(src, name), path.join(dest, name));
		}
		return;
	}
	fs.copyFileSync(src, dest);
}

function walkFiles(dir, visit) {
	for (const name of fs.readdirSync(dir)) {
		const p = path.join(dir, name);
		if (fs.statSync(p).isDirectory()) walkFiles(p, visit);
		else visit(p);
	}
}

function injectBuildMeta(htmlPath) {
	let html = fs.readFileSync(htmlPath, 'utf8');
	if (/name=["']x-pulsoloto-build["']/i.test(html)) return;
	if (/<meta\s+charset/i.test(html)) {
		html = html.replace(/(<meta\s+charset[^>]*\/?>)/i, `$1\n  ${BUILD_META}`);
	} else if (/<head[^>]*>/i.test(html)) {
		html = html.replace(/<head[^>]*>/i, (m) => `${m}\n  ${BUILD_META}`);
	} else {
		throw new Error(`build-static: no <head> for meta inject: ${htmlPath}`);
	}
	fs.writeFileSync(htmlPath, html);
}

const TEXT_EXT = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.md', '.svg', '.txt']);

function assertNoRefShot(distDir) {
	walkFiles(distDir, (file) => {
		const rel = path.relative(distDir, file);
		if (/ref-shot/i.test(rel)) {
			throw new Error(`build-static: ref-shot in dist path: ${rel}`);
		}
		const ext = path.extname(file).toLowerCase();
		if (!TEXT_EXT.has(ext)) return;
		const text = fs.readFileSync(file, 'utf8');
		if (/ref-shot/i.test(text)) {
			throw new Error(`build-static: ref-shot string in dist file: ${rel}`);
		}
	});
}

function main() {
	if (!fs.existsSync(WEB)) {
		console.error('build-static: missing web/ at', WEB);
		process.exit(1);
	}
	rmDist();
	fs.mkdirSync(DIST, { recursive: true });
	copyEntry(WEB, DIST);
	walkFiles(DIST, (file) => {
		if (file.endsWith('.html')) injectBuildMeta(file);
	});
	assertNoRefShot(DIST);
	console.log(JSON.stringify({ ok: true, stamp: STAMP, dist: DIST }));
}

main();
