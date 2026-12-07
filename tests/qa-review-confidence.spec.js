const path = require('path');
const fs = require('fs');
const { test, expect } = require('./net-guard');
const auth = require('../functions/url-review-auth');
const confidence = require('../functions/url-review-confidence');
const base = require('./unit/fixtures/review-carlosandmunoz.json');

const TERMS = fs
	.readFileSync(path.join(__dirname, '../js/qa-review.js'), 'utf8')
	.match(/TERMS_VERSION = ['"]([^'"]+)['"]/)[1];
const ID = 'ab12cd34ef56';
const ANA = 'a'.repeat(64);
// Phone screenshots for review: CONFIDENCE_SHOTS=<dir> npx playwright test tests/qa-review-confidence.spec.js
const SHOTS = process.env.CONFIDENCE_SHOTS || '';

// F-07 becomes a leaked-secret finding so the report shows all three tiers; the rest keep the fixture's keys.
function tiered() {
	const report = JSON.parse(JSON.stringify(base));
	report.id = ID;
	report.insights.findings.forEach((item) => {
		if (item.id === 'F-07') item.key = 'sec-leak-0';
		item.confidence = confidence.tierFor(item.key);
	});
	return report;
}

async function open(page, { lang = 'en', signedIn = true, mutedRules = [], wontFixRules = [] } = {}) {
	const store = auth.memoryStore();
	const started = await auth.startEmail(store, { email: 'ana@example.com', deviceKey: ANA, ip: '1.1.1.1' });
	const me = Object.assign(await auth.finishEmail(store, { id: started.id, code: started.code, deviceKey: ANA }), {
		email: 'ana@example.com',
		deviceKey: ANA,
	});
	const sent = [];
	await page.addInitScript(
		({ version, me, lang, signedIn }) => {
			try {
				sessionStorage.setItem('qa-review-terms', version);
				localStorage.setItem('hasSeenReviewTour', 'true');
				localStorage.setItem('qa-review-analytics', 'necessary');
				localStorage.setItem('cv-preferred-lang', lang);
				if (signedIn) {
					localStorage.setItem(
						'qa-review-session',
						JSON.stringify({ session: me.session, email: me.email, provider: 'email' })
					);
					localStorage.setItem('qa-review-device-key', JSON.stringify(me.deviceKey));
				}
			} catch (e) {
				/* storage is optional */
			}
		},
		{ version: TERMS, me, lang, signedIn }
	);
	await page.route(/ipwho\.is/, (route) =>
		route.fulfill({ contentType: 'application/json', body: '{"success":false}' })
	);
	await page.route('http://127.0.0.1:8768/**', async (route) => {
		const req = route.request();
		const where = new URL(req.url()).pathname;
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
		if (where === '/auth/session') {
			const signed = await auth.checkSession(store, Object.assign({}, body, { deviceKey: ANA }));
			return json(signed.ok ? 200 : signed.status, signed);
		}
		if (where === '/review/open')
			return json(200, {
				report: tiered(),
				frameworks: require('../functions/url-review-core').FRAMEWORKS,
				paid: true,
				mutedRules,
				wontFixRules,
			});
		if (where === '/finding-feedback') {
			sent.push(body);
			return json(200, { ok: true, rule_id: body.ruleId, feedback_type: body.feedbackType });
		}
		return json(200, where === '/auth/providers' ? { providers: [{ id: 'email' }] } : { items: [] });
	});
	await page.goto((lang === 'en' ? '/qa-review.html' : '/qa-review-' + lang + '.html') + '?report=' + ID);
	await expect(page.locator('body')).toHaveClass(/paid-copy/);
	return sent;
}

test.describe('Finding confidence tiers and feedback (#4694)', () => {
	test('open findings carry a confidence label next to the severity; passes do not', async ({ page }) => {
		await open(page);
		const hsts = page.locator('#findings .finding', { has: page.locator('.id', { hasText: /^F-01$/ }) });
		await expect(hsts.locator('.badge.conf')).toHaveText('heuristic');
		await expect(hsts.locator('.badge.conf')).toHaveClass(/conf-heuristic/);
		await expect(hsts.locator('.badge.conf')).toHaveAttribute('title', /^Confidence: heuristic\./);
		const leak = page.locator('#findings .finding', { has: page.locator('.id', { hasText: /^F-07$/ }) });
		await expect(leak.locator('.badge.conf')).toHaveText('confirmed');
		const cls = page.locator('#findings .finding', { has: page.locator('.id', { hasText: /^F-08$/ }) });
		await expect(cls.locator('.badge.conf')).toHaveText('likely');
		await expect(page.locator('#fix-first .badge.conf').first()).toBeVisible();
		await page.locator('#finding-filters [data-verdict="pass"]').click();
		await expect(page.locator('#findings .finding').first()).toBeVisible();
		await expect(page.locator('#findings .badge.conf')).toHaveCount(0);
		if (SHOTS) {
			await page.locator('#finding-filters [data-verdict="open"]').click();
			await leak.scrollIntoViewIfNeeded();
			await leak.screenshot({ path: path.join(SHOTS, 'finding-confirmed.png') });
			await cls.screenshot({ path: path.join(SHOTS, 'finding-likely.png') });
			await hsts.screenshot({ path: path.join(SHOTS, 'finding-heuristic.png') });
		}
	});

	test('Not accurate and Helpful post the rule id and type for the signed-in owner', async ({ page }) => {
		const sent = await open(page);
		const card = page.locator('#findings .finding', { has: page.locator('.id', { hasText: /^F-01$/ }) });
		await card.getByRole('button', { name: 'Not accurate' }).click();
		await expect(card.locator('.fb-msg')).toHaveText('Thanks, noted.');
		await expect(card.getByRole('button', { name: 'Not accurate' })).toHaveClass(/on/);
		await card.getByRole('button', { name: 'Helpful' }).click();
		await expect(card.getByRole('button', { name: 'Helpful' })).toHaveClass(/on/);
		await card.getByRole('button', { name: "Won't fix" }).click();
		await expect(card.getByRole('button', { name: "Won't fix" })).toHaveClass(/on/);
		expect(sent).toHaveLength(3);
		expect(sent[0]).toMatchObject({ reportId: ID, ruleId: 'sec-hsts', feedbackType: 'false_positive' });
		expect(sent[1]).toMatchObject({ reportId: ID, ruleId: 'sec-hsts', feedbackType: 'helpful' });
		expect(sent[2]).toMatchObject({ reportId: ID, ruleId: 'sec-hsts', feedbackType: 'wont_fix' });
		expect(JSON.stringify(sent)).not.toMatch(/ana@example\.com/);
		await page.locator('#finding-filters [data-verdict="pass"]').click();
		await expect(page.locator('#findings .finding-feedback')).toHaveCount(0);
	});

	test('muted findings stay out of the list; Mute hides after submit', async ({ page }) => {
		const sent = await open(page, { mutedRules: ['sec-leak-0'] });
		await expect(page.locator('#findings .finding', { has: page.locator('.id', { hasText: /^F-07$/ }) })).toHaveCount(0);
		const card = page.locator('#findings .finding', { has: page.locator('.id', { hasText: /^F-08$/ }) });
		await card.getByRole('button', { name: 'Mute' }).click();
		await expect(card).toHaveCount(0);
		expect(sent.some((row) => row.feedbackType === 'mute' && row.ruleId === 'pf-cls')).toBe(true);
	});

	test('the labels read in the page language', async ({ page }) => {
		await open(page, { lang: 'de' });
		const card = page.locator('#findings .finding', { has: page.locator('.id', { hasText: /^F-01$/ }) });
		await expect(card.locator('.badge.conf')).toHaveText('heuristisch');
		await expect(card.getByRole('button', { name: 'Nicht zutreffend' })).toBeVisible();
		await expect(card.getByRole('button', { name: 'Hilfreich' })).toBeVisible();
		await expect(card.getByRole('button', { name: 'Ausblenden' })).toBeVisible();
		await expect(card.getByRole('button', { name: 'Werde ich nicht beheben' })).toBeVisible();
	});
});
