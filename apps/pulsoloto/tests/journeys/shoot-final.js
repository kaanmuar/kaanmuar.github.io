'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const WEB = path.resolve(__dirname, '../../web');
const PORT = 8822;
const out = path.resolve(__dirname);

function start() {
	return new Promise((resolve) => {
		const server = http.createServer((req, res) => {
			let url = decodeURIComponent((req.url || '/').split('?')[0]);
			if (url === '/') url = '/index.html';
			const file = path.join(WEB, url.replace(/^\//, ''));
			if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
				res.writeHead(404);
				res.end('no');
				return;
			}
			const ct = file.endsWith('.css') ? 'text/css' : file.endsWith('.js') ? 'application/javascript' : 'text/html';
			res.writeHead(200, { 'Content-Type': ct });
			fs.createReadStream(file).pipe(res);
		});
		server.listen(PORT, '127.0.0.1', () => resolve(server));
	});
}

(async () => {
	const server = await start();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
	await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'domcontentloaded' });
	await page.evaluate(() => {
		localStorage.clear();
		localStorage.setItem(
			'pl.age.v1',
			JSON.stringify({
				over18: true,
				consent1581: true,
				dobYear: 1990,
				at: new Date().toISOString(),
				disclaimer: 'entertainment-no-wager',
			})
		);
		localStorage.setItem('pl.geo.v1', JSON.stringify({ country: 'CO' }));
	});
	await page.reload({ waitUntil: 'domcontentloaded' });
	const clickIf = async (sel) => {
		if (await page.locator(sel).count()) await page.click(sel, { timeout: 4000 }).catch(() => {});
	};
	await clickIf('#btn-guest-continue');
	await clickIf('#btn-guest');
	await page.waitForSelector('[data-route="home"].on', { timeout: 15000 });
	await page.screenshot({ path: path.join(out, 'final-home.png') });
	await page.click('#btn-gen-cta');
	await page.waitForSelector('[data-route="gen"].on');
	await page.waitForTimeout(400);
	await page.screenshot({ path: path.join(out, 'final-gen.png') });
	await page.click('#btn-save');
	await page.waitForSelector('[data-route="ticket"].on');
	await page.screenshot({ path: path.join(out, 'final-ticket.png') });
	console.log('final shots written');
	await browser.close();
	server.close();
})().catch((e) => {
	console.error(e);
	process.exit(1);
});
