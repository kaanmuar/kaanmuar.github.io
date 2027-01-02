/**
 * Wave 7 journeys — Capacitor stubs, launch docs, SW, critical path.
 * J7.1 capacitor.config webDir · J7.2 launch checklist files · J7.3 sw registers · J7.4 age→home→gen→ticket
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const WEB = path.join(ROOT, 'web');
const PORT = 8817;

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

async function adultToHome(page, base) {
	await page.goto(`${base}/index.html`, { waitUntil: 'networkidle' });
	await page.evaluate(() => localStorage.clear());
	await page.reload({ waitUntil: 'networkidle' });
	await page.click('#btn-enter');
	await page.click('#btn-explain-next');
	await page.fill('#dob-year', '1990');
	await page.check('#consent1581');
	await page.click('#btn-age-yes');
	await page.waitForSelector('[data-route="onboard-auth"].on, [data-route="geo-warn"].on');
	if (await page.locator('[data-route="geo-warn"].on').count()) {
		await page.click('#btn-geo-confirm');
	}
	await page.waitForSelector('[data-route="onboard-auth"].on');
	await page.click('#btn-guest-continue');
	await page.waitForSelector('[data-route="home"].on');
}

async function main() {
	const results = [];

	// J7.1 capacitor.config webDir
	const capConfigPath = path.join(ROOT, 'capacitor', 'capacitor.config.json');
	if (!fs.existsSync(capConfigPath)) throw new Error('J7.1 missing capacitor/capacitor.config.json');
	const capConfig = JSON.parse(fs.readFileSync(capConfigPath, 'utf8'));
	if (capConfig.webDir !== '../web') throw new Error('J7.1 webDir expected ../web got ' + capConfig.webDir);
	results.push({ id: 'J7.1', ok: true, note: 'capacitor.config webDir ../web' });

	// J7.2 launch checklist files exist
	const requiredDocs = [
		['capacitor/README.md', path.join(ROOT, 'capacitor', 'README.md')],
		['shared/security-headers.md', path.join(ROOT, 'shared', 'security-headers.md')],
		['shared/observability.md', path.join(ROOT, 'shared', 'observability.md')],
		['shared/launch-checklist.md', path.join(ROOT, 'shared', 'launch-checklist.md')],
		['web/sw.js', path.join(WEB, 'sw.js')],
	];
	for (const [label, filePath] of requiredDocs) {
		if (!fs.existsSync(filePath)) throw new Error(`J7.2 missing ${label}`);
	}
	const checklist = fs.readFileSync(path.join(ROOT, 'shared', 'launch-checklist.md'), 'utf8');
	if (!/\+18/.test(checklist)) throw new Error('J7.2 launch checklist missing +18');
	if (!/no-wager|No-wager|no venta de chances/i.test(checklist)) {
		throw new Error('J7.2 launch checklist missing no-wager');
	}
	if (!/Ley 1581/.test(checklist)) throw new Error('J7.2 launch checklist missing Ley 1581');
	if (!/rollback drill/i.test(checklist)) throw new Error('J7.2 launch checklist missing rollback drill');
	results.push({ id: 'J7.2', ok: true, note: 'capacitor + shared launch docs + sw.js' });

	const server = await startServer();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	const base = `http://127.0.0.1:${PORT}`;

	// J7.3 service worker registers
	await page.goto(`${base}/index.html`, { waitUntil: 'networkidle' });
	await page.waitForFunction(
		async () => {
			if (!('serviceWorker' in navigator)) return false;
			const reg = await navigator.serviceWorker.getRegistration();
			return !!(reg && reg.installing) || !!(reg && reg.waiting) || !!(reg && reg.active);
		},
		{ timeout: 15000 }
	);
	const swMeta = await page.evaluate(async () => {
		const reg = await navigator.serviceWorker.getRegistration();
		const scriptURL = reg?.active?.scriptURL || reg?.installing?.scriptURL || reg?.waiting?.scriptURL || '';
		return { hasReg: !!reg, scriptURL };
	});
	if (!swMeta.hasReg || !/sw\.js/.test(swMeta.scriptURL)) {
		throw new Error('J7.3 SW not registered: ' + JSON.stringify(swMeta));
	}
	results.push({ id: 'J7.3', ok: true, note: 'serviceWorker.register(sw.js)' });

	// J7.4 critical path E2E
	await adultToHome(page, base);
	const homeText = await page.locator('[data-route="home"].on').innerText();
	if (!/Tus pulsos/.test(homeText) || !/\+18/.test(homeText)) throw new Error('J7.4 home copy missing');
	await page.click('#btn-gen-cta');
	await page.waitForSelector('[data-route="gen"].on');
	await page.waitForFunction(() => (document.querySelector('#gen-hash') || {}).textContent?.length > 20);
	await page.click('#btn-save');
	await page.waitForSelector('[data-route="ticket"].on');
	const tk = await page.locator('[data-route="ticket"].on').innerText();
	if (!/PulsoLoto\.com\.co/.test(tk)) throw new Error('J7.4 ticket domain missing');
	results.push({ id: 'J7.4', ok: true, note: 'age→home→gen→ticket' });

	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));

	await browser.close();
	server.close();
	console.log(JSON.stringify({ wave: 7, port: PORT, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
