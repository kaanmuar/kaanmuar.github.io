// Soft-gate (#3478) E2E helpers: mock POST /review/preview and Unlock after frost.
const sample = require('../assets/qa-review-sample.json');

function softPreviewPayload(overrides) {
	const extra = overrides || {};
	const report = Object.assign(
		{},
		sample.report,
		{
			id: 'softpreview01',
			softPreview: true,
			host: 'example.com',
			requestedUrl: 'https://example.com/',
		},
		extra.report || {}
	);
	return Object.assign(
		{
			type: 'done',
			report,
			frameworks: sample.frameworks || ['Playwright'],
			paid: false,
			softPreview: true,
			softLeft: 4,
			softCap: 5,
			priceUsd: 0,
		},
		extra.done || {}
	);
}

function softPreviewNdjson(overrides) {
	const done = softPreviewPayload(overrides);
	return [{ type: 'log', text: 'Soft preview.' }, done].map((line) => JSON.stringify(line)).join('\n') + '\n';
}

function fulfillSoftPreview(route, cors, overrides) {
	let asked = {};
	try {
		asked = JSON.parse(route.request().postData() || '{}');
	} catch (error) {
		asked = {};
	}
	const raw = String(asked.url || '')
		.replace(/^https?:\/\//i, '')
		.replace(/^\/+/, '');
	const host = raw.split('/')[0] || 'example.com';
	const extra = Object.assign(
		{
			report: {
				host,
				requestedUrl: raw ? 'https://' + raw.replace(/\/?$/, '/') : 'https://example.com/',
			},
		},
		overrides || {}
	);
	return route.fulfill({
		status: 200,
		contentType: 'application/x-ndjson',
		headers: cors,
		body: softPreviewNdjson(extra),
	});
}

// Soft gate: Review soft-runs; Unlock goes pay-first ($29 Starter) (#4650).
async function softThenUnlock(page, expect) {
	const unlock = page.locator('#unlock-offer #soft-unlock-btn');
	if (!(await unlock.isVisible().catch(() => false))) {
		await page.locator('#review-btn').click();
		await expect(unlock).toBeVisible({ timeout: 20000 });
	}
	await unlock.click();
	await page.waitForURL(/qa-review-pay/, { timeout: 15000 });
	await expect(page).toHaveURL(/softUnlock=1/);
	await expect(page).toHaveURL(/bundle=starter/);
}

// Soft gate → paid Unlock (#4650): soft-preview, click Unlock (writes the pending soft-unlock + paid-run
// intent, then leaves for Starter checkout), and simulate coming back from checkout: the paid flag is
// set on the pay page, and the review page reopens with the typed form restored. The app then resumes terms →
// sign-in → full crawl exactly as after real Stripe. Pass { terms: true } to accept the terms gate.
async function softThenPaidUnlock(page, expect, options) {
	const opts = Object.assign({ terms: true }, options || {});
	const unlock = page.locator('#unlock-offer #soft-unlock-btn');
	if (!(await unlock.isVisible().catch(() => false))) {
		// The mock repeats one report id; a real soft run gets a fresh one, so forget the id shown before.
		await page.evaluate(() => sessionStorage.removeItem('qa-review-shown'));
		await page.locator('#review-btn').click();
		await expect(unlock).toBeVisible({ timeout: 20000 });
	}
	// A soft preview leaves ?report=<id> in the URL; checkout returns to the bare page.
	const backUrl = new URL(page.url());
	backUrl.searchParams.delete('report');
	const back = backUrl.toString();
	await page.evaluate(() => {
		const form = {};
		document.querySelectorAll('input, select, textarea').forEach((el, i) => {
			if (el.type === 'file' || el.type === 'password') return;
			const key = el.id || (el.name ? el.name + '=' + el.value : 'i' + i);
			form[key] = el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value;
		});
		sessionStorage.setItem('soft-gate-form', JSON.stringify(form));
	});
	await unlock.click();
	await page.waitForURL(/qa-review-pay/, { timeout: 15000 });
	await page.evaluate(() => {
		const paid = JSON.parse(sessionStorage.getItem('qa-review-run-paid') || '{}');
		paid.paid = true;
		sessionStorage.setItem('qa-review-run-paid', JSON.stringify(paid));
	});
	await page.addInitScript(() => {
		document.addEventListener('DOMContentLoaded', () => {
			let form = null;
			try {
				form = JSON.parse(sessionStorage.getItem('soft-gate-form') || 'null');
				sessionStorage.removeItem('soft-gate-form');
			} catch (error) {
				form = null;
			}
			if (!form) return;
			document.querySelectorAll('input, select, textarea').forEach((el, i) => {
				const key = el.id || (el.name ? el.name + '=' + el.value : 'i' + i);
				if (!(key in form)) return;
				const box = el.type === 'checkbox' || el.type === 'radio';
				if (box ? el.checked === form[key] : el.value === form[key]) return;
				if (box) el.checked = form[key];
				else el.value = form[key];
				el.dispatchEvent(new Event('input', { bubbles: true }));
				el.dispatchEvent(new Event('change', { bubbles: true }));
			});
		});
	});
	await page.goto(back);
	if (opts.terms) {
		const gate = page.locator('#gate');
		const accept = page.locator('#accept');
		const shown = await accept
			.waitFor({ state: 'visible', timeout: 3000 })
			.then(() => true)
			.catch(() => false);
		if (shown && (await gate.isVisible().catch(() => false))) {
			await page.locator('#terms-all').check();
			await accept.click();
		}
	}
}

async function softPreviewFromHero(page, expect, url) {
	await page.locator('#stage-url').fill(url);
	await page.locator('#stage-start button[type="submit"]').click();
	await expect(page.locator('#unlock-offer #soft-unlock-btn')).toBeVisible({ timeout: 20000 });
}

module.exports = {
	softPreviewPayload,
	softPreviewNdjson,
	fulfillSoftPreview,
	softThenUnlock,
	softThenPaidUnlock,
	softPreviewFromHero,
};
