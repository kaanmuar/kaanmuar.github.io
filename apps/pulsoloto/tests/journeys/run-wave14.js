/**
 * Wave 14 — Maestro ritual flow + Capacitor scaffold (structural; no Maestro CLI in CI).
 * J14.1 pulsoloto-ritual.yaml exists + appId · J14.2 capacitor-scaffold.sh exit 0
 * J14.3 NATIVE-STEPS · J14.4 home ritual copy on web (port 8830)
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { chromium } = require('playwright');
const { openFresh, bootstrapToHome } = require('./bootstrap-home');

const ROOT = path.resolve(__dirname, '../..');
const WEB = path.join(ROOT, 'web');
const PORT = 8830;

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

async function main() {
	const results = [];

	// J14.1 Maestro flow yaml
	const flowPath = path.join(ROOT, 'maestro', 'flows', 'pulsoloto-ritual.yaml');
	if (!fs.existsSync(flowPath)) throw new Error('J14.1 missing maestro/flows/pulsoloto-ritual.yaml');
	const flowYaml = fs.readFileSync(flowPath, 'utf8');
	if (!/^appId:\s*co\.pulsoloto\.app/m.test(flowYaml)) {
		throw new Error('J14.1 flow missing appId: co.pulsoloto.app');
	}
	if (!/127\.0\.0\.1:8810/.test(flowYaml)) {
		throw new Error('J14.1 flow must reference dev server 8810');
	}
	if (!/Tus pulsos/.test(flowYaml) || !/Generar mi semilla/.test(flowYaml)) {
		throw new Error('J14.1 flow missing home ritual assertions');
	}
	const maestroReadme = path.join(ROOT, 'maestro', 'README.md');
	if (!fs.existsSync(maestroReadme)) throw new Error('J14.1 missing maestro/README.md');
	results.push({ id: 'J14.1', ok: true, note: 'ritual yaml + appId + maestro README' });

	// J14.2 capacitor-scaffold.sh
	const scaffold = path.join(ROOT, 'scripts', 'capacitor-scaffold.sh');
	if (!fs.existsSync(scaffold)) throw new Error('J14.2 missing scripts/capacitor-scaffold.sh');
	const scaffoldRun = spawnSync('bash', [scaffold], { cwd: ROOT, encoding: 'utf8' });
	if (scaffoldRun.status !== 0) {
		throw new Error(`J14.2 scaffold exit ${scaffoldRun.status}\n${scaffoldRun.stdout}\n${scaffoldRun.stderr}`);
	}
	if (!/npx @capacitor\/cli add ios/.test(scaffoldRun.stdout)) {
		throw new Error('J14.2 scaffold must echo npx @capacitor/cli add ios');
	}
	results.push({ id: 'J14.2', ok: true, note: 'capacitor-scaffold.sh exit 0' });

	// J14.3 NATIVE-STEPS
	const nativeSteps = path.join(ROOT, 'capacitor', 'NATIVE-STEPS.md');
	if (!fs.existsSync(nativeSteps)) throw new Error('J14.3 missing capacitor/NATIVE-STEPS.md');
	const stepsMd = fs.readFileSync(nativeSteps, 'utf8');
	if (!/npx @capacitor\/cli/.test(stepsMd)) {
		throw new Error('J14.3 NATIVE-STEPS missing Capacitor CLI commands');
	}
	results.push({ id: 'J14.3', ok: true, note: 'NATIVE-STEPS.md present' });

	const server = await startServer();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	const base = `http://127.0.0.1:${PORT}`;

	await openFresh(page, base);
	await bootstrapToHome(page);
	const homeText = await page.locator('[data-route="home"].on').innerText();
	if (!/Tus pulsos/i.test(homeText)) throw new Error('J14.4 missing Tus pulsos on home');
	if (!(await page.locator('#btn-gen-cta').filter({ hasText: 'Generar mi semilla' }).count())) {
		throw new Error('J14.4 missing Generar mi semilla CTA');
	}
	results.push({ id: 'J14.4', ok: true, note: 'bootstrap home ritual copy' });

	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));

	await browser.close();
	server.close();
	console.log(JSON.stringify({ wave: 14, port: PORT, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
