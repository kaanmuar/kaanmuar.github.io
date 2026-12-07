/**
 * Owner-verified CORS and open-redirect probes (#4779): which requests are sent, which answers are flagged,
 * every probe audited, nothing sent without an audit, and the findings stay out of Live Reports.
 *
 *   npm run test:review
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const probes = require('../../functions/url-review-cors-redirect');
const audit = require('../../functions/url-review-verify-audit');
const publish = require('../../functions/url-review-publish');
const { english } = require('../../functions/url-review-findings-en');
const { COPY } = require('../../js/qa-review-findings-copy');
const core = require('../../functions/url-review-core');
const ownerProofs = require('../../functions/url-review-owner-proof');

const ORIGIN = 'https://shop.example.com';
const PROBE = probes.PROBE_ORIGIN;

test('CORS: flags an echoed origin, or * / null with credentials, and nothing else', () => {
	const v = probes.corsVerdict;
	assert.equal(v({ 'access-control-allow-origin': PROBE }), 'reflect');
	assert.equal(v({ 'access-control-allow-origin': 'HTTPS://CORS-PROBE.EXAMPLE ' }), 'reflect');
	assert.equal(
		v({ 'access-control-allow-origin': PROBE, 'access-control-allow-credentials': 'true' }),
		'reflect-credentials'
	);
	assert.equal(
		v({ 'access-control-allow-origin': '*', 'access-control-allow-credentials': 'true' }),
		'wildcard-credentials'
	);
	assert.equal(
		v({ 'access-control-allow-origin': 'null', 'access-control-allow-credentials': 'True' }),
		'null-credentials'
	);
	assert.equal(v({ 'access-control-allow-origin': '*' }), '');
	assert.equal(v({ 'access-control-allow-origin': 'null' }), '');
	assert.equal(v({ 'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true' }), '');
	assert.equal(v({ 'access-control-allow-origin': PROBE + '.evil.com' }), '');
	assert.equal(v({}), '');
	assert.equal(v(null), '');
});

test('open redirect: only a 3xx whose Location host is exactly redirect-probe.example', () => {
	const url = ORIGIN + '/login?next=' + encodeURIComponent(probes.REDIRECT_TARGET);
	const v = (status, location) => probes.redirectVerdict(status, location == null ? {} : { location }, url);
	assert.equal(v(302, 'https://redirect-probe.example/'), true);
	assert.equal(v(301, '//redirect-probe.example/x'), true);
	assert.equal(v(307, 'http://REDIRECT-PROBE.example'), true);
	assert.equal(v(303, 'https://redirect-probe.example:443/'), true);
	assert.equal(v(302, 'https://redirect-probe.example.evil.com/'), false);
	assert.equal(v(302, 'https://redirect-probe.example@evil.com/'), false);
	assert.equal(v(302, 'https://evil.com/?to=redirect-probe.example'), false);
	assert.equal(v(302, '/account'), false);
	assert.equal(v(302, ORIGIN + '/?next=https://redirect-probe.example/'), false);
	assert.equal(v(200, 'https://redirect-probe.example/'), false);
	assert.equal(v(302, null), false);
	assert.equal(v(302, 'http://[bad'), false);
});

test('API-looking URLs: same host only, quoted, no assets or templates, at most three', () => {
	const html = [
		'<script>fetch("/api/cart");const g=\'https://shop.example.com/graphql\';',
		'fetch(`/wp-json/wp/v2/posts?per_page=3`);fetch("/v2/items");fetch("/rest/x")</script>',
		'<a href="/apiary">x</a><script src="/api/app.js"></script>',
		'<script>fetch("https://other.example.com/api/a");fetch(`/api/${id}`);fetch("/api/cart")</script>',
	].join('');
	assert.deepEqual(probes.apiUrls(html, ORIGIN), [
		ORIGIN + '/api/cart',
		ORIGIN + '/graphql',
		ORIGIN + '/wp-json/wp/v2/posts?per_page=3',
	]);
	assert.deepEqual(
		probes.apiUrls('<script>x("/apiary"); y("/api/app.js"); z("http://shop.example.com/api/x")</script>', ORIGIN),
		[]
	);
	assert.deepEqual(probes.apiUrls(null, ORIGIN), []);
});

test('redirect candidates: same-host links with a redirect parameter, one per path and parameter', () => {
	const rows = probes.redirectCandidates(
		[
			ORIGIN + '/login?next=%2Faccount&lang=en',
			ORIGIN + '/login?next=%2Forders',
			ORIGIN + '/out?returnTo=%2F',
			ORIGIN + '/search?q=next',
			'https://other.example.com/login?next=%2F',
			'not a url',
		],
		ORIGIN
	);
	assert.deepEqual(
		rows.map((row) => [row.path, row.param]),
		[
			['/login', 'next'],
			['/out', 'returnTo'],
		]
	);
	const first = new URL(rows[0].url);
	assert.equal(first.searchParams.get('next'), probes.REDIRECT_TARGET);
	assert.equal(first.searchParams.get('lang'), 'en');
	assert.equal(first.hostname, 'shop.example.com');
});

test('plan: homepage CORS first, never more than six requests, all on the reviewed host', () => {
	const html = '<script>fetch("/api/a");fetch("/api/b");fetch("/api/c");fetch("/api/d")</script>';
	const links = ['next', 'url', 'redirect', 'return', 'continue', 'dest', 'goto'].map(
		(name) => ORIGIN + '/p-' + name + '?' + name + '=%2F'
	);
	const steps = probes.plan({ origin: ORIGIN + '/start', html, links });
	assert.equal(steps.length, probes.MAX_REQUESTS);
	assert.deepEqual(steps[0], { check: 'cors', url: ORIGIN + '/', path: '/' });
	assert.equal(steps.filter((s) => s.check === 'cors').length, 1 + probes.MAX_API);
	assert.equal(steps.filter((s) => s.check === 'redirect').length, 2);
	assert.ok(steps.every((s) => new URL(s.url).hostname === 'shop.example.com'));
	assert.deepEqual(probes.plan({ origin: 'nope' }), []);
});

test('gate: only the exact-host site proof opens CORS/redirect and exposed-files probes, never the "own" mailbox or operator proof', () => {
	const now = Date.parse('2026-12-07T12:00:00Z');
	const host = 'shop.example.com';
	const email = 'ana@example.com';
	const own = { reasonCode: 'own', email, proofs: [] };
	assert.equal(core.ownerProof(own, host, now), 'own');
	assert.equal(core.siteProven(own, host, { kind: 'own', how: '', checked: false }, now), false);

	const operator = ownerProofs.operatorRecord({ email, host, by: 'carlos@example.com' }, now);
	const desk = { reasonCode: 'credentials', email, proofs: [operator] };
	assert.equal(core.ownerProof(desk, host, now), 'credentials');
	assert.equal(core.siteProven(desk, host, { kind: 'credentials' }, now), false);

	const site = ownerProofs.siteRecord({ email, host, how: 'dns' }, now);
	assert.equal(core.siteProven({ reasonCode: 'own', email, proofs: [site] }, host, { kind: 'own' }, now), true);
	assert.equal(core.siteProven({ email, proofs: [operator, site] }, host, { kind: 'credentials' }, now), true);
	assert.equal(core.siteProven({ email, proofs: [site] }, 'other.example.com', { kind: 'own' }, now), false);
	assert.equal(core.siteProven({ email: 'bo@example.com', proofs: [site] }, host, null, now), false);
	assert.equal(core.siteProven({ email, proofs: [site] }, host, null, now + 31 * 24 * 60 * 60 * 1000), false);
	assert.equal(core.siteProven(own, host, { kind: 'site', how: 'meta', checked: true }, now), true);
	assert.equal(core.siteProven(null, host, null, now), false);
});

function fakeSite(answers) {
	const calls = [];
	return {
		calls,
		get: async (url, opts) => {
			calls.push({ url, origin: opts.origin });
			const answer = answers[new URL(url).pathname];
			if (answer instanceof Error) throw answer;
			return answer || { status: 404, headers: {} };
		},
	};
}

test('probe: every request is audited, findings name path and kind, Origin only on CORS requests', async () => {
	const site = fakeSite({
		'/': { status: 200, headers: {} },
		'/api/cart': {
			status: 200,
			headers: { 'access-control-allow-origin': PROBE, 'access-control-allow-credentials': 'true' },
		},
		'/login': { status: 302, headers: { location: probes.REDIRECT_TARGET } },
		'/out': new Error('socket hang up'),
	});
	const rows = [];
	const steps = probes.plan({
		origin: ORIGIN,
		html: '<script>fetch("/api/cart")</script>',
		links: [ORIGIN + '/login?next=%2F', ORIGIN + '/out?url=%2F'],
	});
	const out = await probes.probe(steps, { get: site.get, audit: async (row) => rows.push(row) });
	assert.equal(out.requests, 4);
	assert.deepEqual(out.checked, { cors: 2, redirect: 1 });
	assert.deepEqual(out.found, [
		{ check: 'cors', kind: 'reflect-credentials', path: '/api/cart', param: '' },
		{ check: 'redirect', kind: 'redirect', path: '/login', param: 'next' },
	]);
	assert.deepEqual(
		site.calls.map((c) => c.origin),
		[PROBE, PROBE, '', '']
	);
	assert.deepEqual(rows, [
		{ check: 'cors', path: '/', param: '', status: 200, flagged: false },
		{ check: 'cors', path: '/api/cart', param: '', status: 200, flagged: true },
		{ check: 'redirect', path: '/login', param: 'next', status: 302, flagged: true },
		{ check: 'redirect', path: '/out', param: 'url', status: 0, flagged: false },
	]);
});

test('probe: sends nothing without an audit callback, and stops on halt, budget and robots', async () => {
	const site = fakeSite({});
	const steps = probes.plan({ origin: ORIGIN, links: [ORIGIN + '/login?next=%2F'] });
	assert.equal(await probes.probe(steps, { get: site.get }), null);
	assert.equal(await probes.probe(steps, null), null);
	assert.equal(site.calls.length, 0);

	const halted = await probes.probe(steps, { get: site.get, audit: async () => {}, halt: () => true });
	assert.equal(halted.requests, 0);
	let t = 0;
	const late = await probes.probe(steps, { get: site.get, audit: async () => {}, now: () => (t += 20000) });
	assert.equal(late.requests, 0);
	const robots = await probes.probe(steps, { get: site.get, audit: async () => {}, allowed: (p) => p !== '/login' });
	assert.equal(robots.requests, 1);
	assert.equal(site.calls.length, 1);
	const failing = await probes.probe(steps, { get: site.get, audit: async () => Promise.reject(new Error('down')) });
	assert.equal(failing.requests, 2);
});

function collect(result) {
	const out = [];
	probes.checks(result, (area, verdict, severity, key, title, evidence, fix, extra) =>
		out.push({ area, verdict, severity, key, title: english(title), evidence: english(evidence), fix, extra })
	);
	return out;
}

test('findings: one fail per check with the worst CORS severity, passes when clean, nothing when not run', () => {
	const fails = collect({
		ran: true,
		checked: { cors: 2, redirect: 1 },
		found: [
			{ check: 'cors', kind: 'reflect', path: '/' },
			{ check: 'cors', kind: 'reflect-credentials', path: '/api/cart' },
			{ check: 'redirect', kind: 'redirect', path: '/login', param: 'next' },
		],
	});
	assert.deepEqual(
		fails.map((f) => [f.key, f.verdict, f.severity]),
		[
			['sec-cors', 'fail', 'high'],
			['sec-open-redirect', 'fail', 'medium'],
		]
	);
	assert.match(fails[0].evidence, /\/api\/cart \(allows that origin, with cookies\)/);
	assert.match(fails[0].evidence, /https:\/\/cors-probe\.example/);
	assert.match(fails[1].evidence, /\/login \(next\)/);
	assert.deepEqual(fails[1].extra.pages, ['/login']);

	const passes = collect({ ran: true, checked: { cors: 1, redirect: 2 }, found: [] });
	assert.deepEqual(
		passes.map((f) => [f.key, f.verdict]),
		[
			['sec-cors', 'pass'],
			['sec-open-redirect', 'pass'],
		]
	);
	assert.match(passes[0].evidence, /^1 address was asked/);
	assert.match(passes[1].evidence, /^2 links/);
	assert.deepEqual(collect({ ran: true, checked: { cors: 0, redirect: 0 }, found: [] }), []);
	assert.deepEqual(collect(null), []);
});

test('copy: every finding string exists and is translated in es, pt, de, fr and it', () => {
	const keys = Object.keys(COPY.es).filter((key) => /^sec-(cors|open-redirect)\./.test(key));
	assert.equal(keys.length, 16);
	keys.forEach((key) => assert.ok(english({ id: key, vars: { n: 2 } }) !== key || /_(one|other)$/.test(key), key));
	['es', 'pt', 'de', 'fr', 'it'].forEach((lang) =>
		keys.forEach((key) =>
			assert.ok((COPY[lang][key] && COPY[lang][key] !== COPY.es[key]) || lang === 'es', lang + ' ' + key)
		)
	);
});

test('audit: a probe row keeps the check, path, status and proof, never a query or the email', () => {
	const row = audit.auditRecord(
		{
			event: 'probe',
			method: 'redirect',
			source: 'review',
			host: 'Shop.Example.com',
			email: 'Ana@Example.com',
			path: '/login',
			param: 'next',
			status: 302,
			flagged: true,
			proof: 'site',
		},
		Date.parse('2026-12-07T12:00:00Z')
	);
	assert.equal(row.event, 'probe');
	assert.equal(row.method, 'redirect');
	assert.equal(row.host, 'shop.example.com');
	assert.deepEqual(row.evidence, {
		record: 'probe',
		path: '/login',
		param: 'next',
		status: 302,
		flagged: true,
		proof: 'site',
	});
	assert.ok(!JSON.stringify(row).includes('Ana@'));
	assert.equal(audit.auditRecord({ event: 'probe', method: 'dns', host: 'a.com', email: 'a@a.com' }), null);
	assert.equal(audit.auditRecord({ event: 'verified', method: 'cors', host: 'a.com', email: 'a@a.com' }), null);
});

test('Live Reports hold back a failed owner probe and never carry its findings', () => {
	const finding = (key, verdict) => ({
		key,
		verdict,
		area: 'Security',
		severity: 'high',
		title: 't',
		evidence: 'e',
		fix: 'f',
	});
	const record = (findings) => ({
		status: 'complete',
		report: {
			host: 'shop.example.com',
			status: 'complete',
			limits: { pagesRead: 5, maxPages: 5 },
			pages: [{ status: 200 }, { status: 200 }],
			insights: { score: { overall: 70, areas: {} }, findings },
		},
	});
	assert.equal(publish.heldReason(record([finding('sec-cors', 'fail')]), []), 'owner-probe');
	assert.equal(publish.heldReason(record([finding('sec-open-redirect', 'fail')]), []), 'owner-probe');
	assert.equal(publish.heldReason(record([finding('sec-cors', 'pass')]), []), '');
	const shown = publish.publicReport(
		record([finding('sec-cors', 'pass'), finding('sec-open-redirect', 'pass'), finding('sec-tls', 'pass')]).report
	);
	assert.deepEqual(
		shown.insights.findings.map((f) => f.key),
		['sec-tls']
	);
});

test('read: sends Origin when asked and never a cookie or credentials (loopback only)', async () => {
	const seen = [];
	const server = http.createServer((req, res) => {
		seen.push(req.headers);
		res.writeHead(302, { location: probes.REDIRECT_TARGET, 'set-cookie': 'a=1' });
		res.end('moved');
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	try {
		const base = 'http://127.0.0.1:' + server.address().port;
		const first = await probes.read(new URL(base + '/'), { agent: 'test', origin: PROBE });
		const second = await probes.read(new URL(base + '/login?next=x'), { agent: 'test' });
		assert.equal(first.status, 302);
		assert.equal(first.headers.location, probes.REDIRECT_TARGET);
		assert.equal(second.status, 302);
		assert.equal(seen[0].origin, PROBE);
		assert.equal(seen[1].origin, undefined);
		seen.forEach((h) => {
			assert.equal(h.cookie, undefined);
			assert.equal(h.authorization, undefined);
		});
	} finally {
		server.close();
	}
});
