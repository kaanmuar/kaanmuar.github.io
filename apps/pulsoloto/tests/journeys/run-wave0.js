/**
 * Wave 0 journeys — Playwright against local static server.
 * J0.1 minor blocked · J0.2 adult → home · J0.3 deterministic combo · J0.4 no critical console errors
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const WEB = path.resolve(__dirname, '../../web');
const PORT = 8810;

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

async function main() {
	const results = [];
	const server = await startServer();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));

	await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'networkidle' });
	await page.evaluate(() => localStorage.clear());
	await page.reload({ waitUntil: 'networkidle' });

	// J0.1 minor
	await page.click('#btn-enter');
	await page.click('#btn-explain-next');
	await page.fill('#dob-year', '2015');
	await page.check('#consent1581');
	await page.click('#btn-age-yes');
	await page.waitForSelector('[data-route="blocked"].on');
	results.push({ id: 'J0.1', ok: true, note: 'minor blocked' });

	// reset
	await page.evaluate(() => localStorage.clear());
	await page.goto(`http://127.0.0.1:${PORT}/index.html#splash`, { waitUntil: 'networkidle' });
	await page.evaluate(() => window.__PL && window.__PL.show('splash'));

	// J0.2 adult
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
	const homeText = await page.locator('[data-route="home"].on').innerText();
	if (!/Tus pulsos/.test(homeText) || !/\+18/.test(homeText)) throw new Error('home copy missing');
	if (/Coljuegos autorizado|ventaja garantizada|% de acierto/i.test(homeText)) {
		throw new Error('forbidden wagering/edge copy');
	}
	results.push({ id: 'J0.2', ok: true, note: 'adult → home ES +18' });

	// J0.3 deterministic (shared engine)
	const { generateCombo } = require('../../shared/pulse-engine');
	const a = generateCombo({ ppm: 72, at: 'fixed', salt: 'j03' });
	const b = generateCombo({ ppm: 72, at: 'fixed', salt: 'j03' });
	if (a.hash !== b.hash || a.main.join() !== b.main.join()) throw new Error('not deterministic');
	results.push({ id: 'J0.3', ok: true, note: `hash ${a.hash.slice(0, 12)}… balls ${a.main.join('-')}+${a.bonus}` });

	// ritual smoke
	await page.click('#btn-gen-cta');
	await page.waitForSelector('[data-route="gen"].on');
	await page.waitForFunction(() => (document.querySelector('#gen-hash') || {}).textContent?.length > 20);
	await page.click('#btn-save');
	await page.waitForSelector('[data-route="ticket"].on');
	const tk = await page.locator('[data-route="ticket"].on').innerText();
	if (!/PulsoLoto\.com\.co/.test(tk)) throw new Error('ticket domain missing');
	results.push({ id: 'J0.3b', ok: true, note: 'gen→save→thermal' });

	// J0.4 console
	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));
	results.push({ id: 'J0.4', ok: true, note: 'no pageerrors' });

	await browser.close();
	server.close();
	console.log(JSON.stringify({ wave: 0, results }, null, 2));
	const failed = results.filter((r) => !r.ok);
	process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
