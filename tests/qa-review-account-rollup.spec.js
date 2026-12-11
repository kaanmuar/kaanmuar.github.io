const { test, expect } = require('./net-guard');
const auth = require('../functions/url-review-auth');
const offers = require('../functions/url-review-offers');
const rollup = require('../functions/url-review-agency-rollup');
const own = require('./unit/fixtures/review-wordpress.json');

const ANA = 'a'.repeat(64);

test('starter accounts do not see portfolio rollup on the account page', async ({ page }) => {
	const store = auth.memoryStore();
	const started = await auth.startEmail(store, { email: 'solo@example.com', deviceKey: ANA, ip: '1.1.1.1' });
	const signed = await auth.finishEmail(store, { id: started.id, code: started.code, deviceKey: ANA });
	await page.addInitScript(
		({ session }) => {
			localStorage.setItem('qa-review-analytics', 'necessary');
			localStorage.setItem(
				'qa-review-session',
				JSON.stringify({ session: session, email: 'solo@example.com', provider: 'email' })
			);
			localStorage.setItem('qa-review-device-key', JSON.stringify('a'.repeat(64)));
		},
		{ session: signed.session }
	);
	await page.route('http://127.0.0.1:8768/**', async (route) => {
		const req = route.request();
		const path = new URL(req.url()).pathname;
		const cors = {
			'access-control-allow-origin': req.headers().origin || '*',
			'access-control-allow-credentials': 'true',
			'access-control-allow-headers': 'content-type',
		};
		if (req.method() === 'OPTIONS') {
			return route.fulfill({
				status: 204,
				headers: Object.assign({ 'access-control-allow-methods': 'GET,POST' }, cors),
			});
		}
		const body = req.postData() ? JSON.parse(req.postData()) : {};
		const json = (status, data) =>
			route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
		if (path === '/auth/session') {
			const checked = await auth.checkSession(store, Object.assign({}, body, { deviceKey: ANA }));
			return json(checked.ok ? 200 : checked.status, checked);
		}
		if (path === '/account/runs') {
			return json(
				200,
				Object.assign({}, offers.accountFile([], 'solo@example.com', Date.now()), {
					comparisons: [],
					batches: [],
					agency: false,
				})
			);
		}
		return json(200, path === '/auth/providers' ? { providers: [{ id: 'email' }] } : { items: [] });
	});
	await page.goto('/qa-review-account.html');
	await expect(page.locator('#agency-card')).toBeHidden({ timeout: 20000 });
	await expect(page.locator('#agency-rollup-csv')).toBeHidden();
});

test('Team accounts download portfolio CSV from the account page', async ({ page }) => {
	const store = auth.memoryStore();
	const started = await auth.startEmail(store, { email: 'team@agency.io', deviceKey: ANA, ip: '1.1.1.1' });
	const signed = await auth.finishEmail(store, { id: started.id, code: started.code, deviceKey: ANA });
	const records = [
		{
			id: 'rp01',
			email: 'team@agency.io',
			status: 'complete',
			paid: true,
			createdAt: '2026-10-24T10:00:00Z',
			report: Object.assign({}, own, { id: 'rp01', host: 'client.example' }),
		},
	];
	const at = Date.parse('2026-10-24T12:00:00Z');
	const file = offers.accountFile(records, 'team@agency.io', at);
	const rollupCalls = [];
	await page.addInitScript(
		({ session }) => {
			localStorage.setItem('qa-review-analytics', 'necessary');
			localStorage.setItem(
				'qa-review-session',
				JSON.stringify({ session, email: 'team@agency.io', provider: 'email' })
			);
			localStorage.setItem('qa-review-device-key', JSON.stringify('a'.repeat(64)));
		},
		{ session: signed.session }
	);
	await page.route('http://127.0.0.1:8768/**', async (route) => {
		const req = route.request();
		const path = new URL(req.url()).pathname;
		const cors = {
			'access-control-allow-origin': req.headers().origin || '*',
			'access-control-allow-credentials': 'true',
			'access-control-allow-headers': 'content-type',
		};
		if (req.method() === 'OPTIONS') {
			return route.fulfill({
				status: 204,
				headers: Object.assign({ 'access-control-allow-methods': 'GET,POST' }, cors),
			});
		}
		const body = req.postData() ? JSON.parse(req.postData()) : {};
		const json = (status, data) =>
			route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
		if (path === '/auth/session') {
			const checked = await auth.checkSession(store, Object.assign({}, body, { deviceKey: ANA }));
			return json(checked.ok ? 200 : checked.status, checked);
		}
		if (path === '/account/runs') {
			return json(
				200,
				Object.assign({}, file, {
					comparisons: [],
					batches: [],
					agency: true,
					branding: { companyName: 'North Agency' },
				})
			);
		}
		if (path === '/account/watch') {
			return json(200, {
				watches: [],
				plan: { ok: true, cap: 3, cadence: 'weekly' },
				cadences: ['weekly', 'daily'],
			});
		}
		if (path === '/account/agency/rollup') {
			rollupCalls.push(body);
			const rows = rollup.pick(records, [], {});
			return json(200, {
				ok: true,
				sites: rows.length,
				csv: rollup.csv(rows),
				csvFilename: rollup.filename({ companyName: 'North Agency' }, 'csv', at),
			});
		}
		return json(200, path === '/auth/providers' ? { providers: [{ id: 'email' }] } : { items: [] });
	});
	const runsReady = page.waitForResponse(
		(res) => res.url().includes('/account/runs') && res.status() === 200
	);
	await page.goto('/qa-review-account.html');
	await runsReady;
	const card = page.locator('#agency-card');
	await expect(card).toBeVisible({ timeout: 20000 });
	await expect(card.getByRole('button', { name: 'Download CSV' })).toBeVisible();
	await card.getByRole('button', { name: 'Download CSV' }).click();
	await expect(page.locator('#agency-rollup-msg')).toContainText('Downloaded', { timeout: 10000 });
	expect(rollupCalls.length).toBe(1);
	expect(rollupCalls[0].format).toBe('csv');
	expect(rollupCalls[0].scope).toBeUndefined();
});