'use strict';

/**
 * Fast path to home for journey tests (skips flaky multi-screen taps).
 * Use walkThroughOnboarding() only when the test targets onboarding itself.
 */
/**
 * @param {import('playwright').Page} page
 * @param {{ reload?: boolean, localStorage?: Record<string, string|object> }} opts
 */
async function bootstrapToHome(page, { reload = true, localStorage: extra = {} } = {}) {
	await page.evaluate((patch) => {
		const at = new Date().toISOString();
		localStorage.setItem(
			'pl.age.v1',
			JSON.stringify({
				over18: true,
				consent1581: true,
				dobYear: 1990,
				at,
				disclaimer: 'entertainment-no-wager',
			})
		);
		localStorage.setItem('pl.geo.v1', JSON.stringify({ country: 'CO', confirmedNonCo: false, at }));
		localStorage.setItem('pl.onboard.v1', JSON.stringify({ completed: true, at }));
		localStorage.setItem(
			'pl.auth.v1',
			JSON.stringify({
				accounts: {},
				session: { tier: 'guest', email: null, dobYear: null, uid: null, at },
			})
		);
		for (const [key, val] of Object.entries(patch || {})) {
			localStorage.setItem(key, typeof val === 'string' ? val : JSON.stringify(val));
		}
		location.hash = 'home';
	}, extra);
	if (reload) await page.reload({ waitUntil: 'domcontentloaded' });
	if (!(await page.locator('[data-route="home"].on').count())) {
		await page.evaluate(() => {
			if (window.__PL?.show) window.__PL.show('home');
		});
	}
	await page.waitForSelector('[data-route="home"].on', { timeout: 12000 });
}

/** Full UI path for onboarding-focused journeys (W0/W2). */
async function walkThroughOnboarding(page) {
	await page.click('#btn-enter');
	if (
		await page
			.locator('#btn-explain-next')
			.isVisible()
			.catch(() => false)
	) {
		await page.click('#btn-explain-next');
	}
	await page.fill('#dob-year', '1990');
	await page.check('#consent1581');
	await page.click('#btn-age-yes');
	if (await page.locator('[data-route="geo-warn"].on').count()) await page.click('#btn-geo-confirm');
	await page.waitForSelector('[data-route="onboard-auth"].on', { timeout: 8000 });
	await page.click('#btn-guest-continue');
	await page.waitForSelector('[data-route="home"].on', { timeout: 8000 });
}

async function openFresh(page, baseUrl) {
	await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
	await page.evaluate(() => localStorage.clear());
	await page.reload({ waitUntil: 'domcontentloaded' });
}

module.exports = { bootstrapToHome, walkThroughOnboarding, openFresh };
