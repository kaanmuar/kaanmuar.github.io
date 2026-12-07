const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const grade = require('../../functions/url-review-tls-grade');
const core = require('../../functions/url-review-core');
const insights = require('../../functions/url-review-insights');
const { trustGrade } = require('../../functions/url-review-trust-grade');
const { EN, render, english } = require('../../functions/url-review-findings-en');
const { COPY } = require('../../functions/url-review-findings-copy');

const PUBLIC = async () => [{ address: '93.184.216.34', family: 4 }];
const OLD_SSL = { openssl: '3.0.15+quic' };
const NEW_SSL = { openssl: '3.5.1' };

const TLS13 = { name: 'TLS_AES_128_GCM_SHA256', standardName: 'TLS_AES_128_GCM_SHA256', version: 'TLSv1.3' };
const ECDHE_GCM = {
	name: 'ECDHE-RSA-AES128-GCM-SHA256',
	standardName: 'TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256',
	version: 'TLSv1.2',
};

/* A tls.connect stand-in. answer(options) returns { protocol, cipher, eph, alpn } for a completed handshake,
   { error: code } for a failed one, or { hang: true } for one that never answers. */
function fakeConnect(answer) {
	const calls = [];
	const connect = (options, onSecure) => {
		calls.push(options);
		const socket = new EventEmitter();
		const reply = answer(options) || { error: 'ECONNRESET' };
		socket.destroyed = false;
		socket.destroy = () => {
			socket.destroyed = true;
		};
		socket.getProtocol = () => reply.protocol;
		socket.getCipher = () => reply.cipher;
		socket.getEphemeralKeyInfo = () => reply.eph || {};
		socket.alpnProtocol = reply.alpn || false;
		setImmediate(() => {
			if (reply.hang) return;
			if (reply.error) socket.emit('error', Object.assign(new Error(reply.error), { code: reply.error }));
			else onSecure();
		});
		return socket;
	};
	return { connect, calls };
}

// A modern server: TLS 1.3 for a normal hello, a protocol_version alert for a pinned legacy one.
const modern = (eph) => (options) =>
	options.maxVersion
		? { error: 'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION' }
		: { protocol: 'TLSv1.3', cipher: TLS13, eph: eph || { type: 'ECDH', name: 'X25519', size: 253 }, alpn: 'h2' };

function dohFetch(table) {
	const urls = [];
	const fetch = async (url) => {
		urls.push(url);
		const cd = /[?&]cd=1/.test(url);
		const body = table[cd ? 'cd' : 'do'];
		if (body instanceof Error) throw body;
		return { ok: true, json: async () => body };
	};
	return { fetch, urls };
}

test.describe('cipher, post-quantum and HSTS preload readers (#1124)', () => {
	test('AEAD suites pass; RC4, 3DES, NULL and EXPORT are broken; CBC and static RSA are legacy', () => {
		assert.equal(grade.cipherWeakness(TLS13), null);
		assert.equal(grade.cipherWeakness(ECDHE_GCM), null);
		assert.equal(grade.cipherWeakness({ name: 'ECDHE-ECDSA-CHACHA20-POLY1305' }), null);
		assert.deepEqual(grade.cipherWeakness({ name: 'RC4-SHA', standardName: 'TLS_RSA_WITH_RC4_128_SHA' }), {
			level: 'broken',
			reasons: ['rc4', 'rsa'],
		});
		assert.deepEqual(
			grade.cipherWeakness({ name: 'ECDHE-RSA-DES-CBC3-SHA', standardName: 'TLS_ECDHE_RSA_WITH_3DES_EDE_CBC_SHA' }),
			{ level: 'broken', reasons: ['des'] }
		);
		assert.deepEqual(grade.cipherWeakness({ standardName: 'TLS_RSA_WITH_NULL_SHA256' }).reasons, ['null', 'rsa']);
		assert.equal(grade.cipherWeakness({ name: 'EXP-RC4-MD5' }).level, 'broken');
		assert.deepEqual(
			grade.cipherWeakness({ name: 'ECDHE-RSA-AES128-SHA', standardName: 'TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA' }),
			{ level: 'legacy', reasons: ['cbc'] }
		);
		assert.deepEqual(
			grade.cipherWeakness({ name: 'AES128-GCM-SHA256', standardName: 'TLS_RSA_WITH_AES_128_GCM_SHA256' }),
			{ level: 'legacy', reasons: ['rsa'] }
		);
		assert.equal(grade.cipherWeakness(null), null);
	});

	test('post-quantum is hybrid only with ML-KEM, classic only when OpenSSL could offer it, else unknown', () => {
		assert.equal(grade.opensslOffersMlkem('3.0.15+quic'), false);
		assert.equal(grade.opensslOffersMlkem('3.4.0'), false);
		assert.equal(grade.opensslOffersMlkem('3.5.0'), true);
		assert.equal(grade.opensslOffersMlkem('4.1.0'), true);
		assert.equal(grade.opensslOffersMlkem(''), false);
		const hybrid = { type: 'TLSGroup', name: 'X25519MLKEM768' };
		const classic = { type: 'ECDH', name: 'X25519', size: 253 };
		assert.deepEqual(grade.pqState(hybrid, '3.0.15+quic'), { state: 'hybrid', group: 'X25519MLKEM768' });
		assert.deepEqual(grade.pqState(classic, '3.0.15+quic'), { state: 'unknown', group: 'X25519' });
		assert.deepEqual(grade.pqState(classic, '3.5.1'), { state: 'classic', group: 'X25519' });
		assert.deepEqual(grade.pqState({}, '3.5.1'), { state: 'unknown', group: '' });
	});

	test('HSTS preload needs a year of max-age, includeSubDomains and preload', () => {
		assert.equal(grade.hstsPreload(''), null);
		assert.equal(grade.hstsPreload('max-age=63072000; includeSubDomains; preload').ready, true);
		assert.deepEqual(grade.hstsPreload('max-age=600; preload').missing, ['maxAge', 'includeSubDomains']);
		assert.deepEqual(grade.hstsPreload('max-age="31536000"; INCLUDESUBDOMAINS').missing, ['preload']);
		assert.equal(grade.altSvcH3('h3=":443"; ma=86400, h3-29=":443"'), true);
		assert.equal(grade.altSvcH3('h2=":443"'), false);
	});

	test('a legacy probe is refused on an alert or a reset, unknown when this runner could not ask', () => {
		assert.equal(grade.legacyVerdict({ ok: true, protocol: 'TLSv1' }, 'TLSv1'), 'accepted');
		assert.equal(grade.legacyVerdict({ ok: false, code: 'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION' }, 'TLSv1'), 'refused');
		assert.equal(grade.legacyVerdict({ ok: false, code: 'ERR_SSL_UNSUPPORTED_PROTOCOL' }, 'TLSv1.1'), 'refused');
		assert.equal(grade.legacyVerdict({ ok: false, code: 'ECONNRESET' }, 'TLSv1'), 'refused');
		assert.equal(grade.legacyVerdict({ ok: false, code: 'ERR_SSL_NO_PROTOCOLS_AVAILABLE' }, 'TLSv1'), 'unknown');
		assert.equal(grade.legacyVerdict({ ok: false, code: 'TIMEOUT' }, 'TLSv1'), 'unknown');
		assert.equal(grade.legacyVerdict(null, 'TLSv1'), 'unknown');
	});
});

test.describe('readTlsGrade handshakes (#1124)', () => {
	test('three handshakes at most, all to the pinned public address, like a browser hello', async () => {
		const fake = fakeConnect(modern());
		const out = await grade.readTlsGrade('shop.example.com', {
			connect: fake.connect,
			lookup: PUBLIC,
			versions: OLD_SSL,
			fetch: null,
		});
		assert.equal(fake.calls.length, 3);
		assert.equal(out.handshakes, 3);
		fake.calls.forEach((call) => {
			assert.equal(call.host, '93.184.216.34');
			assert.equal(call.servername, 'shop.example.com');
			assert.equal(call.port, 443);
		});
		assert.deepEqual(fake.calls[0].ALPNProtocols, ['h2', 'http/1.1']);
		assert.equal(fake.calls[0].ecdhCurve, undefined, 'OpenSSL 3.0 cannot offer ML-KEM, so no group list is forced');
		assert.deepEqual(
			fake.calls.slice(1).map((call) => [call.minVersion, call.maxVersion, call.ciphers]),
			[
				['TLSv1', 'TLSv1', 'DEFAULT:@SECLEVEL=0'],
				['TLSv1.1', 'TLSv1.1', 'DEFAULT:@SECLEVEL=0'],
			]
		);
		assert.equal(out.protocol, 'TLSv1.3');
		assert.equal(out.cipher, 'TLS_AES_128_GCM_SHA256');
		assert.equal(out.weak, null);
		assert.equal(out.alpn, 'h2');
		assert.deepEqual(out.pq, { state: 'unknown', group: 'X25519' });
		assert.deepEqual(out.legacy, { TLSv1: 'refused', 'TLSv1.1': 'refused' });
		assert.equal(out.skipped, '');
		assert.equal(out.dnssec.state, 'skipped');
	});

	test('on OpenSSL 3.5+ the hello offers X25519MLKEM768 and a hybrid answer is reported', async () => {
		const fake = fakeConnect(modern({ type: 'TLSGroup', name: 'X25519MLKEM768' }));
		const out = await grade.readTlsGrade('shop.example.com', {
			connect: fake.connect,
			lookup: PUBLIC,
			versions: NEW_SSL,
		});
		assert.match(fake.calls[0].ecdhCurve, /^X25519MLKEM768:/);
		assert.deepEqual(out.pq, { state: 'hybrid', group: 'X25519MLKEM768' });
	});

	test('a server that negotiates TLS 1.0 itself is not probed for it again', async () => {
		const fake = fakeConnect((options) =>
			options.maxVersion === 'TLSv1.1'
				? { protocol: 'TLSv1.1', cipher: { name: 'ECDHE-RSA-AES128-SHA' } }
				: { protocol: 'TLSv1', cipher: { name: 'DES-CBC3-SHA', standardName: 'TLS_RSA_WITH_3DES_EDE_CBC_SHA' } }
		);
		const out = await grade.readTlsGrade('old.example.com', {
			connect: fake.connect,
			lookup: PUBLIC,
			versions: OLD_SSL,
		});
		assert.equal(fake.calls.length, 2);
		assert.deepEqual(out.legacy, { TLSv1: 'accepted', 'TLSv1.1': 'accepted' });
		assert.deepEqual(out.weak, { level: 'broken', reasons: ['des', 'rsa'] });
	});

	test('a private address is never connected to, and a dead host degrades to skipped', async () => {
		const fake = fakeConnect(modern());
		const local = await grade.readTlsGrade('intranet.example.com', {
			connect: fake.connect,
			lookup: async () => [{ address: '10.0.0.5', family: 4 }],
		});
		assert.equal(local.skipped, 'address');
		assert.equal(fake.calls.length, 0);
		const loop = await grade.readTlsGrade('127.0.0.1', { connect: fake.connect, lookup: PUBLIC });
		assert.equal(loop.skipped, 'address');
		assert.equal(fake.calls.length, 0);
		const dead = fakeConnect(() => ({ error: 'ECONNREFUSED' }));
		const out = await grade.readTlsGrade('down.example.com', { connect: dead.connect, lookup: PUBLIC });
		assert.equal(out.skipped, 'handshake');
		assert.equal(dead.calls.length, 1);
		assert.deepEqual(out.legacy, { TLSv1: 'unknown', 'TLSv1.1': 'unknown' });
	});

	test('a handshake that never answers times out instead of hanging', async (t) => {
		t.mock.timers.enable({ apis: ['setTimeout'] });
		const fake = fakeConnect(() => ({ hang: true }));
		const pending = grade.handshake(fake.connect, { host: '93.184.216.34' }, grade.HANDSHAKE_MS);
		t.mock.timers.tick(grade.HANDSHAKE_MS);
		assert.deepEqual(await pending, { ok: false, code: 'TIMEOUT' });
	});

	test('a runner that cannot send a legacy hello reports unknown, not refused', async () => {
		const fake = fakeConnect((options) =>
			options.maxVersion ? { error: 'ERR_SSL_NO_PROTOCOLS_AVAILABLE' } : modern()(options)
		);
		const out = await grade.readTlsGrade('shop.example.com', { connect: fake.connect, lookup: PUBLIC });
		assert.deepEqual(out.legacy, { TLSv1: 'unknown', 'TLSv1.1': 'unknown' });
	});
});

test.describe('DNSSEC over DoH (#1124)', () => {
	test('AD set means signed and validated; the query asks with DO', async () => {
		const doh = dohFetch({ do: { Status: 0, AD: true, Answer: [{ type: 48 }, { type: 48 }, { type: 46 }] } });
		assert.deepEqual(await grade.readDnssec('example.com', doh.fetch), {
			zone: 'example.com',
			state: 'signed',
			keys: 2,
		});
		assert.match(doh.urls[0], /^https:\/\/cloudflare-dns\.com\/dns-query\?name=example\.com&type=DNSKEY&do=1$/);
	});

	test('an answer without AD means not signed', async () => {
		const doh = dohFetch({ do: { Status: 0, AD: false } });
		assert.equal((await grade.readDnssec('example.org', doh.fetch)).state, 'unsigned');
	});

	test('SERVFAIL with DO that answers with CD set is a broken chain', async () => {
		const doh = dohFetch({ do: { Status: 2, AD: false }, cd: { Status: 0, AD: false, Answer: [{ type: 48 }] } });
		assert.equal((await grade.readDnssec('broken.example', doh.fetch)).state, 'broken');
		assert.match(doh.urls[1], /&cd=1&do=1$/);
		const both = dohFetch({ do: { Status: 2 }, cd: { Status: 2 } });
		assert.equal((await grade.readDnssec('down.example', both.fetch)).state, 'skipped');
	});

	test('a resolver that fails or is missing degrades to skipped', async () => {
		assert.equal(
			(await grade.readDnssec('example.com', dohFetch({ do: new Error('offline') }).fetch)).state,
			'skipped'
		);
		assert.equal((await grade.readDnssec('example.com', null)).state, 'skipped');
		assert.equal((await grade.readDnssec('', dohFetch({}).fetch)).state, 'skipped');
	});
});

test.describe('findings, fix kit and trust grade (#1124)', () => {
	const collect = (g, headers) => {
		const rows = [];
		grade.tlsGradeFindings(g, headers, (area, verdict, severity, key, title, evidence, fix) =>
			rows.push({ area, verdict, severity, key, title, evidence, fix })
		);
		return rows;
	};
	const base = {
		openssl: '3.0.15+quic',
		protocol: 'TLSv1.3',
		cipher: 'TLS_AES_128_GCM_SHA256',
		weak: null,
		pq: { state: 'unknown', group: 'X25519' },
		alpn: 'h2',
		legacy: { TLSv1: 'refused', 'TLSv1.1': 'refused' },
		dnssec: { zone: 'example.com', state: 'signed', keys: 2 },
	};

	test('a hardened site gets passes, and says honestly that post-quantum was not checked (#4794)', () => {
		const rows = collect(base, {
			hsts: 'max-age=63072000; includeSubDomains; preload',
			altSvc: 'h3=":443"; ma=86400',
		});
		assert.deepEqual(
			rows.map((row) => [row.key, row.verdict]),
			[
				['sec-tls-protocol', 'pass'],
				['sec-tls-legacy', 'pass'],
				['sec-tls-pq', 'person'],
				['sec-hsts-preload', 'pass'],
				['sec-dnssec', 'pass'],
			]
		);
		assert.ok(rows.every((row) => row.area === 'Security'));
		assert.equal(
			english(rows[0].evidence),
			"A browser-like handshake got TLS 1.3 with TLS_AES_128_GCM_SHA256, key exchange X25519. Post-quantum key exchange was not checked: this reviewer's OpenSSL 3.0.15+quic cannot offer X25519MLKEM768, so a classical group here says nothing about the server. HTTP/2 is offered over ALPN. Alt-Svc advertises HTTP/3."
		);
		assert.equal(english(rows[2].title), 'Post-quantum key exchange was not checked on this run');
		assert.match(english(rows[2].evidence), /could not ask/);
		assert.equal(grade.tlsConfigSnippet(base, 'max-age=63072000; includeSubDomains; preload'), '');
	});

	test('an old server fails on protocol, cipher and DNSSEC, and the fix kit names the lines', () => {
		const old = Object.assign({}, base, {
			openssl: '3.5.1',
			protocol: 'TLSv1',
			cipher: 'TLS_RSA_WITH_3DES_EDE_CBC_SHA',
			weak: { level: 'broken', reasons: ['des', 'rsa'] },
			pq: { state: 'classic', group: 'X25519' },
			alpn: '',
			legacy: { TLSv1: 'accepted', 'TLSv1.1': 'accepted' },
			dnssec: { zone: 'example.com', state: 'broken', keys: 0 },
		});
		const rows = collect(old, { hsts: 'max-age=600; preload' });
		assert.deepEqual(
			rows.map((row) => [row.key, row.verdict, row.severity]),
			[
				['sec-tls-protocol', 'fail', 'high'],
				['sec-tls-legacy', 'risk', 'medium'],
				['sec-tls-cipher', 'fail', 'high'],
				['sec-tls-pq', 'risk', 'low'],
				['sec-hsts-preload', 'risk', 'low'],
				['sec-dnssec', 'fail', 'high'],
			]
		);
		assert.equal(english(rows[1].title), 'The server still accepts TLS 1.0 and TLS 1.1');
		assert.equal(
			english(rows[4].evidence),
			'The header says preload but lacks a max-age of at least 31536000 and includeSubDomains, so hstspreload.org would refuse it.'
		);
		const kit = grade.tlsConfigSnippet(old, 'max-age=600; preload');
		assert.match(kit, /^ssl_protocols TLSv1\.2 TLSv1\.3;$/m);
		assert.match(kit, /^ssl_ecdh_curve X25519MLKEM768:X25519:prime256v1;$/m);
		assert.match(kit, /preload" always;$/m);
		const scored = trustGrade(rows.map((row) => ({ key: row.key, verdict: row.verdict, severity: row.severity })));
		assert.deepEqual(
			scored.rows.map((row) => [row.key, row.points]),
			[
				['sec-tls-protocol', 20],
				['sec-tls-cipher', 15],
				['sec-dnssec', 15],
				['sec-tls-legacy', 5],
			]
		);
	});

	test('skipped and unknown parts add no finding', () => {
		assert.deepEqual(collect(null, {}), []);
		const rows = collect(
			{ protocol: '', legacy: { TLSv1: 'unknown', 'TLSv1.1': 'refused' }, dnssec: { state: 'skipped' } },
			{ hsts: 'max-age=31536000' }
		);
		assert.deepEqual(rows, []);
	});

	test('every new line reads in all six languages with the same slots', () => {
		const ids = Object.keys(EN).filter((id) =>
			/^sec-(tls-(protocol|legacy|cipher|pq)|hsts-preload|dnssec)[.]/.test(id)
		);
		assert.equal(ids.length, 40);
		const slots = (text) => (String(text).match(/\{\w+\}/g) || []).sort().join(',');
		const old = Object.assign({}, base, {
			protocol: 'TLSv1.1',
			weak: { level: 'legacy', reasons: ['cbc', 'rsa'] },
			pq: { state: 'classic', group: 'X25519' },
			legacy: { TLSv1: 'accepted', 'TLSv1.1': 'accepted' },
			dnssec: { zone: 'example.com', state: 'unsigned' },
		});
		const messages = collect(old, { hsts: 'max-age=1; preload' })
			.concat(collect(base, {}))
			.flatMap((row) => [row.title, row.evidence, row.fix])
			.filter((value) => value && typeof value === 'object');
		for (const lang of ['es', 'pt', 'de', 'fr', 'it']) {
			for (const id of ids) {
				assert.ok(COPY[lang][id], lang + ' lacks ' + id);
				assert.equal(slots(COPY[lang][id]), slots(EN[id]), lang + ' ' + id);
			}
			messages.forEach((message) => assert.ok(render(COPY[lang], message), lang + ' ' + message.id));
		}
	});

	test('analyze turns extras.tlsGrade into Security findings and a tls-server.conf fix-kit file', () => {
		const url = 'https://shop.example.com/';
		const html =
			'<!doctype html><html lang="en"><head><title>Shop</title></head><body><main><h1>Shop</h1></main></body></html>';
		const page = {
			url,
			path: '/',
			status: 200,
			ms: 120,
			depth: 0,
			inspect: core.analyzeHtml(
				html,
				{ 'content-type': 'text/html', 'strict-transport-security': 'max-age=300; preload', 'alt-svc': 'h3=":443"' },
				url
			),
		};
		const tlsGrade = Object.assign({}, base, { legacy: { TLSv1: 'accepted', 'TLSv1.1': 'refused' } });
		const result = insights.analyze({ pages: [page], extras: { tlsGrade } });
		const legacy = result.findings.find((item) => item.key === 'sec-tls-legacy');
		assert.equal(legacy.verdict, 'risk');
		assert.equal(legacy.confidence, 'likely');
		assert.equal(result.findings.find((item) => item.key === 'sec-dnssec').confidence, 'likely');
		assert.match(
			result.findings.find((item) => item.key === 'sec-tls-protocol').evidence,
			/Alt-Svc advertises HTTP\/3/
		);
		assert.equal(result.findings.find((item) => item.key === 'sec-hsts-preload').verdict, 'risk');
		assert.match(result.fixkit.tlsConfig, /ssl_protocols TLSv1\.2 TLSv1\.3;/);
		const without = insights.analyze({ pages: [page], extras: {} });
		assert.ok(!without.findings.some((item) => /^sec-(tls-(protocol|legacy|cipher|pq)|dnssec)$/.test(item.key)));
		assert.doesNotMatch(without.fixkit.tlsConfig, /ssl_protocols/);
		assert.match(without.fixkit.tlsConfig, /includeSubDomains; preload" always;/);
	});
});
