const { test, expect } = require('./net-guard');
const auth = require('../functions/url-review-auth');
const offers = require('../functions/url-review-offers');
const own = require('./unit/fixtures/review-wordpress.json');

const ANA = 'a'.repeat(64);

test('the account page shows a loading indicator while saved reviews load', async ({ page }) => {
	const store = auth.memoryStore();
	const started = await auth.startEmail(store, { email: 'ana@example.com', deviceKey: ANA, ip: '1.1.1.1' });
	const signed = await auth.finishEmail(store, { id: started.id, code: started.code, deviceKey: ANA });
	const records = [
		{
			id: 'ab12',
			email: 'ana@example.com',
			status: 'complete',
			paid: true,
			createdAt: '2026-10-24T10:00:00Z',
			report: Object.assign({}, own, { id: 'ab12' }),
		},
	];
	const at = Date.parse('2026-10-24T12:00:00Z');
	await page.addInitScript(
		({ session }) => {
			localStorage.setItem('qa-review-analytics', 'necessary');
			localStorage.setItem(
				'qa-review-session',
				JSON.stringify({ session, email: 'ana@example.com', provider: 'email' })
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
		if (req.method() === 'OPTIONS')
			return route.fulfill({
				status: 204,
				headers: Object.assign({ 'access-control-allow-methods': 'GET,POST' }, cors),
			});
		const body = req.postData() ? JSON.parse(req.postData()) : {};
		const json = (status, data) =>
			route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
		if (path === '/auth/session') {
			const checked = await auth.checkSession(store, Object.assign({}, body, { deviceKey: ANA }));
			return json(checked.ok ? 200 : checked.status, checked);
		}
		if (path === '/account/runs') {
			await new Promise((resolve) => setTimeout(resolve, 2500));
			const file = offers.accountFile(records, 'ana@example.com', at);
			return json(200, Object.assign({}, file, { comparisons: [], batches: [] }));
		}
		return json(200, path === '/auth/providers' ? { providers: [{ id: 'email' }] } : { items: [] });
	});
	const loading = page.locator('#file-loading');
	const file = page.locator('#file');
	// loadRuns can finish before default goto settles; assert when the runs fetch starts.
	await Promise.all([
		(async () => {
			await page.waitForRequest((req) => req.url().includes('/account/runs'));
			await expect(loading).toBeVisible({ timeout: 10000 });
		})(),
		page.goto('/qa-review-account.html', { waitUntil: 'domcontentloaded' }),
	]);
	await expect(loading).toContainText(/Loading your reviews/i);
	await expect(file).toHaveAttribute('aria-busy', 'true');
	await expect(loading).toBeHidden({ timeout: 20000 });
	await expect(file).not.toHaveAttribute('aria-busy', 'true');
	await expect(page.locator('#list .run')).toHaveCount(1);
});
