/**
 * Wave 3 journeys — lottery hub, tickets filter, OCR Pro gate, mock parse.
 * J3.1 hub panes · J3.2 filter tickets · J3.3 guest OCR gated · J3.4 pro OCR parse
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const WEB = path.resolve(__dirname, '../../web');
const SHARED = path.resolve(__dirname, '../../shared');
const PORT = 8813;

function contentType(p) {
	if (p.endsWith('.css')) return 'text/css';
	if (p.endsWith('.js')) return 'application/javascript';
	if (p.endsWith('.webmanifest')) return 'application/manifest+json';
	if (p.endsWith('.json')) return 'application/json';
	return 'text/html';
}

function startServer() {
	return new Promise((resolve) => {
		const server = http.createServer((req, res) => {
			let url = decodeURIComponent(req.url.split('?')[0]);
			if (url === '/') url = '/index.html';
			let file = path.join(WEB, url.replace(/^\//, ''));
			if (url === '/data/catalog.json') {
				file = path.join(SHARED, 'catalog.json');
			}
			if (!file.startsWith(WEB) && !file.startsWith(SHARED)) {
				res.writeHead(404);
				res.end('no');
				return;
			}
			if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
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

async function passToHome(page) {
	await page.goto(`http://127.0.0.1:${PORT}/index.html#home`, { waitUntil: 'networkidle' });
	await page.evaluate(() => {
		localStorage.clear();
		PulsoAge.accept({ dobYear: 1990 });
		localStorage.setItem('pl.onboard.v1', JSON.stringify({ completed: true, at: new Date().toISOString() }));
		localStorage.setItem('pl.geo.v1', JSON.stringify({ confirmedNonCo: true, at: new Date().toISOString() }));
		location.hash = 'home';
	});
	await page.reload({ waitUntil: 'networkidle' });
	await page.evaluate(() => {
		if (window.__PL?.show) window.__PL.show('home');
	});
	await page.waitForSelector('[data-route="home"].on', { timeout: 15000 });
}

async function main() {
	const results = [];
	const server = await startServer();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));

	await passToHome(page);

	// J3.1 hub panes
	await page.click('[data-nav="hub"]');
	await page.waitForSelector('[data-route="hub"].on');
	await page.waitForSelector('#hub-root .seg');
	const catalogLen = await page.evaluate(async () => {
		const c = await PulsoHub.loadCatalog();
		return c.lotteries.length;
	});
	if (catalogLen !== 4) throw new Error('J3.1 expected 4 lotteries, got ' + catalogLen);

	await page.click('#hub-root [data-pane="pasado"]');
	let body = await page.locator('#hub-pane-body').innerText();
	if (!/ÚLTIMO SORTEO|demo/i.test(body)) throw new Error('J3.1 pasado pane missing mock draw');

	await page.click('#hub-root [data-pane="hoy"]');
	body = await page.locator('#hub-pane-body').innerText();
	if (!/descriptivo, sin predicción/i.test(body)) throw new Error('J3.1 HOY missing disclaimer');

	await page.click('#hub-root [data-pane="futuro"]');
	body = await page.locator('#hub-pane-body').innerText();
	if (!/PRÓXIMO SORTEO/i.test(body)) throw new Error('J3.1 FUTURO missing calendar copy');

	results.push({ id: 'J3.1', ok: true, note: 'hub PASADO|HOY|FUTURO + 4 lotteries' });

	// J3.2 filter tickets — seed two lotteries, filter miloto
	await page.evaluate(() => {
		window.__PL.state.tickets = [
			{ main: [1, 2, 3, 4, 5], bonus: 6, ppm: 70, lotteryId: 'baloto', savedAt: new Date().toISOString() },
			{ main: [10, 11, 12, 13, 14], bonus: 15, ppm: 71, lotteryId: 'miloto', savedAt: new Date().toISOString() },
		];
		localStorage.setItem('pl.tickets.v1', JSON.stringify(window.__PL.state.tickets));
	});
	await page.click('[data-nav="tickets"]');
	await page.waitForSelector('[data-route="tickets"].on');
	await page.waitForSelector('#ticket-lottery-filter');
	await page.evaluate(() => {
		const sel = document.getElementById('ticket-lottery-filter');
		sel.value = 'miloto';
		window.__PL.state.ticketFilterLottery = 'miloto';
		sel.dispatchEvent(new Event('change', { bubbles: true }));
	});
	await page.waitForFunction(() => {
		const t = document.querySelector('#ticket-list')?.innerText || '';
		return t.includes('10') && !t.includes('1 · 2');
	});
	const rowText = await page.locator('#ticket-list').innerText();

	await page.evaluate(() => {
		window.__PL.state.tickets = [];
		localStorage.setItem('pl.tickets.v1', '[]');
		window.__PL.show('tickets');
	});
	await page.waitForSelector('#tickets-empty.on');
	const cta = await page.locator('#btn-tickets-empty-cta').count();
	if (!cta) throw new Error('J3.2 empty CTA missing');
	results.push({ id: 'J3.2', ok: true, note: 'filter by lottery + empty CTA' });

	// J3.3 guest OCR gated
	await passToHome(page);
	await page.click('#btn-open-ocr');
	await page.waitForSelector('[data-route="ocr"].on');
	const gated = await page.locator('#btn-ocr-upgrade').count();
	if (!gated) throw new Error('J3.3 guest should see upgrade CTA');
	if (await page.locator('#btn-ocr-scan').count()) throw new Error('J3.3 guest should not see scan');
	results.push({ id: 'J3.3', ok: true, note: 'guest OCR paywall' });

	// J3.4 pro OCR parse
	await page.evaluate(async () => {
		await PulsoPlans.activatePro();
	});
	await page.reload({ waitUntil: 'networkidle' });
	await page.evaluate(() => {
		localStorage.setItem('pl.onboard.v1', JSON.stringify({ completed: true }));
	});
	await page.goto(`http://127.0.0.1:${PORT}/index.html#ocr`, { waitUntil: 'networkidle' });
	await page.waitForSelector('[data-route="ocr"].on');
	await page.waitForSelector('#btn-ocr-scan');
	await page.click('#btn-ocr-scan');
	const ocrOut = await page.locator('#ocr-result').innerText();
	if (!/05|12|demo/i.test(ocrOut)) throw new Error('J3.4 parse failed: ' + ocrOut);

	const match = await page.evaluate(() => {
		const t = { main: [5, 12, 23, 31, 40], bonus: 8, lotteryId: 'baloto' };
		return PulsoMatch.compareToLastDraw(t, 'baloto');
	});
	if (!match.status || !match.label) throw new Error('J3.4 match stub failed');
	results.push({ id: 'J3.4', ok: true, note: 'pro scan mock + match stub' });

	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));

	await browser.close();
	server.close();
	console.log(JSON.stringify({ wave: 3, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
