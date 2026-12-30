const { test, expect } = require('./net-guard');
const fs = require('fs');
const path = require('path');
const auth = require('../functions/url-review-auth');
const sample = require('../assets/qa-review-sample.json');
const { fulfillSoftPreview, softThenUnlock, softThenPaidUnlock } = require('./soft-gate');

const TERMS = fs
	.readFileSync(path.join(__dirname, '../js/qa-review.js'), 'utf8')
	.match(/TERMS_VERSION = ['"]([^'"]+)['"]/)[1];
const ANA = 'a'.repeat(64);
const ID = 'pr12ce34ab56';
// #5301 standing gate flags (same shape as POST /standing).
const GATES_FIRST = { includedPages: 20, includedDepth: 2, lockAboveIncluded: true, lockAllScope: false };
const GATES_RETURN = { includedPages: 20, includedDepth: 2, lockAboveIncluded: false, lockAllScope: true };
const GATES_OPEN = { includedPages: 20, includedDepth: 2, lockAboveIncluded: false, lockAllScope: false };
const RETURNING = { billing: 'run', free: false, percent: 10, ...GATES_RETURN };
const FIRST = { billing: 'scope', free: false, percent: 0, ...GATES_FIRST };
// Returning with scope unlocked (pass / credit) — used when a test must change pages or depth.
const RETURNING_OPEN = { billing: 'run', free: false, percent: 10, ...GATES_OPEN };

// The server is mocked: /standing says how this browser is billed and /checkout/quote prices the run.
async function open(page, { standing, quote, review, query = '', file = '/qa-review.html', skipTerms = false } = {}) {
	const store = auth.memoryStore();
	const started = await auth.startEmail(store, { email: 'ana@example.com', deviceKey: ANA, ip: '1.1.1.1' });
	const signed = await auth.finishEmail(store, { id: started.id, code: started.code, deviceKey: ANA });
	await page.addInitScript(
		({ version, session, skipTerms: noTerms }) => {
			try {
				if (!noTerms) sessionStorage.setItem('qa-review-terms', version);
				else sessionStorage.removeItem('qa-review-terms');
				localStorage.setItem('hasSeenReviewTour', 'true');
				localStorage.setItem('qa-review-analytics', 'necessary');
				localStorage.setItem(
					'qa-review-session',
					JSON.stringify({ session, email: 'ana@example.com', provider: 'email' })
				);
				localStorage.setItem('qa-review-device-key', JSON.stringify('a'.repeat(64)));
			} catch (e) {
				/* storage is optional */
			}
		},
		{ version: TERMS, session: signed.session, skipTerms }
	);
	const seen = { runs: [], quotes: [], standing: 0 };
	await page.route(/ipwho\.is/, (route) =>
		route.fulfill({ contentType: 'application/json', body: '{"success":false}' })
	);
	await page.route('**/qa-review-pay.html**', (route) =>
		route.fulfill({ contentType: 'text/html', body: '<p>pay</p>' })
	);
	await page.route('http://127.0.0.1:8768/**', async (route) => {
		const req = route.request();
		const url = new URL(req.url());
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
		if (url.pathname === '/auth/session') {
			const checked = await auth.checkSession(store, Object.assign({}, body, { deviceKey: ANA }));
			return json(checked.ok ? 200 : checked.status, checked);
		}
		if (url.pathname === '/standing') {
			seen.standing += 1;
			return json(200, standing);
		}
		if (url.pathname === '/checkout/quote') {
			seen.quotes.push(Object.fromEntries(url.searchParams));
			return json(200, quote);
		}
		if (url.pathname === '/review/open')
			return json(200, {
				report: Object.assign({}, sample.report, { id: ID }),
				frameworks: sample.frameworks,
				paid: true,
			});
		if (url.pathname === '/review/preview') return fulfillSoftPreview(route, cors);
		if (url.pathname === '/review') {
			seen.runs.push(body);
			return review ? review(body, json) : json(400, { error: 'No run in this test.' });
		}
		return json(200, url.pathname === '/auth/providers' ? { providers: [{ id: 'email' }] } : { items: [] });
	});
	await page.goto(file + query);
	await expect.poll(() => seen.standing).toBe(1);
	return seen;
}

// Leaves only these frameworks ticked, in page order.
async function keepFrameworks(page, names) {
	await page.evaluate((keep) => {
		document.querySelectorAll('#fw-picker input[name="fw"]').forEach((box) => {
			box.checked = keep.includes(box.value);
			box.dispatchEvent(new Event('change', { bubbles: true }));
		});
	}, names);
}

async function fillRequest(page) {
	await page.evaluate(() => {
		document.getElementById('name').value = 'Ana Pérez';
		document.getElementById('email').value = 'ana@example.com';
		document.querySelector('select[name="reasonCode"]').value = 'teaching';
		document.getElementById('url').value = 'example.com';
	});
}

const tag = (page, name, value) =>
	name === 'fw'
		? page.locator(`#fw-picker label:has(input[value="${value}"]) .price-tag [aria-hidden="true"]`)
		: page.locator(`#${name === 'pages' ? 'page-picker' : 'depth-picker'} .price-tag [aria-hidden="true"]`);

async function pickScope(page, name, value) {
	await page.locator(`#${name === 'pages' ? 'page-picker' : 'depth-picker'} select`).selectOption(String(value));
}

test.describe('Price tags on the review form', () => {
	test('a returning unpaid browser tags frameworks and locks every scope choice (#5301)', async ({ page }) => {
		await open(page, { standing: RETURNING });
		await expect(page.locator('#fw-picker .price-tag')).toHaveCount(
			await page.locator('#fw-picker input[name="fw"]:checked').count()
		);
		await keepFrameworks(page, ['Cypress', 'Jest', 'Playwright']);
		await expect(page.locator('#fw-picker .price-tag')).toHaveCount(3);
		await expect(tag(page, 'fw', 'Playwright')).toHaveText('+$19');
		await expect(tag(page, 'fw', 'Cypress')).toHaveText('+$5');
		await expect(tag(page, 'fw', 'Jest')).toHaveText('+$5');
		await expect(page.locator('#fw-picker label:has(input[value="Selenium"]) .price-tag')).toHaveCount(0);
		await page.locator('#req-cases > summary').click();
		await page.locator('#fw-dd-toggle').click();
		await expect(page.getByRole('checkbox', { name: /Cypress.*adds 5 US dollars/ })).toBeChecked();
		await expect(page.locator('#scope-pages')).toBeDisabled();
		await expect(page.locator('#scope-depth')).toBeDisabled();
		await expect(page.locator('#page-picker .price-tag, #depth-picker .price-tag')).toHaveCount(0);
	});

	test('an unlocked returning browser tags the wider or deeper scope it picks', async ({ page }) => {
		await open(page, { standing: RETURNING_OPEN });
		await expect(page.locator('#page-picker .price-tag, #depth-picker .price-tag')).toHaveCount(0);
		await pickScope(page, 'pages', 60);
		await pickScope(page, 'depth', 4);
		await expect(tag(page, 'pages', '60')).toHaveText('+$9');
		await expect(tag(page, 'depth', '4')).toHaveText('+$7');
		await expect(page.locator('#page-picker .price-tag')).toHaveCount(1);
		await pickScope(page, 'pages', 20);
		await expect(page.locator('#page-picker .price-tag')).toHaveCount(0);
	});

	test('a first unpaid run keeps pages and depth at 20×2 and tags none of the frameworks (#5301)', async ({ page }) => {
		await open(page, { standing: FIRST });
		await expect(page.locator('#scope-pages option[value="20"]')).toBeEnabled();
		await expect(page.locator('#scope-pages option[value="40"]')).toBeDisabled();
		await expect(page.locator('#scope-depth option[value="2"]')).toBeEnabled();
		await expect(page.locator('#scope-depth option[value="3"]')).toBeDisabled();
		await expect(page.locator('#fw-picker .price-tag')).toHaveCount(0);
	});

	test('accepting terms re-enables scope selects for a first unpaid run (#5315)', async ({ page }) => {
		// At a sixth of the CPU this takes about 35 s, 21 of them opening the page, so a busy runner passes the 45 s limit.
		test.slow();
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await open(page, { standing: FIRST, skipTerms: true });
		await expect.poll(async () => page.locator('#scope-pages').isDisabled()).toBe(true);
		await expect.poll(async () => page.locator('#scope-depth').isDisabled()).toBe(true);
		await page.evaluate(() => window.ReviewTerms.ensure(() => {}));
		await expect(page.locator('#gate')).toBeVisible();
		await page.locator('#terms-all').check();
		await page.locator('#accept').click();
		await expect(page.locator('#gate')).toBeHidden();
		await expect.poll(async () => page.locator('#scope-pages').isEnabled()).toBe(true);
		await expect.poll(async () => page.locator('#scope-depth').isEnabled()).toBe(true);
		await expect(page.locator('#scope-pages option[value="40"]')).toBeDisabled();
	});

	test('a free account sees no tag at all', async ({ page }) => {
		await open(page, { standing: { billing: 'run', free: true, percent: 0, ...GATES_OPEN } });
		await pickScope(page, 'pages', 100);
		await expect(page.locator('#review-form .price-tag')).toHaveCount(0);
	});
});

test.describe('The total before a paid run', () => {
	const quote = {
		usd: 26.1,
		listUsd: 29,
		percent: 10,
		discountSource: 'return',
		billing: 'run',
		count: 3,
		frameworks: ['Playwright', 'Cypress', 'Jest'],
		tools: [],
		pages: 20,
		depth: 2,
		pageUsd: 0,
		depthUsd: 0,
		discount: [
			{ name: 'Playwright', n: 1, usd: 19 },
			{ name: 'Cypress', n: 2, usd: 5 },
			{ name: 'Jest', n: 3, usd: 5 },
		],
	};

	test('Unlock opens Starter $29 pay page before OAuth (buy-click #4650)', async ({ page }) => {
		const seen = await open(page, { standing: RETURNING, quote });
		await fillRequest(page);
		await page.locator('#review-btn').click();
		await expect(page.locator('#soft-unlock-btn')).toBeVisible();
		await expect(page.locator('#soft-unlock-btn')).toContainText('$29');
		await softThenUnlock(page, expect);
		const asked = new URL(page.url()).searchParams;
		expect(asked.get('purpose')).toBe('new-run');
		expect(asked.get('bundle')).toBe('starter');
		expect(asked.get('softUnlock')).toBe('1');
		expect(asked.get('frameworks')).toContain('Playwright');
		expect(seen.runs).toHaveLength(0);
		const pending = await page.evaluate(() => sessionStorage.getItem('qa-review-soft-unlock'));
		expect(pending).toBeTruthy();
	});

	test('Unlock always routes through Starter checkout even for a first-scope standing', async ({ page }) => {
		const seen = await open(page, { standing: FIRST, quote });
		await fillRequest(page);
		await softThenUnlock(page, expect);
		await expect(page).toHaveURL(/bundle=starter/);
		await expect(page).toHaveURL(/softUnlock=1/);
		expect(seen.runs).toHaveLength(0);
	});
});

test.describe('Comparisons at 9 USD per competitor', () => {
	test('each typed competitor shows +$9, and Compare shows n × $9 before anything starts', async ({ page }) => {
		const seen = await open(page, {
			standing: RETURNING,
			quote: {
				usd: 18,
				billing: 'compare',
				competitors: 2,
				eachUsd: 9,
				frameworks: sample.frameworks,
				tools: [],
				pages: 20,
				depth: 2,
			},
			query: '?report=' + ID,
		});
		const ask = page.locator('#compare-ask');
		await expect(ask).toBeVisible({ timeout: 20000 });
		await expect(ask.locator('.price-tag')).toHaveCount(0);
		await ask.locator('#compare-url').fill('one.example');
		await ask.locator('#compare-add').click();
		await ask.locator('#compare-url-2').fill('two.example');
		await expect(ask.locator('.price-tag [aria-hidden="true"]')).toHaveText(['+$9', '+$9']);
		await expect(ask.locator('#compare-url-2')).toHaveAccessibleDescription('this competitor adds 9 US dollars');
		await page.evaluate(() => {
			document.getElementById('name').value = 'Ana Pérez';
		});
		await ask.locator('#compare-go').click();
		const box = page.locator('#run-total');
		await expect(box).toBeVisible();
		await expect(box.locator('#run-total-title')).toHaveText('The total for this comparison');
		await expect(box.locator('#run-total-lines li')).toHaveText([
			'Competitor: one.example$9',
			'Competitor: two.example$9',
			'Total$18',
			'To pay$18',
		]);
		await expect(box.locator('#run-total-saved')).toHaveText('Saved in Your reviews for 12 months.');
		expect(seen.quotes[0]).toMatchObject({ compareWith: ID, competitors: '2' });
		await page.locator('#run-total-cancel').click();
		await expect(box).toBeHidden();
		expect(seen.runs).toHaveLength(0);
	});
});

test.describe('The static price list is gone', () => {
	test('no review page carries the Prices section', async ({ page }) => {
		for (const lang of ['', '-es', '-pt', '-de', '-fr', '-it']) {
			const html = fs.readFileSync(path.join(__dirname, '../qa-review' + lang + '.html'), 'utf8');
			expect(html, 'qa-review' + lang + '.html').not.toContain('id="prices"');
		}
		await open(page, { standing: RETURNING });
		await expect(page.locator('#prices')).toHaveCount(0);
		await expect(page.locator('#service-facts')).toHaveCount(1);
	});

	test('on the Spanish page soft Unlock opens Starter checkout with Spanish tags still labeled', async ({ page }) => {
		const quote = {
			usd: 21.6,
			listUsd: 24,
			percent: 10,
			discountSource: 'return',
			billing: 'run',
			count: 2,
			frameworks: ['Playwright', 'Cypress'],
			tools: [],
			pages: 20,
			depth: 2,
			pageUsd: 0,
			depthUsd: 0,
			discount: [
				{ name: 'Playwright', n: 1, usd: 19 },
				{ name: 'Cypress', n: 2, usd: 5 },
			],
		};
		await open(page, { standing: RETURNING, quote, file: '/qa-review-es.html' });
		await keepFrameworks(page, ['Playwright', 'Cypress']);
		await page.locator('#req-cases > summary').click();
		await page.locator('#fw-dd-toggle').click();
		await expect(page.getByRole('checkbox', { name: /Cypress.*suma 5 dólares estadounidenses/ })).toBeChecked();
		await fillRequest(page);
		// Buy-click (#4650): Unlock skips the old Spanish #run-total sheet and opens Starter pay.
		await softThenUnlock(page, expect);
		await expect(page).toHaveURL(/qa-review-pay/);
		await expect(page).toHaveURL(/bundle=starter/);
		await expect(page).toHaveURL(/softUnlock=1/);
	});
});
