const { test, expect } = require('./net-guard');
const auth = require('../functions/url-review-auth');
const sample = require('../assets/qa-review-sample.json');
const { fulfillSoftPreview, softThenPaidUnlock, softPreviewFromHero } = require('./soft-gate');

const ANA = 'a'.repeat(64);

const items = Array.from({ length: 6 }, (_, i) => ({
	href: 'https://example.com/' + i,
	title: 'Headline ' + (i + 1),
	meta: 'Desk · ' + (i + 1) + 'h ago',
}));

const TERMS = require('fs')
	.readFileSync(require('path').join(__dirname, '../js/qa-review.js'), 'utf8')
	.match(/TERMS_VERSION = ['"]([^'"]+)['"]/)[1];

async function prime(page, { terms = true } = {}) {
	await page.addInitScript(
		({ accepted, version }) => {
			try {
				if (accepted) sessionStorage.setItem('qa-review-terms', version);
				localStorage.setItem('hasSeenReviewTour', 'true');
				localStorage.setItem('qa-review-analytics', 'necessary');
				localStorage.setItem('cv-preferred-lang', 'en');
			} catch (e) {
				/* storage is optional */
			}
		},
		{ accepted: terms, version: TERMS }
	);
	await page.route(/\/news\?/, (route) =>
		route.fulfill({
			contentType: 'application/json',
			headers: { 'access-control-allow-origin': '*' },
			body: JSON.stringify({ items }),
		})
	);
	await page.route(/ipwho\.is/, (route) =>
		route.fulfill({ contentType: 'application/json', body: '{"success":false}' })
	);
}

test.describe('Review page top', () => {
	test('the wire, the hero, and the live reports come before the request', async ({ page }) => {
		await prime(page);
		await page.goto('/qa-review.html');
		const order = await page.evaluate(() =>
			['.wire', '.stage', '#live-reports', '#review-app'].map(
				(s) => document.querySelector(s).getBoundingClientRect().top + scrollY
			)
		);
		expect(order).toEqual([...order].sort((a, b) => a - b));
		await expect(page.locator('.wire')).not.toHaveAttribute('inert', '');
		await expect(page.locator('.stage')).not.toHaveAttribute('inert', '');
	});

	test('the wire fills each row with no gap and pauses on hover', async ({ page }) => {
		await prime(page);
		await page.goto('/qa-review.html');
		await expect(page.locator('.wire-track.run')).toHaveCount(2);
		const rows = await page.evaluate(() =>
			[...document.querySelectorAll('.wire-row')].map((row) => {
				const sets = row.querySelectorAll('.wire-set');
				return {
					sets: sets.length,
					same: sets[0].scrollWidth === sets[1].scrollWidth,
					covers: sets[0].scrollWidth >= row.clientWidth,
					hidden: sets[1].getAttribute('aria-hidden'),
				};
			})
		);
		for (const row of rows) expect(row).toEqual({ sets: 2, same: true, covers: true, hidden: 'true' });
		const state = () => page.evaluate(() => getComputedStyle(document.querySelector('.wire-track')).animationPlayState);
		expect(await state()).toBe('running');
		await page.locator('.wire').hover();
		expect(await state()).toBe('paused');
	});

	test('live reports sit in two columns on wide screens and stack on narrow ones', async ({ page }) => {
		await prime(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/qa-review.html');
		await expect(page.locator('.live-card.is-active')).toBeVisible();
		const wide = await page.evaluate(() => {
			const f = document.querySelector('#live-filters').getBoundingClientRect();
			const s = document.querySelector('#live-stage').getBoundingClientRect();
			return { filtersLeft: f.right <= s.left, sideBySide: Math.abs(f.top - s.top) < s.height };
		});
		expect(wide).toEqual({ filtersLeft: true, sideBySide: true });
		await page.setViewportSize({ width: 1024, height: 900 });
		const narrow = await page.evaluate(
			() =>
				document.querySelector('#live-filters').getBoundingClientRect().bottom <=
				document.querySelector('#live-stage').getBoundingClientRect().top
		);
		expect(narrow).toBe(true);
	});

	test('the hero link scrolls to live reports without covering the page', async ({ page }) => {
		await prime(page);
		await page.goto('/qa-review.html');
		await expect(page.locator('.live-card.is-active')).toBeVisible();
		await page.locator('.live-jump').click();
		await expect(page).toHaveURL(/#live-reports$/);
		await expect(page.locator('#gate')).toBeHidden();
	});
});

async function signedIn(page) {
	const store = auth.memoryStore();
	const started = await auth.startEmail(store, { email: 'ana@example.com', deviceKey: ANA, ip: '1.1.1.1' });
	const signed = await auth.finishEmail(store, { id: started.id, code: started.code, deviceKey: ANA });
	await page.addInitScript(
		({ session }) => {
			localStorage.setItem(
				'qa-review-session',
				JSON.stringify({ session, email: 'ana@example.com', provider: 'email' })
			);
			localStorage.setItem('qa-review-device-key', JSON.stringify('a'.repeat(64)));
		},
		{ session: signed.session }
	);
	return store;
}

// Records each call to the local review service; /auth/session answers from `store` when there is one.
// Soft gate (#3478): /review/preview returns a frosted sample; /standing is free so Unlock can queue /review.
async function backend(page, store, { providers = [] } = {}) {
	const calls = [];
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
		calls.push(path);
		const json = (status, data) =>
			route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
		if (path === '/auth/session' && store) {
			const checked = await auth.checkSession(
				store,
				Object.assign({}, JSON.parse(req.postData() || '{}'), { deviceKey: ANA })
			);
			return json(checked.ok ? 200 : checked.status, checked);
		}
		if (path === '/auth/providers') return json(200, { providers });
		if (path === '/standing') return json(200, { billing: 'run', free: true, percent: 0, softLeft: 4, softCap: 5 });
		if (path === '/review/preview') return fulfillSoftPreview(route, cors);
		if (path === '/review') {
			const lines = [
				{ type: 'log', text: 'Full crawl.' },
				{
					type: 'done',
					report: Object.assign({}, sample.report, { id: 'fullcrawl01' }),
					frameworks: sample.frameworks || ['Playwright'],
					paid: false,
				},
			];
			return route.fulfill({
				status: 200,
				contentType: 'application/x-ndjson',
				headers: cors,
				body: lines.map((line) => JSON.stringify(line)).join('\n') + '\n',
			});
		}
		if (path === '/review/open')
			return json(200, {
				report: Object.assign({}, sample.report, { id: 'cd34ef56ab12' }),
				frameworks: sample.frameworks || ['Playwright'],
				paid: false,
			});
		return json(503, { error: 'not in this test' });
	});
	return calls;
}

test.describe('Terms on submit (#1090)', () => {
	test('a first visit shows the hero, the request and live reports, with no terms in the way', async ({ page }) => {
		await prime(page, { terms: false });
		await page.goto('/qa-review.html');
		await expect(page.locator('#gate')).toBeHidden();
		await expect(page.locator('#studio-title')).toBeVisible();
		await expect(page.locator('#review-app')).not.toHaveAttribute('inert', '');
		await expect(page.locator('.live-card.is-active')).toBeVisible();
		await page.locator('#url').fill('example.com');
		await expect(page.locator('#url')).toHaveValue('example.com');
		await expect(page.locator('#stage-sample-open')).toBeVisible();
		await expect(page.locator('#stage-guide')).toHaveAttribute('href', 'qa-review-guide.html');
	});

	test('signing in asks for the terms first, and goes on once they are accepted', async ({ page }) => {
		await prime(page, { terms: false });
		const calls = await backend(page);
		await page.goto('/qa-review.html');
		await page.locator('#sign-in-email').fill('ana@example.com');
		await page.locator('#sign-in-send').click();
		await expect(page.locator('#gate')).toBeVisible();
		await expect(page.locator('#gate .gate-card')).toBeFocused();
		await expect(page.locator('#gate-waiting')).toBeHidden();
		await page.keyboard.press('Escape');
		await expect(page.locator('#gate')).toBeHidden();
		await expect(page.locator('#sign-in-send')).toBeFocused();
		expect(calls).not.toContain('/auth/email');

		await page.locator('#sign-in-send').click();
		await page.locator('#terms-all').check();
		const sent = page.waitForRequest((req) => req.url().endsWith('/auth/email') && req.method() === 'POST');
		await page.locator('#accept').click();
		await sent;
		await expect(page.locator('#gate')).toBeHidden();
	});

	test('a review soft-previews first; Unlock goes to $29 Starter checkout (pay-before-OAuth)', async ({ page }) => {
		await prime(page, { terms: false });
		const store = await signedIn(page);
		const calls = await backend(page, store);
		await page.goto('/qa-review.html');
		await page.locator('#name').fill('Ana');
		await page.locator('#url').fill('example.com/docs');
		await expect(page.locator('#review-btn')).toBeEnabled();
		await page.locator('#review-btn').click();
		await expect(page.locator('#gate')).toBeHidden();
		await expect(page.locator('#soft-unlock-btn')).toBeVisible();
		await expect(page.locator('#soft-unlock-btn')).toContainText('$29');
		expect(calls).toContain('/review/preview');
		expect(calls).not.toContain('/review');

		await page.locator('#soft-unlock-btn').click();
		await page.waitForURL(/qa-review-pay/, { timeout: 15000 });
		await expect(page).toHaveURL(/softUnlock=1/);
		await expect(page).toHaveURL(/bundle=starter/);
		await expect(page).toHaveURL(/example\.com/);
		const pending = await page.evaluate(() => sessionStorage.getItem('qa-review-soft-unlock'));
		expect(pending).toMatch(/example\.com\/docs/);
	});

	test('a shared report opens without the terms', async ({ page }) => {
		await prime(page, { terms: false });
		const calls = await backend(page);
		await page.goto('/qa-review.html?report=cd34ef56ab12');
		await expect.poll(() => calls.includes('/review/open')).toBe(true);
		await expect(page.locator('#gate')).toBeHidden();
	});
});

test.describe('A first review from the hero (#2756)', () => {
	test('the hero takes the address and soft-previews, with Unlock ready and no terms in the way', async ({ page }) => {
		await prime(page, { terms: false });
		const calls = await backend(page);
		await page.goto('/qa-review.html');
		await expect(page.locator('#stage-url')).toBeInViewport();
		await expect(page.locator('#share-open')).toBeHidden();
		await page.locator('#stage-url').fill('https://example.com/docs');
		await page.locator('#stage-start button[type="submit"]').click();
		await expect(page.locator('#url')).toHaveValue('example.com/docs');
		await expect(page.locator('#gate')).toBeHidden();
		await expect(page.locator('#soft-unlock-btn')).toBeVisible();
		await expect.poll(() => calls.includes('/review/preview')).toBe(true);
		expect(calls).not.toContain('/review');
	});

	test('Hub soft-gate (?url=&from=hub) auto soft-previews (#3533)', async ({ page }) => {
		await prime(page, { terms: false });
		const calls = await backend(page);
		await page.goto('/qa-review.html?url=example.com&from=hub');
		await expect(page.locator('#gate')).toBeHidden();
		await expect(page.locator('#soft-unlock-btn')).toBeVisible({ timeout: 20000 });
		await expect.poll(() => calls.includes('/review/preview')).toBe(true);
		expect(calls).not.toContain('/review');
	});

	test('an empty hero field stays put', async ({ page }) => {
		await prime(page);
		await backend(page);
		await page.goto('/qa-review.html');
		await page.locator('#stage-start button[type="submit"]').click();
		await expect(page.locator('#stage-url')).toBeFocused();
	});

	test('Review can be pressed signed out: soft preview first; Unlock opens $29 checkout before sign-in', async ({
		page,
	}) => {
		await prime(page, { terms: false });
		const calls = await backend(page);
		await page.goto('/qa-review.html');
		await page.locator('#url').fill('example.com');
		await expect(page.locator('#review-btn')).toBeEnabled();
		await page.locator('#review-btn').click();
		await expect(page.locator('#gate')).toBeHidden();
		await expect(page.locator('#soft-unlock-btn')).toBeVisible();
		expect(calls).toContain('/review/preview');
		expect(calls).not.toContain('/review');

		await page.locator('#soft-unlock-btn').click();
		await page.waitForURL(/qa-review-pay/, { timeout: 15000 });
		await expect(page).toHaveURL(/softUnlock=1/);
		await expect(page).toHaveURL(/bundle=starter/);
		expect(calls).not.toContain('/review');
	});

	test('every step reads done once signed in with a name and a reason, and the steps line goes away', async ({
		page,
	}) => {
		await prime(page);
		const store = await signedIn(page);
		await backend(page, store);
		await page.goto('/qa-review.html');
		await expect(page.locator('#sign-in-done')).toBeVisible();
		await page.locator('#url').fill('example.com');
		await page.locator('#name').fill('Ana');
		await page.locator('select[name="reasonCode"]').selectOption({ index: 1 });
		await expect(page.locator('#review-needs')).toBeHidden();
	});

	test('a first visit stays on the hero: the tour waits for its button', async ({ page }) => {
		await prime(page);
		await page.addInitScript(() => localStorage.removeItem('hasSeenReviewTour'));
		await backend(page);
		await page.goto('/qa-review.html');
		await page.waitForTimeout(2500);
		await expect(page.locator('#site-tour-tooltip')).toHaveCount(0);
		expect(await page.evaluate(() => scrollY)).toBe(0);
		await page.locator('#tour-start-btn').click();
		await expect(page.locator('#site-tour-tooltip')).toBeVisible();
	});

	test('the sample report takes focus, and Escape closes it back to its button', async ({ page }) => {
		await prime(page);
		await backend(page);
		await page.goto('/qa-review.html');
		await page.locator('#stage-sample-open').click();
		await expect(page.locator('#dash-overlay')).toHaveClass(/open/);
		await expect(page.locator('.dash-modal')).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(page.locator('#dash-overlay')).not.toHaveClass(/open/);
		await expect(page.locator('#stage-sample-open')).toBeFocused();
	});

	test('on a phone Unlock goes to checkout first, the terms open at the top after pay, Accept comes into view once all are ticked, and Close stays on screen in a report', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await prime(page, { terms: false });
		await backend(page);
		await page.goto('/qa-review.html');
		await page.locator('#url').fill('example.com');
		// Buy-click (#4650): Unlock pays Starter first (asserted in qa-review-price.spec.js); the terms open after checkout.
		await softThenPaidUnlock(page, expect, { terms: false });
		await expect(page.locator('#gate-close')).toBeInViewport();
		await page.locator('#terms-all').check();
		await expect(page.locator('#accept')).toBeInViewport();
		await page.keyboard.press('Escape');
		await expect(page.locator('#gate')).toBeHidden();
		// Soft preview left the report open; close it, then open the sample like a first visit.
		if (await page.locator('#dash-overlay').evaluate((el) => el.classList.contains('open'))) {
			await page.locator('#dash-close').click();
		}
		await page.locator('#stage-sample-open').click();
		await expect(page.locator('#dash-overlay')).toHaveClass(/open/);
		await page.locator('#dash-overlay').evaluate((el) => {
			el.scrollTop = 3000;
		});
		await expect(page.locator('#dash-close')).toBeInViewport();
	});

	test('each language page carries the hero field and its own steps line', async ({ page }) => {
		const lead = {
			es: 'Falta antes de Revisar',
			pt: 'Falta antes de Revisar',
			de: 'Noch offen vor „Prüfen“',
			fr: 'Reste à remplir avant Analyser',
			it: 'Manca prima di Analizza',
		};
		for (const lang of Object.keys(lead)) {
			await prime(page);
			await backend(page);
			await page.goto('/qa-review-' + lang + '.html');
			await expect(page.locator('#stage-url')).toBeVisible();
			await expect(page.locator('#review-needs')).toContainText(lead[lang]);
			await expect(page.locator('#log-next li').first()).toHaveAttribute('lang', lang);
		}
	});
});

test.describe('The You step (#2769)', () => {
	test('one Email field shows, signed out and signed in', async ({ page }) => {
		await prime(page);
		await backend(page);
		await page.goto('/qa-review.html');
		await expect(page.locator('#req-you input[type="email"]:visible')).toHaveCount(1);
		await expect(page.locator('#sign-in-email')).toBeVisible();

		const store = await signedIn(page);
		await backend(page, store);
		await page.reload();
		await expect(page.locator('#sign-in-done')).toBeVisible();
		await expect(page.locator('#req-you input[type="email"]:visible')).toHaveCount(0);
		await expect(page.locator('#sign-in-who')).toHaveText('ana@example.com');
		await expect(page.locator('#email')).toHaveValue('ana@example.com');
	});

	test('a mailbox at another domain than the site, for a review of your own site, shows one error and no done check (#2828, #2789)', async ({
		page,
	}) => {
		await prime(page);
		const store = await signedIn(page);
		await backend(page, store);
		await page.goto('/qa-review.html');
		await expect(page.locator('#sign-in-done')).toBeVisible();
		await page.locator('#url').fill('carlosandmunoz.com');
		await page.locator('#name').fill('Ana');
		await page.locator('select[name="reasonCode"]').selectOption('own');
		const you = page.locator('#req-you');
		await expect(page.locator('#own-note')).toBeVisible();
		await expect(you).toHaveClass(/\bdone\b/);
		await softThenPaidUnlock(page, expect);
		await expect(page.locator('#email-error')).toHaveText(
			'Use an email at the same domain as the site. That shows the mailbox is on that host. It does not prove legal ownership.'
		);
		await expect(page.locator('#own-note')).toBeHidden();
		await expect(you).not.toHaveClass(/\bdone\b/);
		await expect(you.locator('.tg-count')).not.toHaveText('✓');
		await expect(page.locator('#review-needs button[data-step="you"]')).toBeVisible();

		await page.locator('select[name="reasonCode"]').selectOption('redesign');
		await expect(page.locator('#email-error')).toBeEmpty();
		await expect(page.locator('#own-note')).toBeHidden();
		await expect(you).toHaveClass(/\bdone\b/);
		await expect(you.locator('.tg-count')).toHaveText('✓');
	});

	test('the same-domain error clears once the site matches the mailbox, and the note comes back while own is picked', async ({
		page,
	}) => {
		await prime(page);
		const store = await signedIn(page);
		await backend(page, store);
		await page.goto('/qa-review.html');
		await expect(page.locator('#sign-in-done')).toBeVisible();
		await page.locator('#url').fill('carlosandmunoz.com');
		await page.locator('#name').fill('Ana');
		await page.locator('select[name="reasonCode"]').selectOption('own');
		await softThenPaidUnlock(page, expect);
		await expect(page.locator('#email-error')).not.toBeEmpty();
		await page.locator('#url').fill('example.com');
		await expect(page.locator('#email-error')).toBeEmpty();
		await expect(page.locator('#own-note')).toBeVisible();
		await expect(page.locator('#req-you')).toHaveClass(/\bdone\b/);
	});

	test('the same-domain error is in the page language', async ({ page }) => {
		await prime(page);
		const store = await signedIn(page);
		await backend(page, store);
		await page.goto('/qa-review-es.html');
		await expect(page.locator('#sign-in-done')).toBeVisible();
		await page.locator('#url').fill('carlosandmunoz.com');
		await page.locator('#name').fill('Ana');
		await page.locator('select[name="reasonCode"]').selectOption('own');
		await softThenPaidUnlock(page, expect);
		await expect(page.locator('#email-error')).toHaveText(
			'Usa un correo del mismo dominio que el sitio. Eso muestra que el buzón está en ese host. No prueba la propiedad legal.'
		);
		await expect(page.locator('#own-note')).toBeHidden();
	});

	test('a name error hides the done check until the name is fixed (#2789)', async ({ page }) => {
		await prime(page);
		const store = await signedIn(page);
		await backend(page, store);
		await page.goto('/qa-review.html');
		await expect(page.locator('#sign-in-done')).toBeVisible();
		await page.locator('#url').fill('example.com');
		await page.locator('#name').fill('1');
		await softThenPaidUnlock(page, expect);
		await expect(page.locator('#name-error')).toHaveText('Enter your name.');
		await expect(page.locator('#req-you')).not.toHaveClass(/\bdone\b/);
		await page.locator('#name').fill('Ana');
		await expect(page.locator('#name-error')).toBeEmpty();
		await expect(page.locator('#req-you')).toHaveClass(/\bdone\b/);
	});

	test('the Google note is short and links to the full list in the disclaimers', async ({ page }) => {
		await prime(page);
		await backend(page, null, { providers: [{ id: 'email' }, { id: 'google.com', oauth: true }] });
		await page.goto('/qa-review.html');
		const note = page.locator('#sign-in-google-note');
		await expect(note).toBeVisible();
		await expect(note).toHaveText(
			'Google shares your profile details, which your account keeps; the full list is in the disclaimers. To share only your address, use email.'
		);
		await note.getByRole('link', { name: 'disclaimers' }).click();
		await expect(page).toHaveURL(/\/qa-review-legal\.html#personal-data$/);
		await expect(page.locator('#personal-data')).toHaveText('Personal data of the person who asks');
		await expect(page.locator('#personal-data')).toBeInViewport();
	});
});

async function providers(page, list, answers = {}) {
	await page.route(/127\.0\.0\.1:8768\/auth\/(providers|email)$/, (route) => {
		const req = route.request();
		const cors = {
			'access-control-allow-origin': req.headers().origin || '*',
			'access-control-allow-headers': 'content-type',
		};
		if (req.method() === 'OPTIONS')
			return route.fulfill({
				status: 204,
				headers: Object.assign({ 'access-control-allow-methods': 'GET,POST' }, cors),
			});
		const path = new URL(req.url()).pathname;
		const [status, body] =
			path === '/auth/providers' ? [200, { providers: list }] : answers[path] || [503, { error: 'not in this test' }];
		return route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
	});
}

test.describe('The tour and the sign-in box in the page language (#2768)', () => {
	const PROVIDERS = [{ id: 'email' }, { id: 'google.com' }, { id: 'microsoft.com', oauth: true }];

	test('on the Spanish page the provider buttons, the sign-in messages and the tour read in Spanish', async ({
		page,
	}) => {
		await prime(page);
		await page.addInitScript(() => localStorage.removeItem('hasSeenReviewTour'));
		await backend(page);
		await providers(page, PROVIDERS, {
			'/auth/email': [400, { error: 'This address cannot receive email. Check it for typos.', field: 'email' }],
		});
		await page.goto('/qa-review-es.html');
		await expect(page.locator('#sign-in-providers button')).toHaveText([
			'Continuar con Google',
			'Continuar con Microsoft',
		]);

		await page.locator('#sign-in-send').click();
		await expect(page.locator('#sign-in-status')).toHaveText('Escribe tu correo.');
		await page.locator('#sign-in-email').fill('ana@example.invalid');
		await page.locator('#sign-in-send').click();
		await expect(page.locator('#sign-in-status')).toHaveText(
			'Esta dirección no puede recibir correos. Revisa que esté bien escrita.'
		);

		await page.locator('#tour-start-btn').click();
		await expect(page.locator('#site-tour-title')).toHaveText(/^(No eres el primero|Iniciar sesión)$/);
		await expect(page.locator('#site-tour-close')).toHaveText('Cerrar');
		await expect(page.locator('#site-tour-next')).toHaveText('Siguiente');
		await expect(page.locator('#site-tour-step-label')).toHaveText(/^Paso 1 de \d+\.$/);
		await expect(page.locator('#site-tour-progress')).toHaveAttribute('aria-label', 'Progreso del paso');
		await page.locator('#site-tour-next').click({ timeout: 4000 });
		await expect(page.locator('#site-tour-back')).toHaveText('Atrás');
		await expect(page.locator('#site-tour-step-label')).toHaveText(/^Paso 2 de \d+\.$/);
	});

	test('each language page names its provider buttons and its tour buttons in its own language', async ({ page }) => {
		test.setTimeout(120000);
		const words = {
			es: ['Continuar con Google', 'Cerrar', 'Siguiente'],
			pt: ['Continuar com Google', 'Fechar', 'Próximo'],
			de: ['Weiter mit Google', 'Schließen', 'Weiter'],
			fr: ['Continuer avec Google', 'Fermer', 'Suivant'],
			it: ['Continua con Google', 'Chiudi', 'Avanti'],
		};
		await prime(page);
		await backend(page);
		await providers(page, PROVIDERS.slice(0, 2));
		for (const [lang, [button, close, next]] of Object.entries(words)) {
			await page.goto('/qa-review-' + lang + '.html');
			await expect(page.locator('#sign-in-providers button')).toHaveText([button]);
			await page.locator('#tour-start-btn').click();
			await expect(page.locator('#site-tour-close')).toHaveText(close);
			await expect(page.locator('#site-tour-next')).toHaveText(next);
		}
	});

	test('the English page keeps its English tour and buttons', async ({ page }) => {
		await prime(page);
		await backend(page);
		await providers(page, PROVIDERS.slice(0, 2));
		await page.goto('/qa-review.html');
		await expect(page.locator('#sign-in-providers button')).toHaveText(['Continue with Google']);
		await page.locator('#tour-start-btn').click();
		await expect(page.locator('#site-tour-title')).toHaveText(/^(You are not the first|Sign in)$/);
		await expect(page.locator('#site-tour-close')).toHaveText('Close');
		await expect(page.locator('#site-tour-step-label')).toHaveText(/^Step 1 of \d+\.$/);
	});
});

// The site the sample reviewed, and every address the sample quotes: the page must not load any of them (#2955).
const SAMPLE_HOST = sample.report.host.replace(/^www\./, '');
const SAMPLE_URLS = new Set();
(function quoted(value) {
	if (typeof value === 'string') for (const [url] of value.matchAll(/https?:\/\/[^\s"'<>()]+/g)) SAMPLE_URLS.add(url);
	else if (value && typeof value === 'object') Object.values(value).forEach(quoted);
})(sample.report);
const fromSample = (url) =>
	url.hostname === SAMPLE_HOST || url.hostname.endsWith('.' + SAMPLE_HOST) || SAMPLE_URLS.has(url.href);

test.describe('Report section index (#2770)', () => {
	// Returns the requests the sample made to its own site or to an address it quotes, each one blocked.
	async function openSample(page, path = '/qa-review.html') {
		const outside = [];
		await page.route(fromSample, (route) => {
			outside.push(route.request().url());
			return route.abort();
		});
		await prime(page);
		await backend(page);
		await page.goto(path);
		await page.locator('#stage-sample-open').click();
		await expect(page.locator('#report-index')).toBeVisible();
		return outside;
	}

	for (const lang of ['en', 'es', 'pt', 'de', 'fr', 'it']) {
		test(`the ${lang} sample report loads nothing from the site it reviewed or from an address it quotes (#2955)`, async ({
			page,
		}) => {
			const outside = await openSample(page, lang === 'en' ? '/qa-review.html' : '/qa-review-' + lang + '.html');
			await page.evaluate(() =>
				document.querySelectorAll('#dash-overlay img[loading="lazy"]').forEach((img) => {
					img.loading = 'eager';
				})
			);
			await page.waitForFunction(() =>
				[...document.querySelectorAll('#dash-overlay img')].every((img) => img.complete)
			);
			expect(outside).toEqual([]);
			await expect(page.locator('#report .serp img')).toHaveAttribute('src', /^data:image\//);
		});
	}

	// The groups of the sections on show, in reading order, each with the heading its entry jumps to.
	const shownGroups = (page) =>
		page.evaluate(() => {
			const groups = [];
			[...document.querySelectorAll('#report .fold-toggle')]
				.filter((button) => button.getClientRects().length)
				.forEach((button) => {
					const heading = button.parentElement;
					const key = heading.dataset.indexGroup || heading.id;
					const last = groups[groups.length - 1];
					if (last && last.key === key) last.names.push(button.textContent.trim());
					else groups.push({ key, href: '#' + heading.id, names: [button.textContent.trim()] });
				});
			return groups;
		});
	const indexEntries = (page) =>
		page
			.locator('#report-index a')
			.evaluateAll((links) =>
				links.map((a) => ({ key: a.dataset.indexGroup, href: a.getAttribute('href'), names: a.title.split(' · ') }))
			);

	// On a phone a heading the index jumps to lands below the solid bar that holds Close (#2968).
	const landsBelowBar = (page, name) =>
		page.evaluate((title) => {
			const dash = document.getElementById('dash-overlay');
			const top = [...document.querySelectorAll('#report h2')]
				.find((h) => h.textContent.trim() === title)
				.getBoundingClientRect().top;
			const bar = parseFloat(getComputedStyle(dash, '::before').height);
			return (
				dash.classList.contains('bar-on') &&
				bar >= document.getElementById('dash-close').getBoundingClientRect().bottom &&
				top >= bar &&
				top < 200
			);
		}, name);

	test('the sample report groups the sections it shows into a short index, and an entry takes focus to the first heading of its group below the toolbar', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await openSample(page);
		const groups = await shownGroups(page);
		expect(await indexEntries(page)).toEqual(groups);
		expect(groups.map((group) => group.key)).toEqual([
			'summary',
			'browser',
			'checks',
			'glance',
			'exposure',
			'evidence',
			'cases',
		]);
		expect(await page.locator('#report-index a').allTextContents()).toEqual([
			'Summary',
			'Browser and search',
			'Checks and fixes',
			'At a glance',
			'Exposure',
			'Evidence',
			'Cases to run',
		]);
		expect(groups.flatMap((group) => group.names)).not.toContain('Tools that apply');
		expect(groups.flatMap((group) => group.names)).not.toContain('A login you are allowed to use');
		expect(
			new Set(await page.locator('#report-index-list > li').evaluateAll((rows) => rows.map((li) => li.offsetTop))).size
		).toBe(1);
		await expect(page.locator('#report-top')).toBeHidden();

		await page.locator('#report-index a', { hasText: 'Checks and fixes' }).click();
		const heading = page.locator('#report h2', { hasText: 'Security and email' });
		await expect(heading.locator('.fold-toggle')).toBeFocused();
		await expect(heading).toBeInViewport();
		await expect
			.poll(() =>
				page.evaluate(() => {
					const top = [...document.querySelectorAll('#report h2')]
						.find((h) => h.textContent.trim() === 'Security and email')
						.getBoundingClientRect().top;
					return (
						top >= document.querySelector('#dash-overlay .report-toolbar').getBoundingClientRect().bottom && top < 200
					);
				})
			)
			.toBe(true);

		await page.locator('#report-top').click();
		await expect.poll(() => page.locator('#dash-overlay').evaluate((el) => el.scrollTop)).toBe(0);
		await expect(page.locator('#report-index a').first()).toBeFocused();
		await page.emulateMedia({ media: 'print' });
		await expect(page.locator('#report-index')).toBeHidden();
	});

	test('Back to top right after a jump is not pulled back to the heading on a busy page (#2888)', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await openSample(page);
		await page.locator('#report-index a', { hasText: 'Checks and fixes' }).click();
		await page.waitForFunction(
			() => {
				const top = [...document.querySelectorAll('#report h2')]
					.find((h) => h.textContent.trim() === 'Security and email')
					.getBoundingClientRect().top;
				return (
					top >= document.querySelector('#dash-overlay .report-toolbar').getBoundingClientRect().bottom && top < 200
				);
			},
			null,
			{ polling: 'raf' }
		);
		await page.evaluate(() => {
			document.getElementById('dash-overlay').addEventListener(
				'scroll',
				() => {
					const end = performance.now() + 200;
					while (performance.now() < end) {
						/* a long task between scroll frames, as on a loaded CI worker */
					}
				},
				{ once: true }
			);
			document.getElementById('report-top').click();
		});
		await expect.poll(() => page.locator('#dash-overlay').evaluate((el) => el.scrollTop)).toBe(0);
	});

	test('collapsed sections open when their group is chosen', async ({ page }) => {
		await openSample(page);
		await page.locator('#fold-all').click();
		await page.locator('#report-index a', { hasText: 'Checks and fixes' }).click();
		await expect(page.locator('#fixkit')).toBeVisible();
		for (const name of ['Security and email', 'Every check, with its verdict', 'Fix kit']) {
			await expect(page.locator('#report h2', { hasText: name }).locator('.fold-toggle')).toHaveAttribute(
				'aria-expanded',
				'true'
			);
		}
		await expect(page.locator('#report h2', { hasText: 'Health score' }).locator('.fold-toggle')).toHaveAttribute(
			'aria-expanded',
			'false'
		);
	});

	test('on a phone the index scrolls sideways, its entries and filters are tappable, and a heading lands below the Close bar', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await openSample(page);
		const list = await page.locator('#report-index-list').evaluate((el) => ({
			rows: new Set([...el.children].map((li) => li.offsetTop)).size,
			scrolls: el.scrollWidth > el.clientWidth,
		}));
		expect(list).toEqual({ rows: 1, scrolls: true });
		const heights = await page.evaluate(() =>
			[...document.querySelectorAll('#report-index a, #report .filters button')]
				.filter((el) => el.getClientRects().length)
				.map((el) => el.getBoundingClientRect().height)
		);
		expect(Math.min(...heights)).toBeGreaterThanOrEqual(32);

		await page.locator('#report-index a', { hasText: 'Checks and fixes' }).click();
		await expect(page.locator('#report h2', { hasText: 'Security and email' }).locator('.fold-toggle')).toBeFocused();
		await expect.poll(() => landsBelowBar(page, 'Security and email')).toBe(true);
		await expect(page.locator('#report-top')).toBeInViewport();
	});

	test('the heading still lands below the Close bar when the report above it grows during the scroll on a busy page (#2938)', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await openSample(page);
		await page.evaluate(() => {
			const dash = document.getElementById('dash-overlay');
			dash.addEventListener(
				'scroll',
				() => {
					const grow = document.createElement('div');
					grow.style.height = '1200px';
					document.getElementById('site-graph').prepend(grow);
					setTimeout(() => {
						const until = performance.now() + 300;
						while (performance.now() < until);
					});
				},
				{ once: true, passive: true }
			);
		});
		await page.locator('#report-index a', { hasText: 'Checks and fixes' }).click();
		await expect.poll(() => landsBelowBar(page, 'Security and email')).toBe(true);
	});

	for (const [lang, close] of Object.entries({
		en: 'Close',
		es: 'Cerrar',
		pt: 'Fechar',
		de: 'Schließen',
		fr: 'Fermer',
		it: 'Chiudi',
	})) {
		test(`on a ${lang} phone the pinned Close clears the report title and its eyebrow at 320, 360 and 390px (#2940)`, async ({
			page,
		}) => {
			await page.setViewportSize({ width: 320, height: 844 });
			await openSample(page, lang === 'en' ? '/qa-review.html' : '/qa-review-' + lang + '.html');
			await expect(page.getByRole('button', { name: close, exact: true })).toHaveAttribute('id', 'dash-close');
			for (const width of [320, 360, 390]) {
				await page.setViewportSize({ width, height: 844 });
				await expect
					.poll(
						() =>
							page.evaluate(() =>
								document.fonts.ready.then(() => {
									const close = document.getElementById('dash-close').getBoundingClientRect();
									return ['#dash-title', '.report-brand .eyebrow'].filter((sel) => {
										const box = document.querySelector(sel).getBoundingClientRect();
										return (
											box.left < close.right &&
											close.left < box.right &&
											box.top < close.bottom &&
											close.top < box.bottom
										);
									});
								})
							),
						`${lang} at ${width}px`
					)
					.toEqual([]);
			}
		});
	}

	// Text under the phone's solid bar, or under the sticky toolbar on wider screens, is hidden by it; text anywhere else
	// must stay clear of Close and of Back to top (#2968).
	const textUnderButtons = (page) =>
		page.evaluate(() => {
			const dash = document.getElementById('dash-overlay');
			const modal = dash.querySelector('.dash-modal');
			const toolbar = modal.querySelector('.report-toolbar');
			const shown = (el) => (el && !el.hidden && el.getClientRects().length ? el.getBoundingClientRect() : null);
			const buttons = {
				close: shown(document.getElementById('dash-close')),
				top: shown(document.getElementById('report-top')),
			};
			const bar = getComputedStyle(dash, '::before');
			const sticky = getComputedStyle(toolbar).position === 'sticky' ? toolbar.getBoundingClientRect().bottom : 0;
			const barBottom =
				bar.content === 'none' ? sticky : dash.classList.contains('bar-on') ? parseFloat(bar.height) : 0;
			const hits = [];
			const walker = document.createTreeWalker(modal, NodeFilter.SHOW_TEXT);
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				const el = node.parentElement;
				if (
					!node.textContent.trim() ||
					el.closest('#dash-close, #report-top') ||
					!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
				)
					continue;
				let clip = {
					left: 0,
					top: el.closest('.report-toolbar') ? 0 : barBottom,
					right: innerWidth,
					bottom: innerHeight,
				};
				for (let up = el; up && up !== modal; up = up.parentElement) {
					const style = getComputedStyle(up);
					if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
					const box = up.getBoundingClientRect();
					clip = {
						left: Math.max(clip.left, box.left),
						top: Math.max(clip.top, box.top),
						right: Math.min(clip.right, box.right),
						bottom: Math.min(clip.bottom, box.bottom),
					};
				}
				const range = document.createRange();
				range.selectNodeContents(node);
				for (const line of range.getClientRects()) {
					const seen = {
						left: Math.max(line.left, clip.left),
						top: Math.max(line.top, clip.top),
						right: Math.min(line.right, clip.right),
						bottom: Math.min(line.bottom, clip.bottom),
					};
					if (seen.right - seen.left < 1 || seen.bottom - seen.top < 1) continue;
					for (const [name, b] of Object.entries(buttons)) {
						if (b && seen.left < b.right && b.left < seen.right && seen.top < b.bottom && b.top < seen.bottom)
							hits.push(name + ': ' + node.textContent.trim().slice(0, 40));
					}
				}
			}
			return hits;
		});

	// Report finding advice (long contrast-ratio copy) must stay left of the fixed Back to top on phones (#5045).
	const adviceClearOfBackTop = (page) =>
		page.evaluate(() => {
			const fab = document.getElementById('report-top');
			const box = fab && !fab.hidden && fab.getClientRects().length ? fab.getBoundingClientRect() : null;
			if (!box) return { ready: false, hits: [] };
			const hits = [];
			for (const article of document.querySelectorAll('#report .advice article')) {
				const pad = parseFloat(getComputedStyle(article).paddingRight);
				if (pad < 50) hits.push('pad ' + pad.toFixed(1));
				const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
				for (let node = walker.nextNode(); node; node = walker.nextNode()) {
					if (!node.textContent.trim()) continue;
					const range = document.createRange();
					range.selectNodeContents(node);
					for (const line of range.getClientRects()) {
						if (line.left < box.right && box.left < line.right && line.top < box.bottom && box.top < line.bottom)
							hits.push(node.textContent.trim().slice(0, 48));
					}
				}
			}
			return { ready: true, hits };
		});

	for (const [lang, backTop] of Object.entries({
		en: 'Back to top',
		es: 'Volver arriba',
		pt: 'Voltar ao topo',
		de: 'Nach oben',
		fr: 'Retour en haut',
		it: 'Torna su',
	})) {
		test(`on a ${lang} phone no report text sits under Close or Back to top while scrolling at 320, 360 and 390px (#2968)`, async ({
			page,
		}) => {
			await page.setViewportSize({ width: 320, height: 844 });
			await openSample(page, lang === 'en' ? '/qa-review.html' : '/qa-review-' + lang + '.html');
			const dash = page.locator('#dash-overlay');
			for (const width of [320, 360, 390]) {
				await page.setViewportSize({ width, height: 844 });
				await page.evaluate(() => document.fonts.ready);
				const end = await dash.evaluate((el) => el.scrollHeight - el.clientHeight);
				for (const at of [0, 30, 120, 600, 1500, 0.25, 0.5, 0.75, end - 300, end]) {
					const top = at < 1 && at > 0 ? Math.round(end * at) : at;
					await dash.evaluate((el, y) => el.scrollTo(0, y), top);
					await expect.poll(() => textUnderButtons(page), `${lang} at ${width}px, scrolled to ${top}`).toEqual([]);
				}
				await expect(dash).toHaveClass(/\bbar-on\b/);
				const back = page.getByRole('button', { name: backTop, exact: true });
				await expect(back).toHaveAttribute('title', backTop);
				const box = await back.boundingBox();
				expect(box.width).toBeGreaterThanOrEqual(44);
				expect(box.height).toBeGreaterThanOrEqual(44);
				expect(box.x + box.width).toBeLessThanOrEqual(width);
			}
			await dash.evaluate((el) => el.scrollTo(0, 0));
			await expect(dash).not.toHaveClass(/\bbar-on\b/);
		});
	}

	test('on a 320px phone long report advice keeps right inset and stays clear of Back to top (#2968, #5045)', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 320, height: 844 });
		await openSample(page);
		const dash = page.locator('#dash-overlay');
		await dash.evaluate((el) => {
			const long =
				[...document.querySelectorAll('#report .advice article')].find((article) =>
					/(contrast|form controls have no label)/i.test(article.textContent)
				) || document.getElementById('findings');
			long.scrollIntoView({ block: 'center' });
			el.scrollBy(0, 200);
		});
		await expect(page.getByRole('button', { name: 'Back to top', exact: true })).toBeVisible();
		await page.evaluate(() => document.fonts.ready);
		await expect.poll(() => adviceClearOfBackTop(page)).toEqual({ ready: true, hits: [] });
		const longPad = await page.evaluate(() => {
			const article = [...document.querySelectorAll('#report .advice article')].find((el) =>
				/(contrast|form controls have no label)/i.test(el.textContent)
			);
			return article ? parseFloat(getComputedStyle(article).paddingRight) : 0;
		});
		expect(longPad).toBeGreaterThanOrEqual(52);
	});

	test('on wider screens Back to top is the same round icon and covers no report text at 1024 and 1440px (#2968)', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1024, height: 800 });
		await openSample(page);
		const dash = page.locator('#dash-overlay');
		for (const width of [1024, 1440]) {
			await page.setViewportSize({ width, height: 800 });
			const end = await dash.evaluate((el) => el.scrollHeight - el.clientHeight);
			for (const top of [600, 1500, Math.round(end / 3), Math.round((end * 2) / 3), end]) {
				await dash.evaluate((el, y) => el.scrollTo(0, y), top);
				await expect.poll(() => textUnderButtons(page), `${width}px, scrolled to ${top}`).toEqual([]);
			}
			await expect(dash).not.toHaveClass(/\bbar-on\b/);
			const box = await page.getByRole('button', { name: 'Back to top', exact: true }).boundingBox();
			expect(box).toMatchObject({ width: 44, height: 44 });
		}
	});

	test('on a phone the cover hostname fits its card and breaks only after a dot at 320, 360 and 390px (#2968)', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 320, height: 844 });
		await openSample(page, '/qa-review-es.html');
		for (const width of [320, 360, 390]) {
			await page.setViewportSize({ width, height: 844 });
			const cover = await page.locator('#report-cover h2').evaluate((h2) =>
				document.fonts.ready.then(() => ({
					text: h2.textContent,
					fits: h2.scrollWidth <= h2.clientWidth,
					pieces: [...h2.childNodes]
						.filter((node) => node.nodeType === 3)
						.map((node) => {
							const range = document.createRange();
							range.selectNodeContents(node);
							return range.getClientRects().length;
						}),
				}))
			);
			expect(cover.text).toBe('automationexercise.com');
			expect(cover, `${width}px`).toEqual({
				text: 'automationexercise.com',
				fits: true,
				pieces: cover.pieces.map(() => 1),
			});
		}
	});

	test('on a phone the Close bar matches the report sheet in the light and dark looks (#2968)', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await openSample(page);
		await page.locator('#dash-overlay').evaluate((el) => el.scrollTo(0, 1400));
		await expect(page.locator('#dash-overlay')).toHaveClass(/\bbar-on\b/);
		for (const dark of [false, true]) {
			await page.evaluate((on) => document.documentElement.classList.toggle('dark-mode', on), dark);
			const looks = await page.locator('#dash-overlay').evaluate((el) => {
				const bar = getComputedStyle(el, '::before');
				return {
					bar: bar.backgroundColor,
					sheet: getComputedStyle(el.querySelector('.dash-modal')).backgroundColor,
					opacity: bar.opacity,
					edge: bar.borderBottomStyle,
				};
			});
			expect(looks.bar, dark ? 'dark' : 'light').toBe(looks.sheet);
			expect(looks).toMatchObject({ opacity: '1', edge: 'solid' });
		}
	});

	test('the browser pass screenshots keep their space before they load (#2938)', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await openSample(page);
		const shots = await page.locator('#report .shots img').evaluateAll((imgs) =>
			Promise.all(
				imgs.map(async (img) => {
					const box = img.getBoundingClientRect();
					const reserved = img.getAttribute('width') / img.getAttribute('height');
					const shot = new Image();
					shot.src = img.src;
					await shot.decode();
					return {
						set: reserved > 0,
						ratio:
							Math.abs(box.width / box.height - reserved) < 0.02 &&
							Math.abs(shot.naturalWidth / shot.naturalHeight - reserved) < 0.02,
					};
				})
			)
		);
		expect(shots.length).toBe(3);
		expect(shots).toEqual(shots.map(() => ({ set: true, ratio: true })));
	});

	async function sheetOpacity(page) {
		return page.locator('#dash-overlay .dash-modal').evaluate((el) => {
			const style = getComputedStyle(el);
			const probe = document.createElement('i');
			probe.style.color = style.backgroundColor;
			document.body.appendChild(probe);
			const alpha = getComputedStyle(probe)
				.color.match(/[\d.]+/g)
				.map(Number)[3];
			probe.remove();
			return { alpha: alpha === undefined ? 1 : alpha, image: style.backgroundImage, filter: style.backdropFilter };
		});
	}

	test('on a phone the report sheet is opaque, and Close stays pinned on top (#2796)', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await openSample(page);
		await page.locator('#dash-overlay').evaluate((el) => el.scrollTo(0, 1400));
		for (const dark of [false, true]) {
			await page.evaluate((on) => document.documentElement.classList.toggle('dark-mode', on), dark);
			expect(await sheetOpacity(page)).toEqual({ alpha: 1, image: 'none', filter: 'none' });
		}
		const close = await page.locator('#dash-close').boundingBox();
		expect(close.y).toBeLessThan(30);
		expect(close.x + close.width).toBeLessThanOrEqual(390);
		await page.emulateMedia({ media: 'print' });
		expect(
			await page.locator('#dash-overlay .dash-modal').evaluate((el) => getComputedStyle(el).backgroundColor)
		).toMatch(/^(rgb\(255, 255, 255\)|color\(srgb 1 1 1( \/ [\d.]+)?\))$/);
	});

	test('on desktop the open report sheet stays opaque under the golden look (#4201)', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 900 });
		await openSample(page);
		await page.evaluate(() => document.documentElement.setAttribute('data-look', 'golden'));
		for (const dark of [false, true]) {
			await page.evaluate((on) => document.documentElement.classList.toggle('dark-mode', on), dark);
			expect(await sheetOpacity(page)).toEqual({ alpha: 1, image: 'none', filter: 'none' });
			await expect
				.poll(() =>
					page
						.locator('#dash-overlay .kpi')
						.first()
						.evaluate((el) => {
							const style = getComputedStyle(el);
							const probe = document.createElement('i');
							probe.style.color = style.backgroundColor;
							document.body.appendChild(probe);
							const alpha = getComputedStyle(probe)
								.color.match(/[\d.]+/g)
								.map(Number)[3];
							probe.remove();
							return { alpha: alpha === undefined ? 1 : alpha, filter: style.backdropFilter };
						})
				)
				.toEqual({ alpha: 1, filter: 'none' });
		}
		await page.emulateMedia({ media: 'print' });
		expect(await sheetOpacity(page)).toEqual({ alpha: 1, image: 'none', filter: 'none' });
		expect(
			await page.locator('#dash-overlay .dash-modal').evaluate((el) => getComputedStyle(el).backgroundColor)
		).toMatch(/^(rgb\(255, 255, 255\)|color\(srgb 1 1 1( \/ [\d.]+)?\))$/);
	});

	test('print lets tall findings and fix-kit cards break so section bodies stay with their titles (#5239)', async ({
		page,
	}) => {
		await openSample(page);
		await expect(page.locator('#findings .finding').first()).toBeVisible();
		await expect(page.locator('#fixkit')).toBeVisible();
		await page.emulateMedia({ media: 'print' });
		await expect(page.locator('#findings .finding').first()).toBeVisible();
		await expect(page.locator('#fixkit')).toContainText(/fix-kit|Fix kit|headers|Content-Security/i);
		const printCss = await page.evaluate(() => {
			const findings = document.getElementById('findings');
			const kit = document.getElementById('fixkit');
			const modal = document.querySelector('#dash-overlay .dash-modal');
			const styleOf = (el) => {
				const s = getComputedStyle(el);
				return { breakInside: s.breakInside || s.pageBreakInside, overflow: s.overflow };
			};
			return { findings: styleOf(findings), kit: styleOf(kit), modal: styleOf(modal) };
		});
		expect(printCss.findings.breakInside).toMatch(/auto/);
		expect(printCss.findings.overflow).toMatch(/visible/);
		expect(printCss.kit.breakInside).toMatch(/auto/);
		expect(printCss.kit.overflow).toMatch(/visible/);
		expect(printCss.modal.overflow).toMatch(/visible/);
	});

	test('print hides skip-link and shell chrome, and lightens dark panels (#5241)', async ({ page }) => {
		await openSample(page);
		await page.evaluate(() => {
			document.documentElement.classList.add('dark-mode');
			document.documentElement.setAttribute('data-look', 'golden');
		});
		await page.emulateMedia({ media: 'print' });
		await expect(page.locator('.skip-link')).toBeHidden();
		await expect(page.locator('#review-app')).toBeHidden();
		const printCss = await page.evaluate(() => {
			const alarm = document.querySelector('#alarm') || document.querySelector('.alarm');
			const peek = document.querySelector('.code-peek');
			const walk = (rules) =>
				[...(rules || [])].flatMap((rule) => {
					if (rule instanceof CSSPageRule) return [String(rule.style.margin || rule.cssText || '')];
					if (rule.cssRules) return walk(rule.cssRules);
					return [];
				});
			const pageMargins = [...document.styleSheets].flatMap((sheet) => {
				try {
					return walk(sheet.cssRules);
				} catch (e) {
					return [];
				}
			});
			return {
				alarmBg: alarm ? getComputedStyle(alarm).backgroundColor : null,
				alarmColor: alarm ? getComputedStyle(alarm).color : null,
				peekBg: peek ? getComputedStyle(peek).backgroundColor : null,
				pageMargins,
			};
		});
		if (printCss.alarmBg) expect(printCss.alarmBg).toMatch(/rgb\(\s*255,\s*255,\s*255\s*\)/);
		if (printCss.alarmColor) expect(printCss.alarmColor).toMatch(/rgb\(\s*(18,\s*24,\s*31|74,\s*85,\s*96)\s*\)/);
		if (printCss.peekBg) expect(printCss.peekBg).toMatch(/rgb\(\s*255,\s*255,\s*255\s*\)/);
		expect(printCss.pageMargins.join(' | ')).toMatch(/18mm/);
	});

	test('beforeprint drops dark-mode and look for the sheet and afterprint restores them (#5241)', async ({ page }) => {
		await openSample(page);
		await page.evaluate(() => {
			document.documentElement.classList.add('dark-mode');
			document.documentElement.setAttribute('data-look', 'golden');
			window.__printTheme = { during: null, after: null };
			window.addEventListener('beforeprint', () => {
				window.__printTheme.during = {
					dark: document.documentElement.classList.contains('dark-mode'),
					look: document.documentElement.getAttribute('data-look'),
				};
			});
			window.addEventListener('afterprint', () => {
				window.__printTheme.after = {
					dark: document.documentElement.classList.contains('dark-mode'),
					look: document.documentElement.getAttribute('data-look'),
				};
			});
		});
		await page.evaluate(() => {
			window.dispatchEvent(new Event('beforeprint'));
			window.dispatchEvent(new Event('afterprint'));
		});
		const theme = await page.evaluate(() => window.__printTheme);
		expect(theme.during).toEqual({ dark: false, look: null });
		expect(theme.after).toEqual({ dark: true, look: 'golden' });
	});

	test('a long page path cannot crush the Why or cookie columns in report tables (#4202)', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 900 });
		await openSample(page);
		const long =
			'/v3/signin/identifier?opparams=' + encodeURIComponent('https://accounts.google.com/' + 'x'.repeat(180));
		const sizes = await page.evaluate((path) => {
			const host = document.querySelector('#report') || document.body;
			const seo = document.createElement('table');
			seo.className = 'mini-table';
			seo.innerHTML =
				'<thead><tr><th>Page not indexable</th><th>Why</th></tr></thead><tbody><tr><td class="notranslate">' +
				path +
				'</td><td>noindex</td></tr></tbody>';
			host.appendChild(seo);
			const matrix = document.createElement('table');
			matrix.className = 'mini-table sec-matrix';
			matrix.innerHTML =
				'<thead><tr><th>Page</th><th>HSTS</th><th>CSP</th><th>Cookies</th></tr></thead><tbody><tr><td class="notranslate">' +
				path +
				'</td><td class="ok">✓</td><td class="no">✗</td><td>1, 1 without Secure</td></tr></tbody>';
			const wrap = document.createElement('div');
			wrap.className = 'table-scroll';
			wrap.appendChild(matrix);
			host.appendChild(wrap);
			const measure = (table) => {
				const first = table.querySelector('td');
				const last = table.querySelector('tr td:last-child');
				return {
					tableW: Math.round(table.getBoundingClientRect().width),
					firstW: Math.round(first.getBoundingClientRect().width),
					lastW: Math.round(last.getBoundingClientRect().width),
				};
			};
			return { seo: measure(seo), matrix: measure(matrix) };
		}, long);
		// Width is the crush signal; last-cell height tracks the path row once the path wraps.
		expect(sizes.seo.lastW).toBeGreaterThan(80);
		expect(sizes.seo.firstW).toBeLessThan(sizes.seo.tableW * 0.85);
		expect(sizes.matrix.lastW).toBeGreaterThan(80);
		expect(sizes.matrix.firstW).toBeLessThan(sizes.matrix.tableW * 0.5);
	});

	test('each language page labels the index and its groups in its language', async ({ page }) => {
		const copy = {
			es: ['En este informe', 'Resumen', 'De un vistazo'],
			pt: ['Neste relatório', 'Resumo', 'Visão geral'],
			de: ['In diesem Bericht', 'Zusammenfassung', 'Auf einen Blick'],
			fr: ['Dans ce rapport', 'Synthèse', 'En un coup d’œil'],
			it: ['In questo report', 'Riepilogo', 'In breve'],
		};
		for (const [lang, [label, first, glance]] of Object.entries(copy)) {
			await openSample(page, '/qa-review-' + lang + '.html');
			await expect(page.locator('#report-index-label')).toHaveText(label);
			await expect(page.locator('#report-index a').first()).toHaveText(first);
			await expect(page.locator('#report-index a', { hasText: glance })).toHaveCount(1);
			expect(await indexEntries(page)).toEqual(await shownGroups(page));
		}
	});

	test('on the Spanish and Italian pages the sample notice and the cover cases line read in that language (#2935)', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const copy = {
			es: [
				/^Informe de muestra\. Es la revisión de \S+ del \d+ de \w+ de \d{4}, .* Ciérralo /,
				'Estos casos se proponen a partir de un análisis público. Ninguno se ejecutó.',
			],
			it: [
				/^Report di esempio\. È la revisione di \S+ del \d+ \w+ \d{4}, .* Chiudilo /,
				'Questi casi sono proposti a partire da un’analisi pubblica. Nessuno è stato eseguito.',
			],
		};
		for (const [lang, [notice, statement]] of Object.entries(copy)) {
			await openSample(page, '/qa-review-' + lang + '.html');
			await expect(page.locator('#sample-note')).toHaveText(notice);
			await expect(page.locator('#report-cover')).toContainText(statement);
			await expect(page.locator('#report-cover')).not.toContainText('None of them were executed');
		}
	});

	test('on the Spanish and Italian pages the case list, signals and log of the sample read in that language (#2937)', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const copy = {
			es: [
				/^Se identificaron \d+ casos /,
				/^Las primeras palabras de cada señal /,
				'Los botones de automationexercise.com tienen un nombre accesible',
				'Abriendo la primera página.',
			],
			it: [
				/^Sono stati individuati \d+ casi /,
				/^Le prime parole di ogni segnale /,
				'I pulsanti di automationexercise.com hanno un nome accessibile',
				'Apertura della prima pagina.',
			],
		};
		for (const [lang, [note, alarm, firstCase, logLine]] of Object.entries(copy)) {
			await openSample(page, '/qa-review-' + lang + '.html');
			await expect(page.locator('#case-note')).toHaveText(note);
			await expect(page.locator('#alarm-note')).toHaveText(alarm);
			await expect(page.locator('#cases')).toContainText(firstCase);
			await expect(page.locator('#report-log')).toContainText(logLine);
			for (const english of ['cases were identified', 'A later run would', 'Buttons on automationexercise.com']) {
				await expect(page.locator('#dash-overlay')).not.toContainText(english);
			}
		}
	});

	test('a page whose sample file is missing opens the English sample (#2937)', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.route('**/assets/qa-review-sample.it.json', (route) => route.fulfill({ status: 404, body: '' }));
		await openSample(page, '/qa-review-it.html');
		await expect(page.locator('#cases')).toContainText('Buttons on automationexercise.com have an accessible name');
		await expect(page.locator('#case-note')).toHaveText(/^Sono stati individuati \d+ casi /);
	});
});

function reportCopy(lang) {
	const sandbox = { window: {}, document: { documentElement: { lang }, querySelectorAll: () => [] } };
	require('vm').runInNewContext(
		require('fs').readFileSync(require('path').join(__dirname, '../js/qa-review-report-copy.js'), 'utf8'),
		sandbox
	);
	return sandbox.window.QAReviewReportCopy;
}

test.describe('Form errors in the page language (#2837)', () => {
	const EN = reportCopy('en');
	for (const lang of ['es', 'pt', 'de', 'fr', 'it']) {
		test(`the name, page and framework errors, and the server's field errors, read in ${lang}`, async ({ page }) => {
			const rc = reportCopy(lang);
			const say = (id) => rc.word('fieldError', id);
			await prime(page);
			const store = await signedIn(page);
			await backend(page, store);
			const sent = {
				error: EN.word('fieldError', 'mailDead'),
				fields: [
					{ field: 'email', message: EN.word('fieldError', 'mailDead') },
					{ field: 'url', message: EN.word('fieldError', 'urlPrivate') },
				],
			};
			await page.route('http://127.0.0.1:8768/review', (route) => {
				const cors = {
					'access-control-allow-origin': route.request().headers().origin || '*',
					'access-control-allow-credentials': 'true',
					'access-control-allow-headers': 'content-type',
				};
				if (route.request().method() === 'OPTIONS')
					return route.fulfill({
						status: 204,
						headers: Object.assign({ 'access-control-allow-methods': 'POST' }, cors),
					});
				return route.fulfill({
					status: 400,
					contentType: 'application/json',
					headers: cors,
					body: JSON.stringify(sent),
				});
			});
			await page.goto(`/qa-review-${lang}.html`);
			await expect(page.locator('#sign-in-done')).toBeVisible();
			await page.locator('#url').fill('exa mple.com');
			await page.locator('#review-btn').click();
			await expect(page.locator('#form-status')).toHaveText(say('urlNeeded'));

			// Soft gate (#3478): Unlock validates the You step; frameworks/reason are filled for the full crawl.
			await page.locator('#name').fill('1');
			await page.locator('#url').fill('example.com');
			await softThenPaidUnlock(page, expect);
			await expect(page.locator('#name-error')).toHaveText(say('nameNeeded'));
			await expect(page.locator('#name-error')).not.toHaveText(EN.word('fieldError', 'nameNeeded'));
			await expect(page.locator('#form-status')).toHaveText(say('nameNeeded'));

			await page.locator('#name').fill('Ana');
			// Unlock closed the soft-preview dash to show the name error; soft-run again then Unlock.
			await softThenPaidUnlock(page, expect);
			await expect(page.locator('#email-error')).toHaveText(say('mailDead'));
			await expect(page.locator('#url-error')).toHaveText(say('urlPrivate'));
			await expect(page.locator('#form-status')).toHaveText(say('mailDead'));
		});
	}
});
