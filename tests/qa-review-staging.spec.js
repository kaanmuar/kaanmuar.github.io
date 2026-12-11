const { test, expect } = require('./net-guard');

test('staging intake controls appear in Pages to review', async ({ page }) => {
	await page.goto('/qa-review.html');
	await page.waitForFunction(() => window.QAReviewStagingIntake && document.getElementById('staging-mode'));
	await expect(page.locator('#staging-mode')).toBeAttached();
	await page.check('#staging-mode', { force: true });
	await expect(page.locator('#staging-panel')).toBeVisible();
	await expect(page.locator('#staging-attest')).toBeVisible();
	await expect(page.locator('input[name="stagingAuthKind"][value="basic"]')).toBeAttached();
});