/**
 * Wave 8 journeys — Firebase-shaped adapter + ticket sync (offline-first).
 * J8.1 register→save→emulator pull · J8.2 guest local only · J8.3 offline save then login pull
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const WEB = path.join(ROOT, 'web');
const PORT = 8824;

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

async function passOnboardingToAuth(page, base) {
	await page.goto(`${base}/index.html`, { waitUntil: 'networkidle' });
	await page.evaluate(() => {
		localStorage.clear();
		localStorage.setItem('pl.firebase.provider', 'emulator');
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

async function genAndSave(page) {
	await page.click('#btn-gen-cta');
	await page.waitForSelector('[data-route="gen"].on');
	await page.waitForFunction(() => (document.querySelector('#gen-hash') || {}).textContent?.length > 20);
	const hash = await page.locator('#gen-hash').innerText();
	await page.click('#btn-save');
	await page.waitForSelector('[data-route="ticket"].on');
	return hash.trim();
}

async function main() {
	const results = [];

	// Static: config + rules + adapter files
	const cfgPath = path.join(ROOT, 'shared', 'firebase-config.example.json');
	if (!fs.existsSync(cfgPath)) throw new Error('J8.0 missing shared/firebase-config.example.json');
	const rulesPath = path.join(ROOT, 'firebase', 'firestore.rules');
	const rules = fs.readFileSync(rulesPath, 'utf8');
	if (!/users\/\{uid\}\/tickets/.test(rules) || !/request\.auth\.uid == uid/.test(rules)) {
		throw new Error('J8.0 firestore.rules stub incomplete');
	}
	for (const f of ['web/js/firebase-adapter.js', 'web/js/sync.js', 'firebase/README.md']) {
		if (!fs.existsSync(path.join(ROOT, f))) throw new Error('J8.0 missing ' + f);
	}

	const server = await startServer();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	const base = `http://127.0.0.1:${PORT}`;

	// J8.1 register → save → emulator has ticket + pull
	await passOnboardingToAuth(page, base);
	await page.click('#btn-open-register');
	await page.waitForSelector('#modal-register[open]');
	await page.fill('#reg-email', 'sync@ejemplo.co');
	await page.fill('#reg-dob-year', '1990');
	await page.click('#btn-reg-submit');
	await page.waitForSelector('[data-route="home"].on');
	const hash1 = await genAndSave(page);
	const emu1 = await page.evaluate((h) => {
		const s = PulsoAuth.session();
		const store = PulsoFirebase._loadStore();
		const prefix = `users/${s.uid}/tickets/`;
		const keys = Object.keys(store.docs || {}).filter((k) => k.startsWith(prefix));
		const doc = keys.map((k) => store.docs[k]).find((d) => d.hash === h);
		return { uid: s.uid, tier: s.tier, keys, hasHash: !!doc };
	}, hash1);
	if (emu1.tier !== 'registered' || !emu1.hasHash) {
		throw new Error('J8.1 firestore missing ticket: ' + JSON.stringify(emu1));
	}
	const pull1 = await page.evaluate(async () => PulsoSync.pullTickets());
	if (!pull1.ok || !pull1.tickets?.some((t) => t.hash === hash1)) {
		throw new Error('J8.1 pullTickets missing hash: ' + JSON.stringify(pull1));
	}
	results.push({ id: 'J8.1', ok: true, note: 'register→save→emulator pull' });

	// J8.2 guest — local only, no user tickets in firestore
	await page.evaluate(() => {
		localStorage.removeItem('pl.firestore.v1');
		localStorage.removeItem('pl.tickets.v1');
		localStorage.setItem('pl.firebase.provider', 'emulator');
		PulsoAuth.clear();
		window.__PL.markOnboardingDone();
	});
	await page.goto(`${base}/index.html#home`, { waitUntil: 'networkidle' });
	const routeJ82 = await page.evaluate(() => document.querySelector('.screen.on')?.dataset?.route);
	if (routeJ82 !== 'home') {
		await page.evaluate(() => window.show?.('home'));
	}
	await page.waitForSelector('[data-route="home"].on', { timeout: 10000 });
	const hash2 = await genAndSave(page);
	const emu2 = await page.evaluate(() => {
		const store = PulsoFirebase._loadStore();
		const ticketPaths = Object.keys(store.docs || {}).filter((k) => /\/tickets\//.test(k));
		const local = JSON.parse(localStorage.getItem('pl.tickets.v1') || '[]');
		return {
			tier: PulsoAuth.session().tier,
			ticketPaths,
			localLen: local.length,
			localHash: local[0]?.hash,
		};
	});
	if (emu2.tier !== 'guest' || emu2.ticketPaths.length > 0 || emu2.localHash !== hash2) {
		throw new Error('J8.2 guest should stay local only: ' + JSON.stringify(emu2));
	}
	results.push({ id: 'J8.2', ok: true, note: 'guest local only' });

	// J8.3 offline save as guest, login, pull keeps ticket
	await page.evaluate(() => {
		localStorage.removeItem('pl.firestore.v1');
		localStorage.removeItem('pl.auth.v1');
		localStorage.removeItem('pl.tickets.v1');
		localStorage.setItem('pl.firebase.provider', 'emulator');
		window.__PL.markOnboardingDone();
	});
	await page.goto(`${base}/index.html#home`, { waitUntil: 'networkidle' });
	await page.waitForSelector('[data-route="home"].on');
	const hash3 = await genAndSave(page);
	await page.evaluate(() => {
		const store = {
			accounts: {
				'offline@ejemplo.co': {
					email: 'offline@ejemplo.co',
					dobYear: 1990,
					uid: 'pl_offline_test_uid',
					createdAt: new Date().toISOString(),
				},
			},
			session: { tier: 'guest', email: null, uid: null, at: new Date().toISOString() },
		};
		localStorage.setItem('pl.auth.v1', JSON.stringify(store));
	});
	await page.evaluate(() => window.__PL.openModal('modal-login'));
	await page.waitForSelector('#modal-login[open]');
	await page.fill('#login-email', 'offline@ejemplo.co');
	await page.click('#btn-login-submit');
	await page.waitForSelector('[data-route="home"].on');
	const after3 = await page.evaluate(async (h) => {
		const pull = await PulsoSync.pullTickets();
		return {
			tier: PulsoAuth.session().tier,
			tickets: pull.tickets?.map((t) => t.hash),
			has: pull.tickets?.some((t) => t.hash === h),
		};
	}, hash3);
	if (after3.tier !== 'registered' || !after3.has) {
		throw new Error('J8.3 offline ticket lost after login: ' + JSON.stringify(after3));
	}
	results.push({ id: 'J8.3', ok: true, note: 'guest save→login pull keeps ticket' });

	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));

	await browser.close();
	server.close();
	console.log(JSON.stringify({ wave: 8, port: PORT, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
