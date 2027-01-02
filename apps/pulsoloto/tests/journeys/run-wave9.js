/**
 * Wave 9 journeys — Wompi-shaped stub checkout.
 * J9.1 stub checkout activates Pro · J9.2 declined payment
 * Ports: stub 8825 · web 8826
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { startWompiStub, resetWompiStubTxns, PRO_AMOUNT_CENTS, DEFAULT_PORT } = require('../../cloud/wompi-stub-server');
const { openFresh, bootstrapToHome } = require('./bootstrap-home');

const ROOT = path.resolve(__dirname, '../..');
const WEB = path.join(ROOT, 'web');
const WEB_PORT = 8826;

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
	resetWompiStubTxns();
	const wompi = await startWompiStub({ port: DEFAULT_PORT });
	if (wompi.port !== 8825) throw new Error('J9 expected stub port 8825');

	const webServer = await startWebServer();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	const base = `http://127.0.0.1:${WEB_PORT}`;

	await page.addInitScript((stubUrl) => {
		window.__PL_WOMPI_STUB__ = 1;
		window.__PL_WOMPI_STUB_URL__ = stubUrl;
	}, wompi.baseUrl);

	// J9.1 checkout stub → Pro
	await passToHome(page, base);
	await page.click('[data-nav="profile"]');
	await page.waitForSelector('[data-route="profile"].on');
	await page.click('#btn-upgrade-pro');
	await page.waitForSelector('[data-route="paywall"].on');
	const cents = await page.evaluate(async (stubUrl) => {
		const r = await fetch(stubUrl + '/health');
		return r.ok;
	}, wompi.baseUrl);
	if (!cents) throw new Error('J9.1 stub health failed');
	await page.click('#btn-paywall-confirm');
	await page.waitForSelector('[data-route="profile"].on', { timeout: 15000 });
	const plan1 = await page.evaluate(() => PulsoPlans.get());
	if (plan1.planId !== 'pro' || !plan1.mockTxnId || !/^wompi-stub-/.test(plan1.mockTxnId)) {
		throw new Error('J9.1 Pro not activated via stub: ' + JSON.stringify(plan1));
	}
	if (plan1.catalog.priceCop !== 12900) {
		throw new Error('J9.1 expected COP 12900 catalog price');
	}
	const auth1 = await page.evaluate(() => PulsoAuth.session());
	if (auth1.tier !== 'pro') throw new Error('J9.1 auth tier not pro: ' + JSON.stringify(auth1));
	const txnCheck = await page.evaluate(
		async ({ stubUrl, txnId }) => {
			const r = await fetch(`${stubUrl}/transactions/${encodeURIComponent(txnId)}`);
			const j = await r.json();
			return j?.data?.amount_in_cents;
		},
		{ stubUrl: wompi.baseUrl, txnId: plan1.mockTxnId }
	);
	if (txnCheck !== PRO_AMOUNT_CENTS) {
		throw new Error('J9.1 amount_in_cents expected ' + PRO_AMOUNT_CENTS + ' got ' + txnCheck);
	}
	results.push({ id: 'J9.1', ok: true, note: 'Wompi stub checkout→Pro + auth' });

	// J9.2 rejected payment
	await page.evaluate(() => {
		PulsoPlans.cancelPro();
		PulsoAuth.logout();
		window.__PL_WOMPI_STUB_REJECT__ = 1;
	});
	await page.click('[data-nav="home"]');
	await page.waitForSelector('[data-route="home"].on');
	await page.click('[data-nav="profile"]');
	await page.waitForSelector('[data-route="profile"].on');
	await page.click('#btn-upgrade-pro');
	await page.waitForSelector('[data-route="paywall"].on');
	await page.click('#btn-paywall-confirm');
	await page.waitForSelector('[data-route="paywall"].on');
	await page.waitForFunction(
		() => /rechazado|activar el pago/i.test(document.getElementById('paywall-err')?.textContent || ''),
		{ timeout: 10000 }
	);
	const errText = await page.evaluate(() => document.getElementById('paywall-err')?.textContent || '');
	if (!/rechazado/i.test(errText)) throw new Error('J9.2 expected rejection message: ' + errText);
	const plan2 = await page.evaluate(() => PulsoPlans.get());
	if (plan2.planId !== 'gratis') throw new Error('J9.2 should stay gratis: ' + JSON.stringify(plan2));
	results.push({ id: 'J9.2', ok: true, note: 'declined payment stays Gratis' });

	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));

	await browser.close();
	webServer.close();
	wompi.server.close();
	console.log(JSON.stringify({ wave: 9, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
