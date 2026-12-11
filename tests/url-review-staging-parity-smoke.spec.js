const { test, expect } = require('./net-guard');

/** Static smoke: agency outcome brief shell is served on every deploy host tree (#5073). */
test.describe('staging parity static smoke', () => {
	test('agency outcome brief HTML is reachable', async ({ request }) => {
		const res = await request.get('/agency-outcome-brief.html');
		expect(res.status()).toBe(200);
		const html = await res.text();
		expect(html).toMatch(/agency-outcome-brief\.js/);
	});
});