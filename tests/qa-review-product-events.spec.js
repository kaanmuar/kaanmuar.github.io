const { test, expect } = require('./net-guard');
const fs = require('fs');
const sample = require('../assets/qa-review-sample.json');
const auth = require('../functions/url-review-auth');

const TERMS = fs
	.readFileSync(require('path').join(__dirname, '../js/qa-review.js'), 'utf8')
	.match(/TERMS_VERSION = ['"]([^'"]+)['"]/)[1];
const ID = 'pe12cd34ef56';
const ANA = 'a'.repeat(64);

async function openReport(page, extra) {
	const signedIn = !!(extra && extra.signedIn);
	const store = auth.memoryStore();
	let me = null;
	if (signedIn) {
		const started = await auth.startEmail(store, { email: 'ana@example.com', deviceKey: ANA, ip: '1.1.1.1' });
		me = Object.assign(await auth.finishEmail(store, { id: started.id, code: started.code, deviceKey: ANA }), {
			email: 'ana@example.com',
			deviceKey: ANA,
		});
	}
	const routeExtra = Object.assign({}, extra || {});
	delete routeExtra.signedIn;
	await page.addInitScript(
		({ version, me, signedIn }) => {
			try {
				sessionStorage.setItem('qa-review-terms', version);
				localStorage.setItem('hasSeenReviewTour', 'true');
				localStorage.setItem('qa-review-analytics', 'necessary');
				if (signedIn && me) {
					localStorage.setItem(
						'qa-review-session',
						JSON.stringify({ session: me.session, email: me.email, provider: 'email' })
					);
					localStorage.setItem('qa-review-device-key', JSON.stringify(me.deviceKey));
				}
			} catch (e) {
				/* storage is optional */
			}
			window.__events = [];
			let site;
			Object.defineProperty(window, 'SiteAnalytics', {
				configurable: true,
				get: () => site,
				set: (value) => {
					const event = value.event;
					value.event = (name, category, label, more) => {
						window.__events.push([name, category, label]);
						return event(name, category, label, more);
					};
					site = value;
				},
			});
		},
		{ version: TERMS, me, signedIn }
	);
	await page.route(/ipwho\.is/, (route) =>
		route.fulfill({ contentType: 'application/json', body: '{"success":false}' })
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
		if (path === '/auth/session' && signedIn) {
			const checked = await auth.checkSession(store, Object.assign({}, body, { deviceKey: ANA }));
			return json(checked.ok ? 200 : checked.status, checked);
		}
		if (path === '/finding-feedback') return json(200, { ok: true, rule_id: body.ruleId, feedback_type: body.feedbackType });
		if (path === '/review/open')
			return json(
				200,
				Object.assign(
					{ report: Object.assign({}, sample.report, { id: ID }), frameworks: sample.frameworks, paid: false },
					routeExtra
				)
			);
		return json(200, path === '/auth/providers' ? { providers: [{ id: 'email' }] } : { items: [] });
	});
	await page.goto('/qa-review.html?report=' + ID);
	await expect(page.locator('#cases .case').first()).toBeVisible();
}

const sent = (page) => page.evaluate(() => window.__events.map((row) => row.join('|')));

test.describe('Product events (#4693)', () => {
	test('an unpaid report sends first_value_action and paywall_viewed once', async ({ page }) => {
		await openReport(page);
		const events = await sent(page);
		expect(events.filter((row) => row === 'first_value_action|Product|report_viewed')).toHaveLength(1);
		expect(events.filter((row) => row === 'paywall_viewed|Product|unpaid_report')).toHaveLength(1);
	});

	test('switching a case layer sends category_tab_switched, and re-rendering does not repeat the first events', async ({
		page,
	}) => {
		await openReport(page);
		const tabs = page.locator('#layer-filters button');
		expect(await tabs.count()).toBeGreaterThan(1);
		await tabs.nth(1).click();
		const events = await sent(page);
		expect(events.filter((row) => /^category_tab_switched\|Product\|case_layer:/.test(row))).toHaveLength(1);
		expect(events.filter((row) => row.startsWith('first_value_action'))).toHaveLength(1);
		expect(events.filter((row) => row.startsWith('paywall_viewed'))).toHaveLength(1);
	});

	test('a paid report sends first_value_action but no paywall_viewed', async ({ page }) => {
		await openReport(page, { paid: true });
		const events = await sent(page);
		expect(events.filter((row) => row.startsWith('first_value_action'))).toHaveLength(1);
		expect(events.filter((row) => row.startsWith('paywall_viewed'))).toHaveLength(0);
	});

	test('a blurred report offers no flag, since its findings are not readable', async ({ page }) => {
		await openReport(page);
		await expect(page.locator('#findings .finding-feedback')).toHaveCount(0);
	});

	test('a flagged finding sends finding_feedback_submitted once and the button settles', async ({ page }) => {
		await openReport(page, { paid: true, signedIn: true });
		const card = page.locator('#findings .finding').filter({ has: page.locator('.finding-feedback') }).first();
		const flag = card.getByRole('button', { name: 'Not accurate' });
		await flag.scrollIntoViewIfNeeded();
		await flag.click();
		await expect(card.locator('.fb-msg')).toHaveText(/Thanks|noted/i);
		await expect(flag).toHaveClass(/on/);
		const events = await sent(page);
		expect(events.filter((row) => /^finding_feedback_submitted\|Product\|false_positive:/.test(row))).toHaveLength(1);
	});
});
