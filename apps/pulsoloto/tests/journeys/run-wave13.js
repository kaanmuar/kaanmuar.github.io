/**
 * Wave 13 — Cloud Functions-shaped Wompi webhook + client instruct hook.
 * J13.1 stub webhook → fetch instruct → Pro · J13.2 DECLINED
 * Ports: stub 8825 · web 8829
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { startWompiStub, resetWompiStubTxns, DEFAULT_PORT } = require('../../cloud/wompi-stub-server');
const { openFresh, bootstrapToHome } = require('./bootstrap-home');

const ROOT = path.resolve(__dirname, '../..');
const WEB = path.join(ROOT, 'web');
const WEB_PORT = 8829;
const TEST_UID = 'pl_w13_webhook_uid';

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

async function main() {
	const results = [];
	resetWompiStubTxns();
	const wompi = await startWompiStub({ port: DEFAULT_PORT });
	const webServer = await startWebServer();
	const browser = await chromium.launch({ headless: true, channel: 'chrome' });
	const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	const base = `http://127.0.0.1:${WEB_PORT}`;

	await page.addInitScript(
		({ stubUrl, uid }) => {
			window.__PL_WOMPI_STUB__ = 1;
			window.__PL_WOMPI_STUB_URL__ = stubUrl;
			const raw = localStorage.getItem('pl.auth.v1');
			if (raw) {
				try {
					const store = JSON.parse(raw);
					store.session = {
						...(store.session || {}),
						tier: 'registered',
						uid,
						email: 'w13@pulsoloto.test',
					};
					localStorage.setItem('pl.auth.v1', JSON.stringify(store));
				} catch (_) {
					/* bootstrap sets auth */
				}
			}
		},
		{ stubUrl: wompi.baseUrl, uid: TEST_UID }
	);

	await openFresh(page, base);
	await bootstrapToHome(page);

	// J13.1 — create txn + webhook instruct → applyInstruct → Pro
	const j131 = await page.evaluate(
		async ({ stubUrl, uid }) => {
			const ref = PulsoPay.proReferenceForUid(uid);
			const create = await fetch(`${stubUrl}/transactions`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					reference: ref,
					customer_email: 'w13@pulsoloto.test',
					simulate_status: 'APPROVED',
				}),
			});
			const created = await create.json();
			const txnId = created?.data?.id;
			const hook = await fetch(`${stubUrl}/webhook/pulsoloto`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ transaction_id: txnId, event: 'transaction.updated' }),
			});
			const payload = await hook.json();
			if (!payload.ok || !payload.instruct?.activatePro) {
				return { ok: false, step: 'webhook', payload };
			}
			if (payload.instruct.uid !== uid) {
				return { ok: false, step: 'uid', got: payload.instruct.uid };
			}
			const applied = PulsoPay.applyInstruct(payload.instruct);
			const plan = PulsoPlans.get();
			const sess = PulsoAuth.session();
			return {
				ok: applied.ok && plan.planId === 'pro' && sess.tier === 'pro',
				txnId,
				plan,
				sess,
			};
		},
		{ stubUrl: wompi.baseUrl, uid: TEST_UID }
	);
	if (!j131.ok) throw new Error('J13.1 failed: ' + JSON.stringify(j131));
	if (!/^wompi-stub-/.test(j131.txnId)) throw new Error('J13.1 expected stub txn id');
	results.push({ id: 'J13.1', ok: true, note: 'webhook instruct→applyInstruct Pro' });

	// J13.2 — DECLINED webhook instruct does not activate Pro
	await page.evaluate(() => PulsoPlans.cancelPro());
	const j132 = await page.evaluate(
		async ({ stubUrl, uid }) => {
			const ref = PulsoPay.proReferenceForUid(uid);
			const create = await fetch(`${stubUrl}/transactions`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ reference: ref, simulate_status: 'DECLINED' }),
			});
			const created = await create.json();
			const txnId = created?.data?.id;
			const hook = await fetch(`${stubUrl}/webhook/pulsoloto`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ transaction_id: txnId }),
			});
			const payload = await hook.json();
			const applied = PulsoPay.applyInstruct(payload.instruct);
			const plan = PulsoPlans.get();
			return {
				ok:
					payload.ok === false &&
					payload.instruct?.activatePro === false &&
					applied.ok === false &&
					plan.planId === 'gratis',
			};
		},
		{ stubUrl: wompi.baseUrl, uid: TEST_UID }
	);
	if (!j132.ok) throw new Error('J13.2 declined path failed');
	results.push({ id: 'J13.2', ok: true, note: 'DECLINED instruct stays Gratis' });

	if (errors.length) throw new Error('pageerrors: ' + errors.join('; '));

	await browser.close();
	webServer.close();
	wompi.server.close();
	console.log(JSON.stringify({ wave: 13, results }, null, 2));
	process.exit(0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
