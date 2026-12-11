const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const grade = require('../../functions/url-review-tls-grade');
const wire = require('../../functions/url-review-tls-pq-wire');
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
		socket.getPeerCertificate = () => ({
			infoAccess: reply.responder ? { 'OCSP - URI': [reply.responder] } : undefined,
		});
		setImmediate(() => {
			if (reply.hang) return;
			if (reply.error) socket.emit('error', Object.assign(new Error(reply.error), { code: reply.error }));
			else {
				// Node emits 'OCSPResponse' before the secure callback, only for a client that set requestOCSP.
				if (options.requestOCSP && reply.staple !== undefined) socket.emit('OCSPResponse', reply.staple);
				onSecure();
			}
		});
		return socket;
	};
	return { connect, calls };
}

const HRR_RANDOM = Buffer.from('cf21ad74e59a6111be1d8c021e65b891c2a211167abb8c5e079e09e2c8a8339c', 'hex');
const be16 = (n) => Buffer.from([n >> 8, n & 0xff]);

/* A plaintext server reply record: ServerHello (or HelloRetryRequest) selecting TLS 1.3 and key_share group. */
function serverHello({ retry, group, version, record }) {
	const ext = [Buffer.concat([be16(43), be16(2), be16(version || 0x0304)])];
	if (group)
		ext.push(
			Buffer.concat([
				be16(51),
				be16(retry ? 2 : 36),
				be16(group),
				retry ? Buffer.alloc(0) : Buffer.concat([be16(32), Buffer.alloc(32, 7)]),
			])
		);
	const exts = Buffer.concat(ext);
	const body = Buffer.concat([
		be16(0x0303),
		retry ? HRR_RANDOM : Buffer.alloc(32, 1),
		Buffer.from([0]),
		be16(0x1301),
		Buffer.from([0]),
		be16(exts.length),
		exts,
	]);
	const hs = Buffer.concat([Buffer.from([2, 0, body.length >> 8, body.length & 0xff]), body]);
	return Buffer.concat([Buffer.from([record || 0x16, 3, 3]), be16(hs.length), hs]);
}

/* A net.connect stand-in. reply: Buffer(s) sent as data after the hello is written, 'hang', or an error code. */
function fakeRaw(reply) {
	const calls = [];
	const connect = (options, onConnect) => {
		const socket = new EventEmitter();
		const call = { options, written: [], destroyed: false };
		calls.push(call);
		socket.write = (chunk) => {
			call.written.push(chunk);
			if (typeof reply !== 'string')
				setImmediate(() => [].concat(reply).forEach((chunk) => socket.emit('data', chunk)));
		};
		socket.destroy = () => {
			call.destroyed = true;
		};
		setImmediate(() => {
			if (reply === 'hang') return;
			if (typeof reply === 'string' && reply !== 'hang')
				socket.emit('error', Object.assign(new Error(reply), { code: reply }));
			else onConnect();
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
		const raw = fakeRaw('ECONNREFUSED');
		const out = await grade.readTlsGrade('shop.example.com', {
			connect: fake.connect,
			rawConnect: raw.connect,
			lookup: PUBLIC,
			versions: OLD_SSL,
			fetch: null,
		});
		assert.equal(fake.calls.length, 3);
		assert.equal(raw.calls.length, 1);
		assert.equal(raw.calls[0].options.host, '93.184.216.34');
		assert.equal(raw.calls[0].options.port, 443);
		assert.equal(out.handshakes, 4);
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
		const out = await grade.readTlsGrade('shop.example.com', {
			connect: fake.connect,
			rawConnect: fakeRaw('ECONNREFUSED').connect,
			lookup: PUBLIC,
		});
		assert.deepEqual(out.legacy, { TLSv1: 'unknown', 'TLSv1.1': 'unknown' });
	});
});

test.describe('post-quantum raw ClientHello for OpenSSL before 3.5 (#4803)', () => {
	const reply = (...args) => wire.parseServerHello(serverHello(...args));

	test('the hello prefers X25519MLKEM768, then X25519 and secp256r1, with only an X25519 share', () => {
		const record = wire.buildClientHello('shop.example.com', (n) => Buffer.alloc(n, 9));
		assert.equal(record[0], 0x16);
		assert.equal(record.readUInt16BE(3), record.length - 5);
		const hex = record.toString('hex');
		assert.ok(hex.includes('000a000800' + '06' + '11ec001d0017'), 'supported_groups');
		assert.ok(hex.includes('002b0003020304'), 'supported_versions TLS 1.3');
		assert.ok(hex.includes('00330026' + '0024' + '001d0020' + '09'.repeat(32)), 'one 32-byte X25519 share');
		assert.equal(hex.split('001d0020').length, 2, 'no second key share');
		assert.ok(record.includes(Buffer.from('shop.example.com')), 'server_name');
		assert.ok(!wire.buildClientHello('', (n) => Buffer.alloc(n, 9)).includes(Buffer.from('shop')), 'no SNI for an IP');
	});

	test('a HelloRetryRequest for 0x11EC and a ServerHello with 0x11EC are hybrid', () => {
		assert.deepEqual(reply({ retry: true, group: 0x11ec }), { state: 'hybrid', group: 'X25519MLKEM768' });
		assert.deepEqual(reply({ group: 0x11ec }), { state: 'hybrid', group: 'X25519MLKEM768' });
	});

	test('a ServerHello that picked X25519 while ML-KEM was offered is classic', () => {
		assert.deepEqual(reply({ group: 0x001d }), { state: 'classic', group: 'X25519' });
		assert.deepEqual(reply({ group: 0x0017 }), { state: 'classic', group: 'prime256v1' });
	});

	test('other retries, TLS 1.2 replies, alerts and junk stay unknown', () => {
		const unknown = { state: 'unknown', group: '' };
		assert.deepEqual(reply({ retry: true, group: 0x001d }), unknown);
		assert.deepEqual(reply({ group: 0x001d, version: 0x0303 }), unknown);
		assert.deepEqual(reply({ group: 0x0099 }), unknown);
		assert.deepEqual(wire.parseServerHello(Buffer.from([0x15, 3, 3, 0, 2, 2, 40])), unknown);
		assert.deepEqual(wire.parseServerHello(Buffer.from([0x16, 3, 3, 0, 4, 2, 0, 0, 1])), unknown);
		assert.equal(wire.parseServerHello(serverHello({ group: 0x001d }).subarray(0, 20)), null);
		assert.equal(wire.parseServerHello(Buffer.alloc(3)), null);
	});

	test('the probe writes one hello, reads a reply split across packets, and destroys the socket', async () => {
		const full = serverHello({ retry: true, group: 0x11ec });
		const raw = fakeRaw([full.subarray(0, 7), full.subarray(7)]);
		const out = await wire.probePqWire(raw.connect, { host: '93.184.216.34', servername: 'shop.example.com' });
		assert.deepEqual(out, { state: 'hybrid', group: 'X25519MLKEM768' });
		assert.equal(raw.calls[0].written.length, 1);
		assert.equal(raw.calls[0].written[0][0], 0x16);
		assert.equal(raw.calls[0].destroyed, true);
	});

	test('a silent server times out to unknown', async (t) => {
		t.mock.timers.enable({ apis: ['setTimeout'] });
		const raw = fakeRaw('hang');
		const pending = wire.probePqWire(raw.connect, { host: '93.184.216.34', ms: wire.WIRE_MS });
		t.mock.timers.tick(wire.WIRE_MS);
		assert.deepEqual(await pending, { state: 'unknown', group: '' });
		assert.equal(raw.calls[0].destroyed, true);
	});

	test('readTlsGrade on OpenSSL 3.0 grades hybrid, classic and unknown from the raw hello', async () => {
		const run = async (rawReply, answer) => {
			const fake = fakeConnect(answer || modern());
			const raw = fakeRaw(rawReply);
			const out = await grade.readTlsGrade('shop.example.com', {
				connect: fake.connect,
				rawConnect: raw.connect,
				lookup: PUBLIC,
				versions: OLD_SSL,
			});
			return { out, raw, fake };
		};
		const hybrid = await run(serverHello({ retry: true, group: 0x11ec }));
		assert.deepEqual(hybrid.out.pq, { state: 'hybrid', group: 'X25519MLKEM768' });
		assert.equal(hybrid.out.handshakes, 4);
		assert.equal(hybrid.fake.calls.length, 3);
		assert.deepEqual((await run(serverHello({ group: 0x001d }))).out.pq, { state: 'classic', group: 'X25519' });
		const silent = await run('ECONNRESET');
		assert.deepEqual(silent.out.pq, { state: 'unknown', group: 'X25519' });
		const tls12 = await run(serverHello({ group: 0x001d }), () => ({ protocol: 'TLSv1.2', cipher: ECDHE_GCM }));
		assert.equal(tls12.raw.calls.length, 0, 'a server below TLS 1.3 is not sent the raw hello');
	});

	test('OpenSSL 3.5+ uses its own group list and sends no raw hello; a private address is never dialled', async () => {
		const fake = fakeConnect(modern());
		const raw = fakeRaw(serverHello({ group: 0x001d }));
		const out = await grade.readTlsGrade('shop.example.com', {
			connect: fake.connect,
			rawConnect: raw.connect,
			lookup: PUBLIC,
			versions: NEW_SSL,
		});
		assert.equal(raw.calls.length, 0);
		assert.equal(out.handshakes, 3);
		assert.deepEqual(out.pq, { state: 'classic', group: 'X25519' });
		await grade.readTlsGrade('intranet.example.com', {
			connect: fake.connect,
			rawConnect: raw.connect,
			lookup: async () => [{ address: '10.0.0.5', family: 4 }],
			versions: OLD_SSL,
		});
		assert.equal(raw.calls.length, 0);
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
			/^sec-(tls-(protocol|legacy|cipher|pq|ocsp|ipv6)|hsts-preload|dnssec)[.]/.test(id)
		);
		assert.equal(ids.length, 51);
		const slots = (text) => (String(text).match(/\{\w+\}/g) || []).sort().join(',');
		const old = Object.assign({}, base, {
			protocol: 'TLSv1.1',
			weak: { level: 'legacy', reasons: ['cbc', 'rsa'] },
			pq: { state: 'classic', group: 'X25519' },
			legacy: { TLSv1: 'accepted', 'TLSv1.1': 'accepted' },
			dnssec: { zone: 'example.com', state: 'unsigned' },
			ocsp: { state: 'missing', responder: 'http://ocsp.example.test' },
			ipv6: { state: 'mismatch', address: '2606:4700::1', protocol: 'TLSv1.1', ipv4: 'TLSv1.3', code: '' },
		});
		const down = Object.assign({}, base, { ipv6: { state: 'down', address: '2606:4700::1', code: 'ECONNREFUSED' } });
		const good = Object.assign({}, base, {
			ocsp: { state: 'stapled', responder: 'http://ocsp.example.test' },
			ipv6: { state: 'same', address: '2606:4700::1', protocol: 'TLSv1.3' },
		});
		const messages = collect(old, { hsts: 'max-age=1; preload' })
			.concat(collect(base, {}), collect(down, {}), collect(good, {}))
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

test.describe('OCSP stapling and IPv6 reachability (#4812)', () => {
	const V6 = '2606:4700:4700::1111';
	const BOTH = async () => [
		{ address: '93.184.216.34', family: 4 },
		{ address: V6, family: 6 },
	];
	const run = (answer, opts) => {
		const fake = fakeConnect(answer);
		const promise = grade.readTlsGrade(
			'shop.example.com',
			Object.assign({ connect: fake.connect, lookup: PUBLIC, versions: NEW_SSL }, opts)
		);
		return promise.then((out) => ({ out, fake }));
	};
	const tls13 = (extra) => (options) =>
		options.maxVersion
			? { error: 'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION' }
			: Object.assign({ protocol: 'TLSv1.3', cipher: TLS13, eph: { name: 'X25519' }, alpn: 'h2' }, extra);
	const collect = (g) => {
		const rows = [];
		grade.tlsGradeFindings(g, {}, (area, verdict, severity, key, title, evidence, fix) =>
			rows.push({ verdict, severity, key, title, evidence, fix })
		);
		return rows;
	};

	test('only the browser-like handshake asks for a stapled OCSP response', async () => {
		const { fake } = await run(tls13());
		assert.equal(fake.calls[0].requestOCSP, true);
		fake.calls.slice(1).forEach((call) => assert.equal(call.requestOCSP, undefined));
	});

	test('a staple is stapled; none from a certificate with a responder is missing; none without one is not needed', async () => {
		const stapled = await run(tls13({ staple: Buffer.from('der'), responder: 'http://ocsp.example.test' }));
		assert.deepEqual(stapled.out.ocsp, { state: 'stapled', responder: 'http://ocsp.example.test' });
		const missing = await run(tls13({ staple: null, responder: 'http://ocsp.example.test' }));
		assert.deepEqual(missing.out.ocsp, { state: 'missing', responder: 'http://ocsp.example.test' });
		const unneeded = await run(tls13({ staple: null }));
		assert.deepEqual(unneeded.out.ocsp, { state: 'unneeded', responder: '' });
		const silent = await run(tls13({ responder: 'http://ocsp.example.test' }));
		assert.equal(silent.out.ocsp.state, 'unknown', 'Node never reported, so nothing is claimed');
		assert.equal(grade.ocspState(true, ''), 'stapled');
		assert.equal(grade.ocspState(undefined, 'http://x'), 'unknown');
		assert.equal(grade.ocspResponder({}), '', 'a socket that cannot show the certificate names no responder');
		assert.equal(
			grade.ocspResponder({ getPeerCertificate: () => ({ infoAccess: { 'OCSP - URI': 'http://a' } }) }),
			'http://a'
		);
		assert.equal(
			grade.ocspResponder({
				getPeerCertificate: () => {
					throw new Error('closed');
				},
			}),
			''
		);
	});

	test('OCSP findings: pass when stapled, a low risk with a fix when missing, silent otherwise', () => {
		const stapled = collect({ ocsp: { state: 'stapled' } });
		assert.deepEqual(
			stapled.map((row) => [row.key, row.verdict, row.severity]),
			[['sec-tls-ocsp', 'pass', 'info']]
		);
		const [row] = collect({ ocsp: { state: 'missing', responder: 'http://ocsp.example.test' } });
		assert.deepEqual([row.key, row.verdict, row.severity], ['sec-tls-ocsp', 'risk', 'low']);
		assert.match(english(row.evidence), /names an OCSP responder \(http:\/\/ocsp\.example\.test\)/);
		assert.match(english(row.fix), /ssl_stapling on;/);
		assert.deepEqual(collect({ ocsp: { state: 'unneeded' } }), []);
		assert.deepEqual(collect({ ocsp: { state: 'unknown' } }), []);
		const kit = grade.tlsConfigSnippet({ ocsp: { state: 'missing' } }, '');
		assert.match(kit, /^ssl_stapling on;$/m);
		assert.match(kit, /^ssl_stapling_verify on;$/m);
		assert.equal(grade.tlsConfigSnippet({ ocsp: { state: 'stapled' } }, ''), '');
	});

	test('a host without AAAA is not probed over IPv6 and adds no finding', async () => {
		const { out, fake } = await run(tls13());
		assert.equal(out.ipv6.state, 'none');
		assert.equal(fake.calls.length, 3);
		assert.equal(out.handshakes, 3);
		assert.deepEqual(
			collect(out).filter((row) => row.key === 'sec-tls-ipv6'),
			[]
		);
	});

	test('AAAA from the lookup is dialled with the same hello, and the same protocol is a pass', async () => {
		const { out, fake } = await run(tls13(), { lookup: BOTH });
		assert.equal(fake.calls.length, 4);
		assert.equal(fake.calls[3].host, V6);
		assert.equal(fake.calls[3].servername, 'shop.example.com');
		assert.deepEqual(fake.calls[3].ALPNProtocols, ['h2', 'http/1.1']);
		assert.equal(fake.calls[3].requestOCSP, undefined);
		assert.equal(fake.calls[0].host, '93.184.216.34', 'the main handshake stays on IPv4');
		assert.equal(out.handshakes, 4);
		assert.deepEqual(out.ipv6, { state: 'same', address: V6, protocol: 'TLSv1.3', ipv4: 'TLSv1.3', code: '' });
		const [row] = collect(out).filter((item) => item.key === 'sec-tls-ipv6');
		assert.equal(row.verdict, 'pass');
		assert.equal(english(row.title), 'IPv6 (' + V6 + ') negotiates TLS 1.3, the same as IPv4');
	});

	test('the AAAA query is used when the lookup returned only IPv4 rows', async () => {
		const asked = [];
		const { out } = await run(tls13(), {
			resolve6: async (host) => {
				asked.push(host);
				return [V6.toUpperCase(), V6];
			},
		});
		assert.deepEqual(asked, ['shop.example.com']);
		assert.equal(out.ipv6.state, 'same');
		assert.equal(out.ipv6.address, V6.toLowerCase(), 'duplicates and case collapse to one address');
		const none = await run(tls13(), {
			resolve6: async () => {
				throw Object.assign(new Error('queryAaaa ENODATA'), { code: 'ENODATA' });
			},
		});
		assert.equal(none.out.ipv6.state, 'none');
	});

	test('a different protocol over IPv6 is a mismatch, medium when IPv6 is below TLS 1.2', async () => {
		const answer = (options) =>
			options.maxVersion
				? { error: 'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION' }
				: options.host === V6
					? { protocol: 'TLSv1.2', cipher: ECDHE_GCM }
					: tls13()(options);
		const { out } = await run(answer, { lookup: BOTH });
		assert.deepEqual(out.ipv6, { state: 'mismatch', address: V6, protocol: 'TLSv1.2', ipv4: 'TLSv1.3', code: '' });
		const [row] = collect(out).filter((item) => item.key === 'sec-tls-ipv6');
		assert.deepEqual([row.verdict, row.severity], ['risk', 'low']);
		assert.equal(
			english(row.evidence),
			'The IPv4 address negotiated TLS 1.3, but the IPv6 address ' +
				V6 +
				' negotiated TLS 1.2. Visitors on IPv6 get a different TLS setup, which usually means a second server or load balancer configured separately.'
		);
		const [old] = collect({ ipv6: { state: 'mismatch', address: V6, protocol: 'TLSv1', ipv4: 'TLSv1.3' } });
		assert.equal(old.severity, 'medium');
	});

	test('a refusal on IPv6 is down; no route or silence is unknown, never a finding', async () => {
		const failing = (code) => (options) => (options.host === V6 ? { error: code } : tls13()(options));
		const refused = await run(failing('ECONNREFUSED'), { lookup: BOTH });
		assert.equal(refused.out.ipv6.state, 'down');
		assert.equal(refused.out.ipv6.code, 'ECONNREFUSED');
		const [row] = collect(refused.out).filter((item) => item.key === 'sec-tls-ipv6');
		assert.deepEqual([row.verdict, row.severity], ['risk', 'medium']);
		assert.match(english(row.evidence), /failed \(ECONNREFUSED\)/);
		assert.equal((await run(failing('ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR'), { lookup: BOTH })).out.ipv6.state, 'down');
		for (const code of [
			'ENETUNREACH',
			'EHOSTUNREACH',
			'EADDRNOTAVAIL',
			'ETIMEDOUT',
			'ERR_SSL_NO_PROTOCOLS_AVAILABLE',
		]) {
			const { out } = await run(failing(code), { lookup: BOTH });
			assert.equal(out.ipv6.state, 'unknown', code);
			assert.deepEqual(
				collect(out).filter((item) => item.key === 'sec-tls-ipv6'),
				[],
				code
			);
		}
		const hung = await run((options) => (options.host === V6 ? { error: 'TIMEOUT' } : tls13()(options)), {
			lookup: BOTH,
		});
		assert.equal(hung.out.ipv6.state, 'unknown');
	});

	test('a private AAAA is never dialled', async () => {
		const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
		const { out, fake } = await run(tls13(), { lookup, resolve6: async () => ['fd00::1'] });
		assert.equal(out.ipv6.state, 'blocked');
		assert.equal(fake.calls.length, 3);
		assert.ok(fake.calls.every((call) => call.host === '93.184.216.34'));
		assert.deepEqual(
			collect(out).filter((row) => row.key === 'sec-tls-ipv6'),
			[]
		);
	});

	test('an IPv6-only host is reported as such with no second handshake, and an IP literal is not resolved', async () => {
		const v6only = await run(tls13(), { lookup: async () => [{ address: V6, family: 6 }] });
		assert.equal(v6only.out.ipv6.state, 'only');
		assert.equal(v6only.fake.calls.length, 3);
		assert.deepEqual(
			collect(v6only.out).filter((row) => row.key === 'sec-tls-ipv6'),
			[]
		);
		const fake = fakeConnect(tls13());
		const literal = await grade.readTlsGrade('93.184.216.34', {
			connect: fake.connect,
			lookup: async () => {
				throw new Error('literals are not looked up');
			},
			versions: NEW_SSL,
		});
		assert.equal(literal.ipv6.state, 'skipped');
		assert.equal(fake.calls.length, 3);
	});

	test('a halted review, or a dead IPv4 handshake, skips the IPv6 probe', async () => {
		let polls = 0;
		const { out, fake } = await run(tls13(), { lookup: BOTH, halt: () => ++polls > 3 });
		assert.equal(out.ipv6.state, 'skipped');
		assert.equal(fake.calls.length, 3);
		const dead = await run(() => ({ error: 'ECONNREFUSED' }), { lookup: BOTH });
		assert.equal(dead.out.skipped, 'handshake');
		assert.equal(dead.out.ipv6.state, 'skipped');
		assert.equal(dead.fake.calls.length, 1);
	});

	test('analyze turns extras.tlsGrade OCSP and IPv6 facts into Security findings', () => {
		const url = 'https://shop.example.com/';
		const html =
			'<!doctype html><html lang="en"><head><title>Shop</title></head><body><main><h1>Shop</h1></main></body></html>';
		const page = {
			url,
			path: '/',
			status: 200,
			ms: 120,
			depth: 0,
			inspect: core.analyzeHtml(html, { 'content-type': 'text/html' }, url),
		};
		const tlsGrade = {
			openssl: '3.5.1',
			protocol: 'TLSv1.3',
			cipher: 'TLS_AES_128_GCM_SHA256',
			weak: null,
			pq: { state: 'hybrid', group: 'X25519MLKEM768' },
			alpn: 'h2',
			legacy: { TLSv1: 'refused', 'TLSv1.1': 'refused' },
			ocsp: { state: 'missing', responder: 'http://ocsp.example.test' },
			ipv6: { state: 'down', address: V6, code: 'ECONNREFUSED' },
			dnssec: { zone: 'example.com', state: 'signed', keys: 2 },
		};
		const result = insights.analyze({ pages: [page], extras: { tlsGrade } });
		assert.equal(result.findings.find((item) => item.key === 'sec-tls-ocsp').verdict, 'risk');
		assert.equal(result.findings.find((item) => item.key === 'sec-tls-ipv6').verdict, 'risk');
		assert.match(result.fixkit.tlsConfig, /ssl_stapling on;/);
	});
});
