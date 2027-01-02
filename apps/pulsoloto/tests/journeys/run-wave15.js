/**
 * Wave 15 — Sentry client stub (no network).
 * J15.1 PulsoSentry loads · J15.2 no DSN → captureMessage no throw
 * Port: web 8831
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const WEB = path.join(ROOT, 'web');
const PORT = 8831;

function contentType(p) {
	if (p.endsWith('.css')) return 'text/css';
	if (p.endsWith('.js')) return 'application/javascript';
	if (p.endsWith('.json')) return 'application/json';
	if (p.endsWith('.webmanifest')) return 'application/manifest+json';
	return 'text/html';
}

function startServer() {
	return new Promise((resolve) => {
		const server = http.createServer((req, res) => {
			let url = decodeURIComponent(req.url.split('?')[0]);
			if (url === '/') url = '/index.html';
			const file = path.join(WEB, url.replace(/^\//, ''));
			if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
				res.writeHead(404);
				res.end('no');
				return;
			}
			const ct = file.endsWith('sw.js') ? 'application/javascript' : contentType(file);
			res.writeHead(200, { 'Content-Type': ct });
			fs.createReadStream(file).pipe(res);
		});
		server.listen(PORT, '127.0.0.1', () => resolve(server));
	});
}

async function main() {
	const results = [];

	const stubPath = path.join(WEB, 'js', 'sentry-stub.js');
	if (!fs.existsSync(stubPath)) throw new Error('J15.0 missing web/js/sentry-stub.js');
	const stubSrc = fs.readFileSync(stubPath, 'utf8');
	if (!/PulsoSentry/.test(stubSrc) || !/__PL_SENTRY_DSN__/.test(stubSrc)) {
		throw new Error('J15.0 sentry-stub incomplete');
	}
	const indexHtml = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
	if (!/js\/sentry-stub\.js/.test(indexHtml)) {
		throw new Error('J15.0 index.html must load js/sentry-stub.js');
	}

	const server = await startServer();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage();
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	const base = `http://127.0.0.1:${PORT}`;

	await page.goto(`${base}/index.html`, { waitUntil: 'domcontentloaded' });
	const loaded = await page.evaluate(() => typeof window.PulsoSentry === 'object');
	if (!loaded) throw new Error('J15.1 PulsoSentry not defined');
	results.push({ id: 'J15.1', ok: true, note: 'stub loads with index' });

	const noDsn = await page.evaluate(() => {
		delete window.__PL_SENTRY_DSN__;
		try {
			PulsoSentry.captureMessage('wave15-no-dsn');
			PulsoSentry.captureException(new Error('wave15-no-dsn'));
			return { ok: true };
		} catch (e) {
			return { ok: false, err: String(e) };
		}
	});
	if (!noDsn.ok) throw new Error('J15.2 threw without DSN: ' + noDsn.err);
	results.push({ id: 'J15.2', ok: true, note: 'no DSN → noop, no throw' });

	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));

	await browser.close();
	server.close();
	console.log(JSON.stringify({ wave: 15, port: PORT, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
