/**
 * Wave 1 journeys — ritual UX, verify seed, motion-safe paths.
 * J1.1 generate→save→thermal · J1.2 Generar otro hash · J1.3 verify match · J1.4 reduced-motion
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const WEB = path.resolve(__dirname, '../../web');
const PORT = 8811;

function contentType(p) {
	if (p.endsWith('.css')) return 'text/css';
	if (p.endsWith('.js')) return 'application/javascript';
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
			res.writeHead(200, { 'Content-Type': contentType(file) });
			fs.createReadStream(file).pipe(res);
		});
		server.listen(PORT, '127.0.0.1', () => resolve(server));
	});
}

async function passAgeGate(page) {
	await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'networkidle' });
	await page.evaluate(() => localStorage.clear());
	await page.reload({ waitUntil: 'networkidle' });
	await page.click('#btn-enter');
	await page.click('#btn-explain-next');
	await page.fill('#dob-year', '1990');
	await page.check('#consent1581');
	await page.click('#btn-age-yes');
	await page.waitForSelector('[data-route="onboard-auth"].on, [data-route="geo-warn"].on', { timeout: 5000 });
	if (await page.locator('[data-route="geo-warn"].on').count()) {
		await page.click('#btn-geo-confirm');
	}
	await page.waitForSelector('[data-route="onboard-auth"].on');
	await page.click('#btn-guest-continue');
	await page.waitForSelector('[data-route="home"].on');
}

async function goGen(page) {
	await page.click('#btn-gen-cta');
	await page.waitForSelector('[data-route="gen"].on');
	await page.waitForFunction(() => (document.querySelector('#gen-hash') || {}).textContent?.length > 20);
}

async function main() {
	const results = [];
	const server = await startServer();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));

	await passAgeGate(page);
	await goGen(page);

	// J1.1
	await page.click('#btn-save');
	await page.waitForSelector('[data-route="ticket"].on');
	const tk = await page.locator('[data-route="ticket"].on').innerText();
	if (!/PulsoLoto\.com\.co/i.test(tk)) throw new Error('thermal domain missing');
	results.push({ id: 'J1.1', ok: true, note: 'generate→save→thermal domain' });

	// J1.2
	await page.click('#btn-back-ticket');
	await page.waitForSelector('[data-route="gen"].on');
	const hashBefore = await page.locator('#gen-hash').innerText();
	await page.click('#btn-gen-otro');
	await page.waitForFunction((prev) => {
		const h = document.querySelector('#gen-hash')?.textContent || '';
		return h.length > 20 && h !== prev;
	}, hashBefore);
	const hashAfter = await page.locator('#gen-hash').innerText();
	if (hashBefore === hashAfter) throw new Error('hash unchanged after Generar otro');
	results.push({ id: 'J1.2', ok: true, note: 'Generar otro changes hash' });

	// J1.3 verify match
	await page.click('#btn-verify-seed');
	await page.waitForSelector('#gen-verify-result.ok');
	const verifyText = await page.locator('#gen-verify-result').innerText();
	if (!/coincide|verificad/i.test(verifyText)) throw new Error('verify did not report match: ' + verifyText);
	results.push({ id: 'J1.3', ok: true, note: 'verify semilla match true' });

	// J1.4 reduced motion — flow still works
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.click('#btn-gen-otro');
	await page.waitForFunction(() => (document.querySelector('#gen-balls .ball') || {}).textContent?.length >= 1);
	await page.click('#btn-verify-seed');
	await page.waitForSelector('#gen-verify-result.ok');
	const navSvg = await page.locator('.nav button[data-nav="home"] svg').count();
	if (navSvg < 1) throw new Error('nav missing SVG icons');
	results.push({ id: 'J1.4', ok: true, note: 'reduced-motion usable + stroke nav SVG' });

	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));

	await browser.close();
	server.close();
	console.log(JSON.stringify({ wave: 1, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
