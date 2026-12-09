const { test, expect } = require('./net-guard');
const fs = require('fs');
const sample = require('../assets/qa-review-sample.json');

// #4823 / #4820: scope note and chips show passive vs owner-proven active probes plus proof status when present.
const TERMS = fs
	.readFileSync(require('path').join(__dirname, '../js/qa-review.js'), 'utf8')
	.match(/TERMS_VERSION = ['"]([^'"]+)['"]/)[1];
const ID = 'bb12cd34ef56';

function reportWith(patch, findingKeys) {
	const report = JSON.parse(JSON.stringify(sample.report));
	report.id = ID;
	report.insights.findings = report.insights.findings.filter(
		(row) => !/^(sec-cors|sec-open-redirect|talk-ai-)/.test(row.key)
	);
	(findingKeys || []).forEach((key) =>
		report.insights.findings.unshift({
			key,
			area: 'Security',
			verdict: 'fail',
			severity: 'medium',
			title: key,
			evidence: key,
			fix: 'Fix it.',
		})
	);
	return Object.assign(report, patch || {});
}

async function openReport(page, report, path = '/qa-review.html') {
	await page.addInitScript((version) => {
		try {
			sessionStorage.setItem('qa-review-terms', version);
			localStorage.setItem('hasSeenReviewTour', 'true');
			localStorage.setItem('qa-review-analytics', 'necessary');
		} catch (e) {
			/* storage is optional */
		}
	}, TERMS);
	await page.route(/ipwho\.is/, (route) =>
		route.fulfill({ contentType: 'application/json', body: '{"success":false}' })
	);
	await page.route('http://127.0.0.1:8768/**', (route) => {
		const req = route.request();
		const reqPath = new URL(req.url()).pathname;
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
		if (reqPath === '/review/open') return json({ report, frameworks: sample.frameworks, paid: true });
		return json(reqPath === '/auth/providers' ? { providers: [{ id: 'email' }] } : { items: [] });
	});
	await page.goto(path + '?report=' + ID);
	await expect(page.locator('#cases .case').first()).toBeVisible();
}

test.describe('Passive vs owner-proven active probes scope note (#4823)', () => {
	test('a site-proven report with a CORS finding states the proof and the pentest disclaimer', async ({ page }) => {
		await openReport(
			page,
			reportWith(
				{
					ownerProof: {
						kind: 'site',
						how: 'dns',
						host: 'example.org',
						checked: true,
						at: '2026-06-01T12:00:00.000Z',
					},
				},
				['sec-cors']
			)
		);
		const note = page.locator('#probe-scope');
		await expect(note).toBeVisible();
		await expect(note.locator('.probe-scope-chips')).toContainText('Passive checks ran');
		await expect(note.locator('.probe-scope-chips')).toContainText('Active probes ran');
		await expect(note).toContainText('Passive checks read only public pages');
		await expect(note).toContainText('site verified for example.org');
		await expect(note.locator('.probe-scope-when')).toContainText('Proof status:');
		await expect(note.locator('.probe-scope-when')).toContainText('site verified this run (DNS TXT)');
		await expect(note).toContainText('not a penetration test');
		await expect(note).not.toContainText(/artex|guarantee/i);
	});

	test('a mailbox-only proof says CORS and redirect probes still need the site token', async ({ page }) => {
		await openReport(
			page,
			reportWith({ ownerProof: { kind: 'own', how: '', host: 'example.org', checked: false } }, ['talk-ai-leak'])
		);
		const note = page.locator('#probe-scope');
		await expect(note.locator('.probe-scope-chips')).toContainText('Active probes partial');
		await expect(note).toContainText('also need the site token');
	});

	test('a chat the run could not talk to without proof says only passive checks ran', async ({ page }) => {
		await openReport(page, reportWith({ chatTalk: { ran: false, status: 'needs-proof', turns: [], checks: [] } }));
		const note = page.locator('#probe-scope');
		await expect(note.locator('.probe-scope-chips')).toContainText('Active probes skipped');
		await expect(note).toContainText('only passive checks ran');
	});

	test('a report with no active probe finding and no proof gate shows no note', async ({ page }) => {
		await openReport(page, reportWith());
		await expect(page.locator('#probe-scope')).toHaveCount(0);
	});

	test('the Spanish page shows the note in Spanish', async ({ page }) => {
		await openReport(
			page,
			reportWith({ ownerProof: { kind: 'site', how: 'dns', host: 'example.org', checked: true } }, [
				'sec-open-redirect',
			]),
			'/qa-review-es.html'
		);
		await expect(page.locator('#probe-scope')).toContainText('No son una prueba de penetración');
	});
});
