const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const core = require('../../functions/url-review-core');

test('webSearchOrNull routes Brave GET through outboundFetch (manual redirects)', async (t) => {
	const original = global.fetch;
	t.after(() => {
		global.fetch = original;
	});
	global.fetch = async (url, init) => {
		assert.match(String(url), /api\.search\.brave\.com/);
		assert.equal(init && init.redirect, 'manual');
		const payload = JSON.stringify({ web: { results: [] } });
		return {
			ok: true,
			status: 200,
			headers: { get: (name) => (String(name).toLowerCase() === 'content-type' ? 'application/json' : null) },
			text: async () => payload,
			json: async () => JSON.parse(payload),
		};
	};
	assert.deepEqual(await core.webSearchOrNull('q', { BRAVE_SEARCH_KEY: 'k' }), []);
});

test('webSearchOrNull routes Tavily POST through outboundFetch (manual redirects)', async (t) => {
	const original = global.fetch;
	t.after(() => {
		global.fetch = original;
	});
	global.fetch = async (url, init) => {
		assert.match(String(url), /api\.tavily\.com/);
		assert.equal((init && init.method) || 'GET', 'POST');
		assert.equal(init && init.redirect, 'manual');
		return {
			ok: true,
			status: 200,
			json: async () => ({ results: [] }),
		};
	};
	assert.deepEqual(await core.webSearchOrNull('q', { TAVILY_API_KEY: 't' }), []);
});

test('GSC and CDP modules do not call raw fetch on untrusted URLs (#5114)', () => {
	for (const file of ['url-review-gsc-fetch.js', 'url-review-axtree-cdp.js']) {
		const src = fs.readFileSync(path.join(__dirname, '../../functions', file), 'utf8');
		assert.doesNotMatch(src, /\bfetch\s*\(/, file + ' should use googleapis/CDP, not fetch()');
	}
});