/**
 * Wave 4 journeys — plans COP mock, paywall disclaimer, cancel Pro, RG pause.
 * J4.1 buy Pro mock · J4.2 cancel · J4.3 pause blocks gen · J4.4 paywall disclaimer
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const WEB = path.resolve(__dirname, '../../web');
const PORT = 8813;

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

async function passToHome(page) {
	await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'networkidle' });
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
	const server = await startServer();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));

	// J4.1 buy Pro mock
	await passToHome(page);
	await page.click('[data-nav="profile"]');
	await page.waitForSelector('[data-route="profile"].on');
	await page.click('#btn-upgrade-pro');
	await page.waitForSelector('[data-route="paywall"].on');
	const priceLine = await page.locator('#paywall-price-line').innerText();
	if (!/12\.900/.test(priceLine)) throw new Error('J4.1 expected $12.900 price: ' + priceLine);
	await page.click('#btn-paywall-confirm');
	await page.waitForSelector('[data-route="profile"].on');
	const plan1 = await page.evaluate(() => PulsoPlans.get());
	if (plan1.planId !== 'pro' || !plan1.mockTxnId) {
		throw new Error('J4.1 Pro not activated: ' + JSON.stringify(plan1));
	}
	results.push({ id: 'J4.1', ok: true, note: 'paywall confirm→Pro mock' });

	// J4.2 cancel Pro
	await page.click('#btn-cancel-pro');
	await page.waitForTimeout(200);
	const plan2 = await page.evaluate(() => PulsoPlans.get());
	if (plan2.planId !== 'gratis') throw new Error('J4.2 still pro: ' + JSON.stringify(plan2));
	results.push({ id: 'J4.2', ok: true, note: 'cancelPro→gratis' });

	// J4.3 pause blocks generate
	await page.evaluate(() => {
		const until = new Date(Date.now() + 60 * 60 * 1000).toISOString();
		PulsoRG.set({ pauseUntil: until });
	});
	await page.click('[data-nav="home"]');
	await page.waitForSelector('[data-route="home"].on');
	await page.click('#btn-gen-cta');
	await page.waitForSelector('[data-route="rg-paused"].on', { timeout: 5000 });
	const stillGen = await page.locator('[data-route="gen"].on').count();
	if (stillGen) throw new Error('J4.3 gen should not show when paused');
	results.push({ id: 'J4.3', ok: true, note: 'pause→rg-paused blocks gen CTA' });

	// J4.4 paywall disclaimer present
	await page.evaluate(() => PulsoRG.clearPause());
	await page.click('#btn-rg-paused-back');
	await page.waitForSelector('[data-route="home"].on');
	await page.click('[data-nav="profile"]');
	await page.click('#btn-upgrade-pro');
	await page.waitForSelector('[data-route="paywall"].on');
	const disclaimer = await page.locator('#paywall-disclaimer').innerText();
	if (!/No constituye apuesta/i.test(disclaimer) || !/venta de chances/i.test(disclaimer)) {
		throw new Error('J4.4 missing no-wager disclaimer: ' + disclaimer.slice(0, 120));
	}
	results.push({ id: 'J4.4', ok: true, note: 'paywall no-wager disclaimer ES' });

	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));

	await browser.close();
	server.close();
	console.log(JSON.stringify({ wave: 4, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
