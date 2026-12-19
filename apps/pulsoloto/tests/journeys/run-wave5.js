/**
 * Wave 5 journeys — alert center, mute prefs, kill switch, deep links.
 * J5.1 alerts list · J5.2 mute category · J5.3 kill switch blocks gen · J5.4 deep link
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const WEB = path.resolve(__dirname, '../../web');
const PORT = 8815;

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

	// J5.1 alerts list (5 demo)
	await passToHome(page);
	await page.evaluate(() => PulsoAlerts.resetDemo());
	await page.click('#btn-open-alerts');
	await page.waitForSelector('[data-route="alerts"].on');
	const count51 = await page.locator('#alerts-list .alert-row').count();
	if (count51 !== 5) throw new Error(`J5.1 expected 5 alerts, got ${count51}`);
	results.push({ id: 'J5.1', ok: true, note: 'centro alertas — 5 demo' });

	// J5.2 mute marketing → oculta Pro
	await page.click('[data-nav="profile"]');
	await page.waitForSelector('[data-route="profile"].on');
	await page.check('[data-alert-mute="marketing"]');
	await page.click('#btn-profile-open-alerts');
	await page.waitForSelector('[data-route="alerts"].on');
	const visible52 = await page.evaluate(() => PulsoAlerts.listVisible().map((a) => a.id));
	if (visible52.includes('demo-marketing-pro')) {
		throw new Error('J5.2 marketing alert still visible: ' + visible52.join(','));
	}
	if (visible52.length !== 4) throw new Error('J5.2 expected 4 visible, got ' + visible52.length);
	results.push({ id: 'J5.2', ok: true, note: 'mute marketing → 4 visibles' });

	// J5.3 kill switch blocks generate + banner on home
	await page.evaluate(() => {
		PulsoIncidence.set({ on: true, message: 'Kill switch demo W5' });
		PulsoAlerts.setCategoryMuted('marketing', false);
	});
	await page.click('#btn-back-alerts');
	await page.waitForSelector('[data-route="home"].on');
	const bannerVisible = await page.locator('#incidence-banner:not([hidden])').count();
	if (!bannerVisible) throw new Error('J5.3 incidence banner missing on home');
	await page.click('#btn-gen-cta');
	await page.waitForSelector('[data-route="incidence-down"].on', { timeout: 5000 });
	const genOn = await page.locator('[data-route="gen"].on').count();
	if (genOn) throw new Error('J5.3 gen should not show when kill on');
	results.push({ id: 'J5.3', ok: true, note: 'kill switch → banner + incidence-down' });

	// J5.4 deep links hub / ticket / rg
	await page.evaluate(() => {
		PulsoIncidence.set({ on: false });
		PulsoAlerts.resetDemo();
		const tickets = [
			{
				main: [1, 2, 3, 4, 5],
				bonus: 6,
				ppm: 70,
				hash: 'demo-hash-w5',
				at: new Date().toISOString(),
				lotteryId: 'baloto',
				savedAt: new Date().toISOString(),
			},
		];
		localStorage.setItem('pl.tickets.v1', JSON.stringify(tickets));
	});
	await page.reload({ waitUntil: 'networkidle' });
	await page.evaluate(() => {
		window.__PL.state.tickets = JSON.parse(localStorage.getItem('pl.tickets.v1') || '[]');
		PulsoAlerts.resetDemo();
		window.show('alerts');
	});
	await page.waitForSelector('[data-route="alerts"].on');
	await page.click('[data-alert-id="demo-draw-baloto"]');
	await page.waitForSelector('[data-route="hub"].on', { timeout: 5000 });
	const readHub = await page.evaluate(() => PulsoAlerts.get().alerts.find((a) => a.id === 'demo-draw-baloto')?.read);
	if (!readHub) throw new Error('J5.4 hub alert not marked read');

	await page.evaluate(() => window.show('alerts'));
	await page.waitForSelector('[data-route="alerts"].on');
	await page.click('[data-alert-id="demo-ticket-saved"]');
	await page.waitForSelector('[data-route="ticket"].on', { timeout: 5000 });

	await page.evaluate(() => window.show('alerts'));
	await page.waitForSelector('[data-route="alerts"].on');
	await page.click('[data-alert-id="demo-rg-limit"]');
	await page.waitForSelector('[data-route="rg-tips"].on', { timeout: 5000 });
	results.push({ id: 'J5.4', ok: true, note: 'deep link hub→ticket→rg-tips' });

	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));

	await browser.close();
	server.close();
	console.log(JSON.stringify({ wave: 5, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
