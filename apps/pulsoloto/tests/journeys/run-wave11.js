/**
 * Wave 11 journeys — Firebase emulator SDK path + firebase.json wiring.
 * J11.1 emulator provider sync (W8 localStorage mock, no live CLI) · J11.2 firebase.json ports
 * J11.3 firebase-loader.js structure · J11.4 test-emulators.sh documents emulators:exec
 * Port: web 8828
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const WEB = path.join(ROOT, 'web');
const PORT = 8828;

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
			const ct = file.endsWith('.js') ? 'application/javascript' : contentType(file);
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

	// J11.2 firebase.json emulator ports
	const fbJsonPath = path.join(ROOT, 'firebase', 'firebase.json');
	if (!fs.existsSync(fbJsonPath)) throw new Error('J11.2 missing firebase/firebase.json');
	const fbJson = JSON.parse(fs.readFileSync(fbJsonPath, 'utf8'));
	if (fbJson.emulators?.auth?.port !== 9099 || fbJson.emulators?.firestore?.port !== 8080) {
		throw new Error('J11.2 emulator ports must be auth 9099 firestore 8080');
	}
	if (fbJson.hosting?.public !== '../web') {
		throw new Error('J11.2 hosting.public should be ../web');
	}
	results.push({ id: 'J11.2', ok: true, note: 'firebase.json ports 9099/8080' });

	// J11.3 firebase-loader.js parses + SDK hooks
	const loaderPath = path.join(ROOT, 'web', 'js', 'firebase-loader.js');
	const loaderSrc = fs.readFileSync(loaderPath, 'utf8');
	const adapterSrc = fs.readFileSync(path.join(ROOT, 'web', 'js', 'firebase-adapter.js'), 'utf8');
	for (const needle of [
		'connectAuthEmulator',
		'connectFirestoreEmulator',
		'export async function bootstrap',
		'__PL_FIREBASE_CONFIG__',
	]) {
		if (!loaderSrc.includes(needle)) throw new Error('J11.3 loader missing ' + needle);
	}
	if (!adapterSrc.includes('__PL_FIREBASE_EMULATOR__') || !adapterSrc.includes("import('./firebase-loader.js')")) {
		throw new Error('J11.3 adapter must delegate to firebase-loader when flag set');
	}
	const seedPath = path.join(ROOT, 'firebase', 'emulator-seed.js');
	const seedSrc = fs.readFileSync(seedPath, 'utf8');
	if (!/identitytoolkit\.googleapis\.com/.test(seedSrc) || !/w11-seed-ticket/.test(seedSrc)) {
		throw new Error('J11.3 emulator-seed.js incomplete');
	}
	results.push({ id: 'J11.3', ok: true, note: 'loader + adapter + seed structure' });

	// J11.4 scripts/test-emulators.sh
	const emuScript = path.join(ROOT, 'scripts', 'test-emulators.sh');
	if (!fs.existsSync(emuScript)) throw new Error('J11.4 missing scripts/test-emulators.sh');
	const emuSh = fs.readFileSync(emuScript, 'utf8');
	if (!/emulators:exec/.test(emuSh) || !/9099/.test(emuSh)) {
		throw new Error('J11.4 test-emulators.sh must document emulators:exec');
	}
	const out = execSync(`bash "${emuScript}"`, { encoding: 'utf8' });
	if (!/ok/.test(out)) throw new Error('J11.4 test-emulators.sh did not echo ok');
	results.push({ id: 'J11.4', ok: true, note: 'test-emulators.sh ok (CLI optional)' });

	const server = await startServer();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	const base = `http://127.0.0.1:${PORT}`;

	// J11.1 W8 emulator provider sync (no live Firebase)
	await passOnboardingToAuth(page, base);
	await page.click('#btn-open-register');
	await page.waitForSelector('#modal-register[open]');
	await page.fill('#reg-email', 'w11sync@ejemplo.co');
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
		return { uid: s.uid, tier: s.tier, keys, hasHash: !!doc, provider: PulsoFirebase.provider() };
	}, hash1);
	if (emu1.tier !== 'registered' || !emu1.hasHash || emu1.provider !== 'emulator') {
		throw new Error('J11.1 firestore missing ticket: ' + JSON.stringify(emu1));
	}
	const pull1 = await page.evaluate(async () => PulsoSync.pullTickets());
	if (!pull1.ok || !pull1.tickets?.some((t) => t.hash === hash1)) {
		throw new Error('J11.1 pullTickets missing hash: ' + JSON.stringify(pull1));
	}
	results.push({ id: 'J11.1', ok: true, note: 'emulator provider sync (localStorage mock)' });

	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));

	await browser.close();
	server.close();
	console.log(JSON.stringify({ wave: 11, port: PORT, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
