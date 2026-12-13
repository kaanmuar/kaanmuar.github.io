/**
 * Wave 2 journeys — mock auth, geo Colombia, onboarding.
 * J2.1 register→session · J2.2 logout→guest · J2.3 under18 register rejected · J2.4 non-CO warn+confirm
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const WEB = path.resolve(__dirname, '../../web');
const PORT = 8812;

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

async function passOnboardingToAuth(page) {
	await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'networkidle' });
	await page.evaluate(() => {
		localStorage.clear();
	});
	await page.reload({ waitUntil: 'networkidle' });
	await page.click('#btn-enter');
	await page.click('#btn-explain-next');
	await page.fill('#dob-year', '1990');
	await page.check('#consent1581');
	await page.click('#btn-age-yes');
	await page.waitForSelector('[data-route="onboard-auth"].on, [data-route="geo-warn"].on');
	if (await page.locator('[data-route="geo-warn"].on').count()) {
		await page.click('#btn-geo-confirm');
		await page.waitForSelector('[data-route="onboard-auth"].on');
	}
}

async function main() {
	const results = [];
	const server = await startServer();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));

	// J2.1 register → session
	await passOnboardingToAuth(page);
	await page.click('#btn-open-register');
	await page.waitForSelector('#modal-register[open]');
	await page.fill('#reg-email', 'carlos@ejemplo.co');
	await page.fill('#reg-dob-year', '1990');
	await page.click('#btn-reg-submit');
	await page.waitForSelector('[data-route="home"].on');
	const session1 = await page.evaluate(() => PulsoAuth.session());
	if (session1.tier !== 'registered' || session1.email !== 'carlos@ejemplo.co') {
		throw new Error('J2.1 session not registered: ' + JSON.stringify(session1));
	}
	results.push({ id: 'J2.1', ok: true, note: 'register→registered session' });

	// J2.2 logout → guest
	await page.click('[data-nav="profile"]');
	await page.waitForSelector('[data-route="profile"].on');
	await page.click('#btn-profile-logout');
	const session2 = await page.evaluate(() => PulsoAuth.session());
	if (session2.tier !== 'guest') throw new Error('J2.2 not guest after logout');
	results.push({ id: 'J2.2', ok: true, note: 'logout→guest tier' });

	// J2.3 under18 register rejected
	await page.evaluate(() => {
		localStorage.removeItem('pl.auth.v1');
		window.__PL.markOnboardingDone();
	});
	await page.evaluate(() => window.__PL.openModal('modal-register'));
	await page.waitForSelector('#modal-register[open]');
	await page.fill('#reg-email', 'menor@ejemplo.co');
	await page.fill('#reg-dob-year', '2015');
	await page.click('#btn-reg-submit');
	const regErr = await page.locator('#reg-err').innerText();
	if (!/18/.test(regErr)) throw new Error('J2.3 expected under18 message: ' + regErr);
	const session3 = await page.evaluate(() => PulsoAuth.session());
	if (session3.tier === 'registered') throw new Error('J2.3 should not register minor');
	results.push({ id: 'J2.3', ok: true, note: 'under18 register rejected' });

	// J2.4 non-CO warn then confirm
	await page.evaluate(() => {
		localStorage.clear();
		PulsoAge.accept({ dobYear: 1990 });
	});
	await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'networkidle' });
	const context = await browser.newContext({
		viewport: { width: 390, height: 844 },
		timezoneId: 'America/New_York',
	});
	const page2 = await context.newPage();
	page2.on('pageerror', (e) => errors.push(String(e)));
	await page2.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'networkidle' });
	await page2.evaluate(() => {
		localStorage.setItem(
			'pl.age.v1',
			JSON.stringify({ over18: true, consent1581: true, dobYear: 1990, at: new Date().toISOString() })
		);
		localStorage.removeItem('pl.geo.v1');
		localStorage.removeItem('pl.onboard.v1');
	});
	await page2.reload({ waitUntil: 'networkidle' });
	await page2.waitForSelector('[data-route="geo-warn"].on', { timeout: 8000 });
	const warnText = await page2.locator('[data-route="geo-warn"].on').innerText();
	if (!/Colombia/i.test(warnText)) throw new Error('J2.4 missing Colombia copy');
	await page2.click('#btn-geo-confirm');
	await page2.waitForSelector('[data-route="onboard-auth"].on');
	const geoStore = await page2.evaluate(() => PulsoGeo.load());
	if (!geoStore?.confirmedNonCo) throw new Error('J2.4 geo confirm not stored');
	results.push({ id: 'J2.4', ok: true, note: 'non-CO warn→confirm→onboard' });

	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));

	await context.close();
	await browser.close();
	server.close();
	console.log(JSON.stringify({ wave: 2, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
