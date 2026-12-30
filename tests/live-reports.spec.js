const { test, expect } = require('./net-guard');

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
}

function watchCsp(page) {
	const violations = [];
	page.on('console', (msg) => {
		if (/Content Security Policy|Refused to/i.test(msg.text())) violations.push(msg.text());
	});
	page.on('pageerror', (err) => violations.push('pageerror ' + err.message));
	return violations;
}

test.describe('Live reports', () => {
	test('cards show a site favicon image, with letter monogram only as fallback (#5221)', async ({ page }) => {
		await prime(page);
		await page.goto('/qa-review.html#live-reports');
		const cards = page.locator('#live-reports .live-card.is-active');
		await expect(cards.first()).toBeVisible();
		await expect(page.locator('#live-reports .live-card.is-active .lc-mono').first()).toBeVisible();
		const imgs = page.locator('#live-reports .live-card:not(.is-far) img.lc-mono');
		await expect.poll(async () => imgs.count()).toBeGreaterThan(0);
		const src = await imgs.first().getAttribute('src');
		expect(src).toMatch(/^https:\/\//);
	});

	test('the ring renders, rotates, and stays inside the viewport', async ({ page }) => {
		const violations = watchCsp(page);
		await prime(page);
		await page.goto('/qa-review.html');
		const cards = page.locator('#live-reports .live-card');
		await expect(page.locator('#live-reports .live-card.is-active')).toBeVisible();
		expect(await cards.count()).toBeGreaterThan(0);
		expect(await cards.count()).toBeLessThan(40);
		const count = page.locator('.live-count');
		await expect(count).toContainText(/^\d+ \/ \d+/);
		expect(Number((await count.textContent()).split('/')[1])).toBeGreaterThanOrEqual(10);
		// The ring turns by itself every few seconds; a slow runner saw it turn between two steps.
		await page.locator('.live-play').click();
		await expect(page.locator('.live-play')).toHaveAttribute('aria-label', 'Play rotation');
		const start = Number((await count.textContent()).split('/')[0]);
		await page.locator('.live-next').click();
		await expect(count).toContainText(new RegExp(`^${start + 1} /`));
		await page.locator('.live-stage').focus();
		await page.keyboard.press('ArrowRight');
		await expect(count).toContainText(new RegExp(`^${start + 2} /`));
		await page.locator('.live-prev').click();
		await expect(count).toContainText(new RegExp(`^${start + 1} /`));
		await expect(page.locator('.live-card.is-active')).toHaveCount(1);
		await expect(page.locator('.live-status')).toContainText(/out of 100/);
		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
		expect(overflow).toBeLessThanOrEqual(0);
		expect(violations).toEqual([]);
	});

	test('filters narrow the ring by scope and country', async ({ page }) => {
		await prime(page);
		await page.goto('/qa-review.html');
		await expect(page.locator('.live-card').first()).toBeAttached();
		const total = Number((await page.locator('.live-count').textContent()).split('/')[1]);
		await page.locator('.live-chips button[data-g="scope"][data-v="local"]').click();
		await expect(page.locator('.live-chips button[data-g="scope"][data-v="local"]')).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		const local = page.locator('.live-card:not([hidden])');
		const localCount = Number((await page.locator('.live-count').textContent()).split('/')[1]);
		expect(localCount).toBeGreaterThan(0);
		expect(localCount).toBeLessThan(total);
		expect(await local.count()).toBeGreaterThan(0);
		for (const scope of await local.locator('.lc-scope').allTextContents())
			expect(scope.trim().toLowerCase()).toBe('local');
		const scopes = await page
			.locator('.live-chips button[data-g="scope"]')
			.evaluateAll((els) => els.map((el) => el.dataset.v));
		expect(scopes).toEqual(['', 'worldwide', 'national', 'regional', 'local']);
		await page.locator('.live-chips button[data-g="scope"][data-v="regional"]').click();
		const regional = page.locator('.live-card:not([hidden])');
		expect(await regional.count()).toBeGreaterThan(0);
		for (const scope of await regional.locator('.lc-scope').allTextContents())
			expect(scope.trim().toLowerCase()).toBe('regional');
		await expect(page.locator('.live-card.is-active')).toHaveCount(1);
		await page.locator('.live-chips button[data-g="scope"][data-v=""]').click();
		await page.locator('.live-chips button[data-g="country"][data-v="GB"]').click();
		const gb = Number((await page.locator('.live-count').textContent()).split('/')[1]);
		expect(gb).toBeGreaterThan(0);
		expect(gb).toBeLessThan(total);
		await expect(page.locator('.live-count')).toContainText('/ ' + gb);
		expect(await page.locator('.live-card:not([hidden])').count()).toBeGreaterThan(0);
	});

	test('a deep link opens one report, view and share only', async ({ page }) => {
		const violations = watchCsp(page);
		await prime(page);
		await page.goto('/qa-review.html?live=bbc');
		const viewer = page.locator('#live-viewer');
		await expect(viewer).toBeVisible();
		await expect(viewer.locator('#lv-name')).toHaveText('BBC');
		await expect(viewer.locator('.lv-fix li').first()).toBeVisible();
		await expect(viewer.locator('.lv-fair')).toContainText('A starting point, not a verdict.');
		await expect(viewer.locator('.lv-taggroups .lchip').first()).toBeVisible();
		await expect(viewer.locator('[data-act="net"]')).toHaveCount(5);
		await expect(viewer.locator('[data-act="copy"]')).toBeVisible();
		await expect(viewer.locator('button, a').filter({ hasText: /download|export|print|pdf|json/i })).toHaveCount(0);
		await expect(viewer.locator('a[href$=".json"], a[download]')).toHaveCount(0);
		const mark = await viewer.locator('.lv-mark').evaluate((el) => getComputedStyle(el).backgroundImage);
		expect(mark).toContain('data:image/svg+xml');
		expect(await viewer.evaluate((el) => getComputedStyle(el).userSelect)).toBe('none');
		await page.evaluate(() => {
			window.open = (url) => {
				window.__shared = url;
				return null;
			};
		});
		await viewer.locator('[data-net="linkedin"]').click();
		const opened = await page.evaluate(() => window.__shared);
		expect(opened).toMatch(/^https:\/\/www\.linkedin\.com\//);
		const shared = decodeURIComponent(opened);
		expect(shared).toContain('live=bbc');
		expect(shared).toContain('utm_source=linkedin');
		expect(shared).toContain('utm_medium=share');
		expect(shared).toContain('utm_campaign=live-reports');
		expect(shared).toContain('utm_content=bbc');
		await page.keyboard.press('Escape');
		await expect(viewer).toBeHidden();
		expect(page.url()).not.toContain('live=');
		expect(violations).toEqual([]);
	});

	test('a report opened from the social hub leads back to the hub', async ({ page }) => {
		await prime(page);
		await page.goto('/qa-review-social.html');
		const open = page.locator('.post [data-act="report"]').first();
		await expect(open).toHaveAttribute('href', /from=social/);
		await open.click();
		const viewer = page.locator('#live-viewer');
		await expect(viewer.locator('.lv-fix li').first()).toBeVisible();
		const back = viewer.locator('[data-act="hub"]');
		await expect(back).toHaveText('Back to Social');
		await expect(back).toHaveAttribute('href', 'qa-review-social.html');
		await back.click();
		await expect(page).toHaveURL(/\/qa-review-social\.html$/);

		await page.goto('/qa-review-es.html?live=govuk&from=social');
		await expect(page.locator('#live-viewer [data-act="hub"]')).toHaveText('Volver a Social');
		await page.keyboard.press('Escape');
		await expect(page).toHaveURL(/\/qa-review-social-es\.html$/);

		await page.goto('/qa-review.html?live=govuk');
		await expect(page.locator('#live-viewer .lv-fix li').first()).toBeVisible();
		await expect(page.locator('#live-viewer [data-act="hub"]')).toHaveCount(0);
	});

	test('printing shows a message instead of the report', async ({ page }) => {
		await prime(page);
		await page.goto('/qa-review.html?live=govuk');
		await expect(page.locator('#live-viewer .lv-fix li').first()).toBeVisible();
		const prevented = await page.evaluate(() => {
			const event = new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true, cancelable: true });
			document.body.dispatchEvent(event);
			return event.defaultPrevented;
		});
		expect(prevented).toBe(true);
		await page.emulateMedia({ media: 'print' });
		await expect(page.locator('.lv-print-note')).toBeVisible();
		await expect(page.locator('.lv-print-note')).toContainText('view-only');
		await expect(page.locator('#live-viewer')).toBeHidden();
		await expect(page.locator('#review-app')).toBeHidden();
	});

	test('the ring opens reports before the disclaimers are accepted', async ({ page }) => {
		await prime(page, { terms: false });
		await page.goto('/qa-review.html');
		await expect(page.locator('#gate')).toBeHidden();
		await page.locator('.live-card.is-active .lc-open').click();
		await expect(page.locator('#live-viewer')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.locator('#live-viewer')).toBeHidden();
		await expect(page.locator('#gate')).toBeHidden();
	});

	test('a #live-reports link lands on the ring with no gate', async ({ page }) => {
		await prime(page, { terms: false });
		await page.goto('/qa-review.html#live-reports');
		await expect(page.locator('.live-card.is-active')).toBeInViewport();
		await expect(page.locator('#gate')).toBeHidden();
	});

	test('the Spanish page translates the controls', async ({ page }) => {
		await prime(page);
		await page.goto('/qa-review-es.html');
		await expect(page.locator('#live-title')).toContainText('Sitios reales');
		await expect(page.locator('.live-flabel').first()).toHaveText('Sector');
		await expect(page.locator('.live-next')).toHaveAttribute('aria-label', 'Informe siguiente');
	});

	test('public files carry no private fields and stay out of the sitemap', async ({ request }) => {
		const res = await request.get('/assets/live-reports/index.json');
		expect(res.ok()).toBeTruthy();
		const index = await res.json();
		expect(index.reports.length).toBeGreaterThanOrEqual(10);
		const one = await (await request.get('/assets/live-reports/' + index.reports[0].id + '.json')).text();
		for (const body of [JSON.stringify(index), one]) {
			expect(body).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
			expect(body).not.toMatch(/"(signature|agent|log|observed|caseVerdicts|aiView|graph)"/);
		}
		const sitemap = await (await request.get('/sitemap.xml')).text();
		expect(sitemap).not.toContain('live-reports');
	});
});

test.describe('Live reports on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

	test('filters are four dropdowns and nothing scrolls sideways', async ({ page }) => {
		const violations = watchCsp(page);
		await prime(page);
		await page.goto('/qa-review.html');
		await expect(page.locator('.live-card').first()).toBeAttached();
		const selects = page.locator('#live-reports .live-fselect');
		await expect(selects).toHaveCount(4);
		for (const select of await selects.all()) await expect(select).toBeVisible();
		await expect(page.locator('#live-reports .live-chips').first()).toBeHidden();
		const wide = await page.evaluate(() =>
			[...document.querySelectorAll('#live-reports .live-side *')]
				.filter(
					(el) => el.offsetParent && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible'
				)
				.map((el) => el.className)
		);
		expect(wide).toEqual([]);
		const filters = await page.locator('#live-filters').boundingBox();
		expect(filters.height).toBeLessThan(200);
		expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

		const total = Number((await page.locator('.live-count').textContent()).split('/')[1]);
		await page.locator('#live-f-scope').selectOption('local');
		await expect(page.locator('#live-f-scope')).toHaveValue('local');
		const local = Number((await page.locator('.live-count').textContent()).split('/')[1]);
		expect(local).toBeGreaterThan(0);
		expect(local).toBeLessThan(total);
		await expect(page.locator('.live-count')).toContainText('/ ' + local);
		await expect(page.locator('#live-f-scope')).toBeFocused();
		await page.locator('#live-f-scope').selectOption('');
		await expect(page.locator('.live-count')).toContainText('/ ' + total);
		expect(violations).toEqual([]);
	});
});

test.describe('Live reports in Spanish', () => {
	async function primeEs(page) {
		await page.route(/translate\.(google|googleapis)\.com/, (route) => route.abort());
		await page.addInitScript((version) => {
			try {
				sessionStorage.setItem('qa-review-terms', version);
				localStorage.setItem('hasSeenReviewTour', 'true');
				localStorage.setItem('qa-review-analytics', 'necessary');
				localStorage.setItem('site-translate', 'picked');
			} catch (e) {
				/* storage is optional */
			}
		}, TERMS);
	}

	test('the copy says what to open and analyzes instead of reading', async ({ page }) => {
		await primeEs(page);
		await page.goto('/qa-review-es.html');
		await expect(page.locator('.live-card').first()).toBeAttached();
		await expect(page.locator('#live-title')).toHaveText(
			/Sitios reales\. Análisis reales\.\s*Abre el informe que quieras\./
		);
		const lede = page.locator('[data-live-lede]');
		await expect(lede).toContainText('analizados con la misma revisión que cualquiera puede ejecutar');
		await expect(lede).toContainText('Recorre el carrusel');
		await expect(lede).not.toContainText(/leídos|Gira el anillo|correr/);
		await expect(page.locator('#live-reports')).not.toContainText(/Lecturas|Leído|anillo|Cabeceras/);
		await expect(page.locator('.lc-foot span').first()).toContainText('Analizado el');
		await expect(page.locator('.lc-areas span').filter({ hasText: 'Velocidad' }).first()).toBeAttached();
	});

	test('a report shows native labels and tags', async ({ page }) => {
		await primeEs(page);
		await page.goto('/qa-review-es.html?live=govuk');
		const viewer = page.locator('#live-viewer');
		await expect(viewer.locator('.lv-fix li').first()).toBeVisible();
		await expect(viewer.locator('.lv-brand-text')).toHaveText('QA-lab · Informe en vivo');
		await expect(viewer.locator('.lv-ring small')).toHaveText('Nota A');
		await expect(viewer.locator('.lv-area small').first()).toContainText(/fallan · \d+ en riesgo · \d+ pasan/);
		await expect(viewer.locator('.lv-fair')).toContainText('Un análisis automático de páginas públicas');
		await expect(viewer).toContainText('Bots de respuesta permitidos');
		await expect(viewer).toContainText('#1 en Gobierno');
		await expect(viewer).not.toContainText(/Answer bots|75th pct|GRADE |proposed cases ·|Live report|Training bots/);
	});

	test('findings that carry messages read in the page language, with the effort word (#1386)', async ({ page }) => {
		await primeEs(page);
		const card = JSON.parse(
			require('fs').readFileSync(require('path').join(__dirname, '../assets/live-reports/govuk.json'), 'utf8')
		);
		card.fix[0].msg = {
			title: { id: 'seo-canonical-missing.title', vars: { n: 19 } },
			evidence: {
				id: 'seo-canonical-missing.evidence',
				vars: { list: { items: ['/help/cookies', '/browse'], more: 17 } },
			},
			fix: { id: 'seo-canonical-missing.fix', vars: {} },
		};
		card.works[0].msg = { title: { id: 'no-such-line', vars: {} } };
		await page.route('**/assets/live-reports/govuk.json*', (route) =>
			route.fulfill({ contentType: 'application/json', body: JSON.stringify(card) })
		);
		await page.goto('/qa-review-es.html?live=govuk');
		const first = page.locator('#live-viewer .lv-fix li').first();
		await expect(first.locator('strong')).toContainText('19 páginas no tienen enlace canonical');
		await expect(first).toContainText('/help/cookies, /browse y 17 más.');
		await expect(first.locator('.fix small')).toHaveText('· minutos');
		await expect(first).not.toContainText(/have no canonical|Without it|· minutes/);
		await expect(page.locator('#live-viewer .lv-works li').first()).toContainText(card.works[0].title);
	});

	test('curated headings replace machine-translation guesses', async ({ page }) => {
		await primeEs(page);
		await page.goto('/qa-review-es.html');
		const heading = page
			.locator('#review-app summary h2')
			.filter({ hasText: /revisión/ })
			.first();
		await expect(heading).toHaveText('¿Qué es una revisión?');
		await expect(heading).toHaveAttribute('translate', 'no');
		await expect(page.locator('.brand span').first()).toHaveAttribute('translate', 'no');
	});
});
