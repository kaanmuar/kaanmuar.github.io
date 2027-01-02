/**
 * Wave 10 journeys — FCM-shaped push stub + Capacitor native prep docs.
 * J10.1 enable push + category sync · J10.2 mock push deep links · J10.3 NATIVE-STEPS paths
 * Port: web 8827
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { openFresh, bootstrapToHome } = require('./bootstrap-home');

const ROOT = path.resolve(__dirname, '../..');
const WEB = path.join(ROOT, 'web');
const WEB_PORT = 8827;

function contentType(p) {
	if (p.endsWith('.css')) return 'text/css';
	if (p.endsWith('.js')) return 'application/javascript';
	if (p.endsWith('.json')) return 'application/json';
	if (p.endsWith('.webmanifest')) return 'application/manifest+json';
	return 'text/html';
}

function startWebServer() {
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
		server.listen(WEB_PORT, '127.0.0.1', () => resolve(server));
	});
}

async function passToHome(page, base) {
	await openFresh(page, base);
	await bootstrapToHome(page);
}

async function main() {
	const results = [];

	// J10.3 filesystem — NATIVE-STEPS + capacitor README (no npm install)
	const nativeSteps = path.join(ROOT, 'capacitor', 'NATIVE-STEPS.md');
	if (!fs.existsSync(nativeSteps)) throw new Error('J10.3 missing capacitor/NATIVE-STEPS.md');
	const stepsMd = fs.readFileSync(nativeSteps, 'utf8');
	if (!/npx @capacitor\/cli add ios/.test(stepsMd)) {
		throw new Error('J10.3 NATIVE-STEPS missing add ios command');
	}
	if (!/npx @capacitor\/cli add android/.test(stepsMd)) {
		throw new Error('J10.3 NATIVE-STEPS missing add android command');
	}
	const capReadme = path.join(ROOT, 'capacitor', 'README.md');
	if (!fs.existsSync(capReadme)) throw new Error('J10.3 missing capacitor/README.md');
	const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
	const deps = { ...pkg.dependencies, ...pkg.devDependencies };
	if (deps['@capacitor/core']) {
		throw new Error('J10.3 expected no @capacitor/core in package.json for doc-only wave');
	}
	if (!fs.existsSync(path.join(ROOT, 'capacitor', 'capacitor.config.json'))) {
		throw new Error('J10.3 missing capacitor.config.json');
	}
	results.push({ id: 'J10.3', ok: true, note: 'NATIVE-STEPS + README + config paths' });

	const webServer = await startWebServer();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	const base = `http://127.0.0.1:${WEB_PORT}`;

	// J10.1 push permission + category subscription sync
	await passToHome(page, base);
	await page.click('[data-nav="profile"]');
	await page.waitForSelector('[data-route="profile"].on');
	await page.click('#btn-push-enable');
	await page.waitForFunction(() => PulsoPush.permissionStatus() === 'granted' && !!PulsoPush.get().fcmToken);
	const muteMarketing = page.locator('[data-alert-mute="marketing"]');
	await muteMarketing.check();
	await page.waitForFunction(
		() => PulsoPush.isCategorySubscribed('marketing') === false && PulsoAlerts.isCategoryMuted('marketing') === true
	);
	const subDraw = await page.evaluate(() => PulsoPush.isCategorySubscribed('draw_reminder'));
	if (!subDraw) throw new Error('J10.1 draw_reminder should stay subscribed');
	results.push({ id: 'J10.1', ok: true, note: 'push granted + mute→topic off' });

	// J10.2 mock push queue → alert + deep link hub
	await page.evaluate(() => {
		PulsoAlerts.setCategoryMuted('marketing', false);
		PulsoPush.syncCategoryPrefsFromAlerts();
		PulsoPush.enqueueMock({
			id: 'j10-push-hub',
			category: 'draw_reminder',
			title: 'Push demo Baloto',
			body: 'Deep link desde cola push.',
			deepLink: { route: 'hub', lotteryId: 'baloto' },
		});
	});
	const queued = await page.evaluate(() => PulsoPush.pendingCount());
	if (queued !== 1) throw new Error('J10.2 expected 1 queued push got ' + queued);
	await page.evaluate(() => window.processPushQueue(true));
	await page.waitForSelector('[data-route="hub"].on', { timeout: 5000 });
	const alertRow = await page.evaluate(() => PulsoAlerts.get().alerts.find((a) => a.id === 'j10-push-hub'));
	if (!alertRow || alertRow.source !== 'push') throw new Error('J10.2 alert not ingested from push');
	if (!alertRow.read) throw new Error('J10.2 push deep link should mark read');
	const queueAfter = await page.evaluate(() => PulsoPush.pendingCount());
	if (queueAfter !== 0) throw new Error('J10.2 queue not drained');

	await page.evaluate(() => {
		PulsoPush.enqueueMock({
			id: 'j10-push-ticket',
			category: 'system',
			title: 'Ticket push',
			body: 'Abre ticket 0',
			deepLink: { route: 'ticket', ticketIndex: 0 },
		});
	});
	await page.evaluate(() => {
		const tickets = [
			{
				main: [1, 2, 3, 4, 5],
				bonus: 6,
				ppm: 70,
				hash: 'j10-hash',
				at: new Date().toISOString(),
				lotteryId: 'baloto',
				savedAt: new Date().toISOString(),
			},
		];
		localStorage.setItem('pl.tickets.v1', JSON.stringify(tickets));
		window.__PL.state.tickets = tickets;
		window.processPushQueue(true);
	});
	await page.waitForSelector('[data-route="ticket"].on', { timeout: 5000 });
	results.push({ id: 'J10.2', ok: true, note: 'mock queue→hub + ticket deep links' });

	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));

	await browser.close();
	webServer.close();
	console.log(JSON.stringify({ wave: 10, port: WEB_PORT, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
