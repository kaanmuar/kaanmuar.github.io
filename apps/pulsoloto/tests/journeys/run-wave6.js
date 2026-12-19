/**
 * Wave 6 journeys — admin, legal, marketing.
 * J6.1 non-admin 403 · J6.2 admin kill toggle · J6.3 privacy queue · J6.4 landing +18/no wager
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const WEB = path.join(ROOT, 'web');
const ADMIN = path.join(ROOT, 'admin');
const PORT = 8816;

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
			let file;
			if (url.startsWith('/admin')) {
				let sub = url.slice('/admin'.length) || '/index.html';
				if (sub === '/') sub = '/index.html';
				file = path.join(ADMIN, sub.replace(/^\//, ''));
			} else {
				if (url === '/') url = '/index.html';
				file = path.join(WEB, url.replace(/^\//, ''));
			}
			const roots = url.startsWith('/admin') ? ADMIN : WEB;
			if (!file.startsWith(roots) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
				res.writeHead(404);
				res.end('no');
				return;
			}
			res.writeHead(200, { 'Content-Type': contentType(file) });
			fs.createReadStream(file).pipe(res);
		});
		server.listen(PORT, '127.0.0.1', () => resolve(server));
	});
}

async function main() {
	const results = [];
	const server = await startServer();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	const base = `http://127.0.0.1:${PORT}`;

	// J6.1 non-admin → 403
	await page.goto(`${base}/admin/index.html`, { waitUntil: 'networkidle' });
	await page.waitForURL(/403\.html/);
	const t403 = await page.locator('#admin-403').innerText();
	if (!/403/.test(t403) || !/denegado/i.test(t403)) {
		throw new Error('J6.1 expected 403 copy: ' + t403.slice(0, 80));
	}
	results.push({ id: 'J6.1', ok: true, note: 'non-admin→403.html' });

	// J6.2 admin kill toggle
	await page.goto(`${base}/admin/login.html`, { waitUntil: 'networkidle' });
	await page.click('#btn-admin-login');
	await page.waitForURL(/admin\/index\.html/);
	await page.waitForSelector('#admin-dashboard');
	const before = await page.evaluate(() => {
		const raw = localStorage.getItem('pl.admin.v1');
		return raw ? JSON.parse(raw).killSwitch : null;
	});
	if (before !== false) throw new Error('J6.2 kill default not false: ' + before);
	await page.check('#admin-kill-switch');
	const after = await page.evaluate(() => {
		const raw = localStorage.getItem('pl.admin.v1');
		return raw ? JSON.parse(raw).killSwitch : null;
	});
	if (after !== true) throw new Error('J6.2 kill not on after toggle');
	const auditLen = await page.evaluate(() => {
		const log = JSON.parse(localStorage.getItem('pl.audit.v1') || '[]');
		return log.filter((r) => r.action === 'kill_switch').length;
	});
	if (auditLen < 1) throw new Error('J6.2 missing audit kill_switch entry');
	results.push({ id: 'J6.2', ok: true, note: 'admin login→kill on→pl.audit.v1' });

	// J6.3 privacy queue shows delete request
	await page.evaluate(() => {
		localStorage.setItem(
			'pl.deleteRequest.v1',
			JSON.stringify({
				email: 'usuario@demo.co',
				tier: 'registered',
				at: new Date().toISOString(),
				status: 'pending-stub',
			})
		);
	});
	await page.reload({ waitUntil: 'networkidle' });
	const queueText = await page.locator('#admin-privacy-queue').innerText();
	if (!/usuario@demo\.co/.test(queueText) || !/pending/.test(queueText)) {
		throw new Error('J6.3 queue missing delete request: ' + queueText);
	}
	results.push({ id: 'J6.3', ok: true, note: 'pl.deleteRequest.v1 in admin queue' });

	// J6.4 landing +18 and no wager
	await page.goto(`${base}/marketing/landing.html`, { waitUntil: 'networkidle' });
	const landing = await page.locator('#marketing-landing').innerText();
	if (!/\+18/.test(landing)) throw new Error('J6.4 missing +18');
	if (!/No constituye apuesta/i.test(landing)) throw new Error('J6.4 missing no-wager');
	const cta = await page.getAttribute('#landing-cta-app', 'href');
	if (!cta || !/index\.html/.test(cta)) throw new Error('J6.4 CTA href: ' + cta);
	results.push({ id: 'J6.4', ok: true, note: 'landing +18, no apuesta, CTA app' });

	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));

	await browser.close();
	server.close();
	console.log(JSON.stringify({ wave: 6, port: PORT, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
