const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const origins = require('../../functions/url-review-privacy-origins');
const { english, say } = require('../../functions/url-review-findings-en');

const SITE = 'shop.example';
const GOLDEN = path.join(__dirname, 'fixtures/privacy-origins');

test('no browser pass gives an empty watch', () => {
	assert.deepEqual(origins.summarizeOrigins(null, SITE), { count: 0, sites: 0, capped: false, hosts: [] });
	assert.equal(origins.summarizeOrigins({}, SITE).count, 0);
});

test('first-party hosts are dropped and third-party hosts are counted per kind', () => {
	const out = origins.summarizeOrigins(
		{
			start: {
				thirdParty: {
					scripts: ['shop.example', 'cdn.shop.example', 'www.google-analytics.com', 'www.google-analytics.com'],
					frames: ['widget.example'],
				},
			},
			consent: { before: { cookies: [{ name: '_fbp', domain: '.facebook.com', third: true }] } },
		},
		SITE
	);
	assert.equal(out.count, 3);
	assert.equal(out.sites, 3);
	assert.equal(out.capped, false);
	assert.deepEqual(out.hosts[0], {
		host: 'www.google-analytics.com',
		scripts: 2,
		frames: 0,
		cookies: 0,
		storage: 0,
	});
	assert.ok(out.hosts.some((h) => h.host === 'facebook.com' && h.cookies === 1));
	assert.ok(out.hosts.some((h) => h.host === 'widget.example' && h.frames === 1));
	assert.ok(!out.hosts.some((h) => h.host.endsWith('shop.example')));
});

test('first-party cookies are ignored and hostile input is rejected', () => {
	const out = origins.summarizeOrigins(
		{
			start: { thirdParty: { scripts: ['EVIL HOST', '../x', 'ok.example'] } },
			consent: {
				before: {
					cookies: [
						{ name: 'sid', domain: 'shop.example', third: false },
						{ name: 'x', domain: 'bad domain', third: true },
						null,
					],
				},
			},
		},
		SITE
	);
	assert.deepEqual(
		out.hosts.map((h) => h.host),
		['ok.example']
	);
});

test('the list is capped and still reports the full count', () => {
	const scripts = [];
	for (let i = 0; i < origins.ORIGINS_CAP + 5; i += 1) scripts.push('t' + i + '.vendor-' + i + '.example');
	const out = origins.summarizeOrigins({ start: { thirdParty: { scripts } } }, SITE);
	assert.equal(out.count, origins.ORIGINS_CAP + 5);
	assert.equal(out.hosts.length, origins.ORIGINS_CAP);
	assert.equal(out.capped, true);
});

test('busiest hosts sort first, ties by name', () => {
	const out = origins.summarizeOrigins(
		{
			start: { thirdParty: { scripts: ['b.example', 'b.example', 'a.example', 'a.example'] } },
			consent: { before: { cookies: [{ domain: 'b.example', third: true }] } },
		},
		SITE
	);
	// b.example: 2 scripts + 1 cookie = 3; a.example: 2. Busiest first.
	assert.deepEqual(
		out.hosts.map((h) => h.host),
		['b.example', 'a.example']
	);
	// Equal totals fall back to name order.
	const tie = origins.summarizeOrigins({ start: { thirdParty: { scripts: ['z.example', 'm.example'] } } }, SITE);
	assert.deepEqual(
		tie.hosts.map((h) => h.host),
		['m.example', 'z.example']
	);
});

test('third-party frame storage is counted per host', () => {
	const out = origins.summarizeOrigins(
		{
			start: { thirdParty: { frames: ['widget.example'] } },
			consent: {
				before: {
					storage: [
						{ domain: 'widget.example', third: true, kind: 'local', keys: 3 },
						{ domain: 'widget.example', third: true, kind: 'session', keys: 1 },
					],
				},
			},
		},
		SITE
	);
	assert.equal(out.count, 1);
	assert.equal(out.hosts[0].storage, 2);
});

test('findings appends capture bundle privacy note when the lane is ready', () => {
	const many = [];
	for (let i = 0; i < origins.ORIGINS_RISK_AT; i += 1) {
		many.push({ host: 't' + i + '.example', scripts: 1, frames: 0, cookies: 0 });
	}
	let evidence = '';
	origins.findings(
		{ count: many.length, sites: many.length, hosts: many },
		(layer, verdict, severity, key, title, ev) => {
			if (key === 'an-origins') evidence = ev;
		},
		{
			captureBundle: {
				ok: true,
				lanes: { privacy: { ready: true, parts: ['har', 'storage'], missing: [] } },
				counts: { harEntries: 12, cookies: 3 },
			},
		}
	);
	assert.match(english(evidence), /HAR entries/);
	assert.match(english(evidence), /12/);
});

test('findings: few hosts pass; many hosts and multi cookie hosts risk (#4932)', () => {
	const rows = [];
	origins.findings(
		{
			count: 2,
			sites: 2,
			hosts: [
				{ host: 'a.example', scripts: 1, frames: 0, cookies: 0 },
				{ host: 'b.example', scripts: 0, frames: 1, cookies: 0 },
			],
		},
		(layer, verdict, severity, key) => rows.push({ layer, verdict, severity, key })
	);
	assert.deepEqual(rows, [{ layer: 'Analytics', verdict: 'pass', severity: 'info', key: 'an-origins' }]);

	rows.length = 0;
	const many = [];
	for (let i = 0; i < origins.ORIGINS_RISK_AT; i += 1) {
		many.push({ host: 't' + i + '.example', scripts: 1, frames: 0, cookies: i < 2 ? 1 : 0 });
	}
	origins.findings({ count: many.length, sites: many.length, hosts: many }, (layer, verdict, severity, key) =>
		rows.push({ layer, verdict, severity, key })
	);
	assert.equal(rows.length, 2);
	assert.equal(rows[0].key, 'an-origins');
	assert.equal(rows[0].verdict, 'risk');
	assert.equal(rows[1].key, 'an-origins-cookies');
	assert.equal(rows[1].verdict, 'risk');
});

test('findings: multi storage hosts risk (#4927)', () => {
	const rows = [];
	const hosts = [
		{ host: 'a.example', scripts: 0, frames: 1, cookies: 0, storage: 1 },
		{ host: 'b.example', scripts: 0, frames: 1, cookies: 0, storage: 1 },
	];
	origins.findings({ count: hosts.length, sites: hosts.length, hosts }, (layer, verdict, severity, key) =>
		rows.push({ layer, verdict, severity, key })
	);
	const storage = rows.find((row) => row.key === 'an-origins-storage');
	assert.equal(storage.verdict, 'risk');
});

test('findings: empty origins emit nothing', () => {
	const rows = [];
	origins.findings({ count: 0, sites: 0, hosts: [] }, (...args) => rows.push(args));
	assert.deepEqual(rows, []);
	origins.findings(null, (...args) => rows.push(args));
	assert.deepEqual(rows, []);
});

function loadGoldenCases() {
	return fs
		.readdirSync(GOLDEN)
		.filter((name) => name.endsWith('.json'))
		.sort()
		.map((name) => {
			const row = JSON.parse(fs.readFileSync(path.join(GOLDEN, name), 'utf8'));
			return { file: name, ...row };
		});
}

function collectGoldenFindings(summary, opts) {
	const rows = [];
	const out = origins.findings(summary, (area, verdict, severity, key, title, evidence, fix, meta) => {
		rows.push({
			area,
			verdict,
			severity,
			key,
			title: english(title),
			evidence: english(evidence),
			fix: fix ? english(fix) : '',
			meta,
		});
	}, opts);
	return { rows, keys: out.keys };
}

for (const fx of loadGoldenCases()) {
	test(`golden privacy-origins fixture: ${fx.id} (#4974)`, () => {
		const summary = origins.summarizeOrigins(fx.browser, fx.site);
		assert.equal(summary.count, fx.summary.count, 'count');
		assert.equal(summary.sites, fx.summary.sites, 'sites');
		assert.equal(summary.capped, fx.summary.capped, 'capped');
		if (fx.summary.hosts) {
			assert.deepEqual(summary.hosts, fx.summary.hosts);
		}
		if (typeof fx.summary.hostCount === 'number') {
			assert.equal(summary.hosts.length, fx.summary.hostCount);
		}

		const opts =
			fx.opts && fx.opts.bannerPhrase
				? { banner: say(fx.opts.bannerPhrase, fx.opts.bannerVars || {}) }
				: fx.opts;
		const { rows, keys } = collectGoldenFindings(summary, opts);
		const expectKeys = (fx.findings || []).map((row) => row.key);
		assert.deepEqual(keys, expectKeys);
		assert.deepEqual(
			rows.map((row) => ({
				area: row.area,
				key: row.key,
				verdict: row.verdict,
				severity: row.severity,
			})),
			fx.findings || []
		);
	});
}