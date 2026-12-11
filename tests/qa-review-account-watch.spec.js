const { test, expect } = require('./net-guard');
const auth = require('../functions/url-review-auth');

const ANA = 'a'.repeat(64);

test('account page lists watches and can add or turn one off (#1135)', async ({ page }) => {
	const store = auth.memoryStore();
	const started = await auth.startEmail(store, { email: 'ana@example.com', deviceKey: ANA, ip: '1.1.1.1' });
	const signed = await auth.finishEmail(store, { id: started.id, code: started.code, deviceKey: ANA });
	const watches = [];
	const interest = [];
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
		if (path === '/account/runs') return json(200, { items: [], comparisons: [], batches: [] });
		if (path === '/account/verify' || path === '/account/verify-check') {
			return json(200, { available: true, proofs: [] });
		}
		if (path === '/account/dmarc-consent') {
			return json(200, { ok: true, notice: null, mailbox: '', host: '', proofKind: '', consent: null, on: false });
		}
		if (path.startsWith('/account/gsc')) {
			return json(200, { available: false, closed: true });
		}
		if (path === '/account/watch') {
			return json(200, {
				watches: watches.slice(),
				plan: { ok: true, plan: 'mvp-free', cap: 3, priceTbd: true },
				cadences: ['daily', 'weekly'],
			});
		}
		if (path === '/account/watch/set') {
			const host = String(body.host || '')
				.trim()
				.toLowerCase()
				.replace(/^https?:\/\//, '')
				.replace(/^www\./, '')
				.split(/[/?#]/)[0];
			if (!host.includes('.')) return json(400, { error: 'Give the site as a public host name, like example.com.' });
			const enabled = body.enabled !== false && body.enabled !== 'false';
			const cadence = body.cadence === 'daily' ? 'daily' : 'weekly';
			const idx = watches.findIndex((row) => row.host === host);
			if (!enabled) {
				if (idx < 0) return json(404, { error: 'No watch for that site.' });
				watches[idx] = Object.assign({}, watches[idx], { enabled: false, cadence });
				return json(200, { ok: true, watch: watches[idx] });
			}
			const active = watches.filter((row) => row.enabled && row.host !== host).length;
			if (active >= 3) return json(402, { error: 'You can watch up to 3 sites for now.', plan: { ok: false, cap: 3 } });
			const row = {
				id: 'w-' + host,
				host,
				cadence,
				enabled: true,
				alertEmail: 'ana@example.com',
				lastRunAt: '',
				lastReportId: '',
				nextRunAt: new Date().toISOString(),
				lastAlertAt: '',
				disabledReason: '',
			};
			if (idx < 0) watches.push(row);
			else watches[idx] = Object.assign({}, watches[idx], row);
			return json(200, { ok: true, watch: watches[idx < 0 ? watches.length - 1 : idx] });
		}
		if (path === '/account/watch/interest') {
			interest.push(body);
			return json(200, { ok: true, requestedTier: body.requestedTier });
		}
		return json(200, path === '/auth/providers' ? { providers: [{ id: 'email' }] } : { items: [] });
	});

	await page.goto('/qa-review-account.html#watch');
	const section = page.locator('#watch');
	await expect(section).toBeVisible({ timeout: 20000 });
	await expect(section.locator('h2')).toHaveText(/Watch a site/i);

	// Ensure the account API is reachable the same way the panel will call it.
	const probe = await page.evaluate(async () => {
		const response = await window.account('/account/watch', {});
		const data = await response.json().catch(() => ({}));
		return { status: response.status, plan: data.plan, watches: (data.watches || []).length };
	});
	expect(probe.status).toBe(200);
	expect(probe.plan.cap).toBe(3);

	await page.locator('#watch-host').fill('shop.example.com');
	await page.selectOption('#watch-cadence', 'daily');
	await page.locator('#watch-add').click();
	await expect(page.locator('#watch-list li')).toHaveCount(1, { timeout: 20000 });
	await expect(page.locator('#watch-list strong')).toHaveText('shop.example.com');
	await expect(page.locator('#watch-list .watch-badge')).toHaveText(/On/i);
	await expect(page.locator('#watch-status')).toHaveClass(/ok/);

	await page.locator('#watch-list button').click();
	await expect(page.locator('#watch-list .watch-badge')).toHaveText(/Off/i);

	// The free cap (#4795): a fourth site opens the waitlist modal, which stores interest only.
	for (const host of ['b.example.com', 'c.example.com', 'd.example.com', 'e.example.com']) {
		await page.locator('#watch-host').fill(host);
		await page.locator('#watch-add').click();
		await page.waitForTimeout(300);
	}
	const modal = page.locator('#watch-waitlist');
	await expect(modal).toBeVisible({ timeout: 20000 });
	await expect(modal).toContainText(/Est\./);
	await modal.getByText('Growth').click();
	await modal.getByRole('button', { name: /Join waitlist/i }).click();
	await expect(modal).toContainText(/not charged/i);
	expect(interest).toHaveLength(1);
	expect(interest[0].requestedTier).toBe('growth');
	expect(interest[0].requestedCap).toBe(20);
	await modal.getByRole('button', { name: /Close/i }).click();
	await expect(modal).toHaveCount(0);
});
