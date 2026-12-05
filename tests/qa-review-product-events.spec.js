const { test, expect } = require('./net-guard');
const fs = require('fs');
const sample = require('../assets/qa-review-sample.json');

const TERMS = fs
	.readFileSync(require('path').join(__dirname, '../js/qa-review.js'), 'utf8')
	.match(/TERMS_VERSION = ['"]([^'"]+)['"]/)[1];
const ID = 'pe12cd34ef56';

async function openReport(page, extra) {
	await page.addInitScript((version) => {
		try {
			sessionStorage.setItem('qa-review-terms', version);
			localStorage.setItem('hasSeenReviewTour', 'true');
			localStorage.setItem('qa-review-analytics', 'necessary');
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
	}, TERMS);
	await page.route(/ipwho\.is/, (route) =>
		route.fulfill({ contentType: 'application/json', body: '{"success":false}' })
	);
	await page.route('http://127.0.0.1:8768/**', (route) => {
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
		const json = (data) =>
			route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
		if (path === '/review/open')
			return json(
				Object.assign(
					{ report: Object.assign({}, sample.report, { id: ID }), frameworks: sample.frameworks, paid: false },
					extra || {}
				)
			);
		return json(path === '/auth/providers' ? { providers: [{ id: 'email' }] } : { items: [] });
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
		await expect(page.locator('button[data-finding-feedback]')).toHaveCount(0);
	});

	test('a flagged finding sends finding_feedback_submitted once and the button settles', async ({ page }) => {
		await openReport(page, { paid: true });
		const flag = page.locator('button[data-finding-feedback]').first();
		await flag.scrollIntoViewIfNeeded();
		await flag.click();
		await expect(flag).toBeDisabled();
		await flag.click({ force: true }).catch(() => {});
		const events = await sent(page);
		expect(events.filter((row) => /^finding_feedback_submitted\|Product\|false_positive:/.test(row))).toHaveLength(1);
	});
});
