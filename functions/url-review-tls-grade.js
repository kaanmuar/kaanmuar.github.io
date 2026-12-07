'use strict';

/* TLS and DNS hardening (#1124, slice 1): what SSL Labs, Hardenize and internet.nl read, done passively.
   - One normal handshake, offering what a browser offers (h2 and http/1.1 over ALPN, and X25519MLKEM768 when this
     runner's OpenSSL can offer it), reads the negotiated protocol, cipher, key-exchange group and ALPN protocol.
   - One handshake pinned to TLS 1.0 and one pinned to TLS 1.1 tell whether the server still accepts them. That is
     three handshakes per host at most, all to the one public address the host name resolved to (url-review-ip.js
     refuses private and reserved ones), each capped at HANDSHAKE_MS.
   - On an OpenSSL older than 3.5, a TLS 1.3 server also gets one raw ClientHello (url-review-tls-pq-wire.js) that
     lists X25519MLKEM768 first with only an X25519 key share; the reply to it is read and the socket destroyed, so
     it is a fourth connection but never a fourth handshake (#4803).
   - HSTS preload readiness is read from the Strict-Transport-Security header the review already fetched.
   - DNSSEC: the zone's DNSKEY asked of 1.1.1.1 over DoH with DO set. AD means signed and validated; SERVFAIL that
     turns into an answer with CD set means the chain is broken.
   Post-quantum key exchange is read from the negotiated group when OpenSSL could offer it (3.5 or later), else from
   that raw hello; when neither answers, a classical group says nothing about the server, so the state is "unknown"
   and findings say it was not checked (#4794). Anything that does not answer in time is "skipped" or "unknown",
   never an error. Runs in Node (Cloud Functions), not in a Worker: request.cf there describes the visitor, not the
   reviewed host. */

const tls = require('tls');
const net = require('net');
const dns = require('dns').promises;
const { ipBlocked } = require('./url-review-ip');
const { say } = require('./url-review-findings-en');
const { probePqWire } = require('./url-review-tls-pq-wire');

const HANDSHAKE_MS = 4000;
const DOH_MS = 3000;
const DOH_URL = 'https://cloudflare-dns.com/dns-query';
const PRELOAD_AGE = 31536000;
const LEGACY = ['TLSv1', 'TLSv1.1'];
const RANK = { SSLv3: 0, TLSv1: 1, 'TLSv1.1': 2, 'TLSv1.2': 3, 'TLSv1.3': 4 };
const PQ_GROUPS = 'X25519MLKEM768:X25519:P-256:P-384';
const PROTOCOL_NAME = {
	SSLv3: 'SSL 3.0',
	TLSv1: 'TLS 1.0',
	'TLSv1.1': 'TLS 1.1',
	'TLSv1.2': 'TLS 1.2',
	'TLSv1.3': 'TLS 1.3',
};

// This runner's OpenSSL would not send the hello at all, so the server was never asked.
const CLIENT_REFUSED = new Set([
	'ERR_SSL_NO_PROTOCOLS_AVAILABLE',
	'ERR_SSL_NO_CIPHERS_AVAILABLE',
	'ERR_SSL_NO_CIPHER_MATCH',
	'ERR_TLS_INVALID_PROTOCOL_VERSION',
	'ERR_TLS_PROTOCOL_VERSION_CONFLICT',
]);

const protocolName = (protocol) => PROTOCOL_NAME[protocol] || String(protocol || '');

// OpenSSL 3.5 is the first release that offers X25519MLKEM768 by default.
function opensslOffersMlkem(version) {
	const parts = String(version || '').match(/^(\d+)\.(\d+)/);
	if (!parts) return false;
	const major = Number(parts[1]);
	return major > 3 || (major === 3 && Number(parts[2]) >= 5);
}

/* cipher: socket.getCipher() ({ name, standardName, version }). Returns null for a sound AEAD suite, else
   { level: 'broken' | 'legacy', reasons } with reasons from null, export, rc4, des (broken) and cbc, rsa (legacy:
   CBC mode, or static RSA key exchange without forward secrecy). */
function cipherWeakness(cipher) {
	const standard = String((cipher && cipher.standardName) || '').toUpperCase();
	const openssl = String((cipher && cipher.name) || '').toUpperCase();
	const both = standard + ' ' + openssl;
	if (!standard && !openssl) return null;
	if (/^TLS_(AES|CHACHA20)_/.test(standard || openssl)) return null;
	const reasons = [];
	if (/NULL/.test(both)) reasons.push('null');
	if (/EXP/.test(both)) reasons.push('export');
	if (/RC4/.test(both)) reasons.push('rc4');
	if (/DES/.test(both)) reasons.push('des');
	const broken = reasons.length > 0;
	const aead = standard ? /_GCM_|_CCM|CHACHA20/.test(standard) : /GCM|CCM|CHACHA20/.test(openssl);
	if (!aead && !broken) reasons.push('cbc');
	const staticRsa = standard ? /^TLS_RSA_/.test(standard) : !/^(ECDHE|DHE|EDH)-/.test(openssl);
	if (staticRsa) reasons.push('rsa');
	if (!reasons.length) return null;
	return { level: broken ? 'broken' : 'legacy', reasons };
}

/* eph: socket.getEphemeralKeyInfo(). Hybrid when the group carries ML-KEM; classic only when this OpenSSL offered
   ML-KEM and the server picked something else; unknown otherwise. */
function pqState(eph, opensslVersion) {
	const group = String((eph && eph.name) || '');
	if (/MLKEM|KYBER/i.test(group)) return { state: 'hybrid', group };
	if (!group || !opensslOffersMlkem(opensslVersion)) return { state: 'unknown', group };
	return { state: 'classic', group };
}

/* value: the Strict-Transport-Security header. hstspreload.org asks for max-age >= 31536000, includeSubDomains
   and preload. Returns null without a header. */
function hstsPreload(value) {
	if (!value) return null;
	const parts = String(value)
		.split(';')
		.map((part) => part.trim().toLowerCase());
	const age = Number((String(value).match(/max-age\s*=\s*"?(\d+)/i) || [])[1]);
	const includeSubDomains = parts.includes('includesubdomains');
	const preload = parts.includes('preload');
	const missing = [];
	if (!(age >= PRELOAD_AGE)) missing.push('maxAge');
	if (!includeSubDomains) missing.push('includeSubDomains');
	if (!preload) missing.push('preload');
	return { age: isNaN(age) ? 0 : age, includeSubDomains, preload, ready: !missing.length, missing };
}

const altSvcH3 = (value) => /(^|[\s,])h3(-\d+)?\s*=/i.test(String(value || ''));

/* A legacy probe: accepted when the pinned handshake completed, refused when the server answered with an alert or
   hung up, unknown when this runner could not ask or nothing came back in time. */
function legacyVerdict(result, version) {
	if (!result) return 'unknown';
	if (result.ok) return result.protocol === version ? 'accepted' : 'refused';
	if (CLIENT_REFUSED.has(result.code)) return 'unknown';
	if (/^ERR_SSL_/.test(result.code || '') || result.code === 'ECONNRESET') return 'refused';
	return 'unknown';
}

function handshake(connect, options, ms) {
	return new Promise((resolve) => {
		let socket = null;
		let settled = false;
		const finish = (value) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			try {
				if (socket) socket.destroy();
			} catch (error) {
				/* already closed */
			}
			resolve(value);
		};
		const timer = setTimeout(() => finish({ ok: false, code: 'TIMEOUT' }), ms);
		try {
			socket = connect(Object.assign({ port: 443, rejectUnauthorized: false }, options), () =>
				finish({
					ok: true,
					protocol: socket.getProtocol(),
					cipher: socket.getCipher(),
					eph: typeof socket.getEphemeralKeyInfo === 'function' ? socket.getEphemeralKeyInfo() : null,
					alpn: socket.alpnProtocol || '',
				})
			);
			socket.on('error', (error) => finish({ ok: false, code: (error && error.code) || 'ERR' }));
		} catch (error) {
			finish({ ok: false, code: (error && error.code) || 'ERR' });
		}
	});
}

async function publicAddress(hostname, lookup) {
	const host = String(hostname || '')
		.toLowerCase()
		.replace(/^\[|\]$/g, '')
		.replace(/\.$/, '');
	if (net.isIP(host)) {
		if (ipBlocked(host)) throw new Error('private address');
		return host;
	}
	const rows = await lookup(host);
	if (!rows || !rows.length) throw new Error('no address');
	if (rows.some((row) => ipBlocked(row.address))) throw new Error('private address');
	return (rows.find((row) => row.family === 4) || rows[0]).address;
}

// One DoH question as JSON. Null when the resolver did not answer.
async function dohAsk(name, type, flags, fetchImpl, ms) {
	if (typeof fetchImpl !== 'function') return null;
	try {
		const query = '?name=' + encodeURIComponent(name) + '&type=' + type + (flags.cd ? '&cd=1' : '') + '&do=1';
		const res = await fetchImpl(DOH_URL + query, {
			headers: { accept: 'application/dns-json' },
			signal: AbortSignal.timeout(ms || DOH_MS),
		});
		if (!res || !res.ok) return null;
		const data = await res.json();
		if (!data || typeof data.Status !== 'number') return null;
		return {
			status: data.Status,
			ad: data.AD === true,
			keys: (Array.isArray(data.Answer) ? data.Answer : []).filter((row) => row && row.type === 48).length,
		};
	} catch (error) {
		return null;
	}
}

/* zone: the registrable domain. Returns { zone, state: 'signed' | 'unsigned' | 'broken' | 'skipped', keys }. */
async function readDnssec(zone, fetchImpl) {
	const name = String(zone || '')
		.toLowerCase()
		.replace(/\.$/, '');
	if (!name || net.isIP(name)) return { zone: name, state: 'skipped', keys: 0 };
	const asked = await dohAsk(name, 'DNSKEY', {}, fetchImpl);
	if (!asked) return { zone: name, state: 'skipped', keys: 0 };
	if (asked.status === 0) return { zone: name, state: asked.ad ? 'signed' : 'unsigned', keys: asked.keys };
	if (asked.status !== 2) return { zone: name, state: 'skipped', keys: 0 };
	const unchecked = await dohAsk(name, 'DNSKEY', { cd: true }, fetchImpl);
	return { zone: name, state: unchecked && unchecked.status === 0 ? 'broken' : 'skipped', keys: 0 };
}

/* hostname: the reviewed host. opts: { zone, halt, connect, rawConnect, lookup, fetch, versions } (the last five for
   tests).
   Returns the facts tlsGradeFindings reads; skipped names the step that stopped the TLS part, if any. */
async function readTlsGrade(hostname, opts) {
	const o = opts || {};
	const connect = o.connect || tls.connect;
	const lookup = o.lookup || ((host) => dns.lookup(host, { all: true, verbatim: true }));
	const halt = typeof o.halt === 'function' ? o.halt : () => false;
	const openssl = String((o.versions || process.versions).openssl || '');
	const offersPq = opensslOffersMlkem(openssl);
	const out = {
		openssl,
		protocol: '',
		cipher: '',
		weak: null,
		pq: { state: 'unknown', group: '' },
		alpn: '',
		legacy: { TLSv1: 'unknown', 'TLSv1.1': 'unknown' },
		handshakes: 0,
		skipped: '',
		dnssec: { zone: o.zone || '', state: 'skipped', keys: 0 },
	};
	const dnssecJob = readDnssec(o.zone, o.fetch || global.fetch).catch(() => out.dnssec);
	let pinned = '';
	try {
		pinned = await publicAddress(hostname, lookup);
	} catch (error) {
		out.skipped = 'address';
	}
	const servername = net.isIP(String(hostname || '')) ? undefined : String(hostname || '').replace(/\.$/, '');
	if (pinned && !halt()) {
		const main = await handshake(
			connect,
			Object.assign(
				{ host: pinned, servername, ALPNProtocols: ['h2', 'http/1.1'] },
				offersPq ? { ecdhCurve: PQ_GROUPS } : {}
			),
			HANDSHAKE_MS
		);
		out.handshakes += 1;
		if (!main.ok) out.skipped = 'handshake';
		else {
			out.protocol = String(main.protocol || '');
			out.cipher = String((main.cipher && (main.cipher.standardName || main.cipher.name)) || '');
			out.weak = cipherWeakness(main.cipher);
			out.pq = pqState(main.eph, openssl);
			out.alpn = main.alpn;
			if (!offersPq && out.protocol === 'TLSv1.3' && !halt()) {
				const wire = await probePqWire(o.rawConnect, { host: pinned, servername, ms: HANDSHAKE_MS });
				out.handshakes += 1;
				if (wire.state !== 'unknown') out.pq = wire;
			}
			for (const version of LEGACY) {
				if (out.protocol === version) out.legacy[version] = 'accepted';
				else if (!halt()) {
					const probe = await handshake(
						connect,
						{
							host: pinned,
							servername,
							minVersion: version,
							maxVersion: version,
							ciphers: 'DEFAULT:@SECLEVEL=0',
						},
						HANDSHAKE_MS
					);
					out.handshakes += 1;
					out.legacy[version] = legacyVerdict(probe, version);
				}
			}
		}
	} else if (pinned) out.skipped = 'halted';
	out.dnssec = await dnssecJob;
	return out;
}

/* grade: readTlsGrade's answer (or null). headers: { hsts, altSvc } from the start page. add: insights' add(). */
function tlsGradeFindings(grade, headers, add) {
	const g = grade || {};
	const hdr = headers || {};
	if (g.protocol) {
		const notes = [];
		if (g.pq && g.pq.state === 'unknown')
			notes.push(say('sec-tls-protocol.pqUnknown', { openssl: g.openssl || 'unknown' }));
		if (g.alpn === 'h2') notes.push(say('sec-tls-protocol.h2'));
		if (altSvcH3(hdr.altSvc)) notes.push(say('sec-tls-protocol.h3'));
		const evidence = say('sec-tls-protocol.evidence', {
			protocol: protocolName(g.protocol),
			cipher: g.cipher || 'unknown',
			group: (g.pq && g.pq.group) || 'unknown',
			notes: { items: notes, sep: '' },
		});
		if ((RANK[g.protocol] == null ? 4 : RANK[g.protocol]) < RANK['TLSv1.2'])
			add(
				'Security',
				'fail',
				'high',
				'sec-tls-protocol',
				say('sec-tls-protocol.old.title', { protocol: protocolName(g.protocol) }),
				evidence,
				say('sec-tls-protocol.old.fix'),
				{ effort: 'hours' }
			);
		else
			add(
				'Security',
				'pass',
				'info',
				'sec-tls-protocol',
				say('sec-tls-protocol.pass.title', { protocol: protocolName(g.protocol) }),
				evidence,
				''
			);
	}
	const legacy = g.legacy || {};
	const accepted = LEGACY.filter((version) => legacy[version] === 'accepted');
	if (accepted.length)
		add(
			'Security',
			'risk',
			'medium',
			'sec-tls-legacy',
			say('sec-tls-legacy.title', { list: { items: accepted.map(protocolName), join: 'and' } }),
			say('sec-tls-legacy.evidence', { list: { items: accepted.map(protocolName), join: 'and' } }),
			say('sec-tls-legacy.fix'),
			{ effort: 'minutes' }
		);
	else if (LEGACY.every((version) => legacy[version] === 'refused'))
		add(
			'Security',
			'pass',
			'info',
			'sec-tls-legacy',
			say('sec-tls-legacy.pass.title'),
			say('sec-tls-legacy.pass.evidence'),
			''
		);
	if (g.weak && g.weak.reasons && g.weak.reasons.length) {
		const broken = g.weak.level === 'broken';
		add(
			'Security',
			broken ? 'fail' : 'risk',
			broken ? 'high' : 'low',
			'sec-tls-cipher',
			say('sec-tls-cipher.title', { cipher: g.cipher }),
			say('sec-tls-cipher.evidence', {
				list: { items: g.weak.reasons.map((reason) => say('sec-tls-cipher.reason.' + reason)), sep: '; ' },
			}),
			say('sec-tls-cipher.fix'),
			{ effort: 'hours' }
		);
	}
	if (g.pq && g.pq.state === 'hybrid')
		add('Security', 'pass', 'info', 'sec-tls-pq', say('sec-tls-pq.pass.title', { group: g.pq.group }), '', '');
	else if (g.pq && g.pq.state === 'classic')
		add(
			'Security',
			'risk',
			'low',
			'sec-tls-pq',
			say('sec-tls-pq.title'),
			say('sec-tls-pq.evidence', { group: g.pq.group }),
			say('sec-tls-pq.fix'),
			{ effort: 'hours' }
		);
	else if (g.pq && g.pq.state === 'unknown')
		add(
			'Security',
			'person',
			'info',
			'sec-tls-pq',
			say('sec-tls-pq.unknown.title'),
			say('sec-tls-pq.unknown.evidence', { openssl: g.openssl || 'unknown' }),
			''
		);
	const preload = hstsPreload(hdr.hsts);
	if (preload && preload.ready)
		add('Security', 'pass', 'info', 'sec-hsts-preload', say('sec-hsts-preload.pass.title'), '', '');
	else if (preload && preload.preload)
		add(
			'Security',
			'risk',
			'low',
			'sec-hsts-preload',
			say('sec-hsts-preload.title'),
			say('sec-hsts-preload.evidence', {
				list: { items: preload.missing.map((item) => say('sec-hsts-preload.missing.' + item)), join: 'and' },
			}),
			say('sec-hsts-preload.fix'),
			{ effort: 'minutes' }
		);
	const sec = g.dnssec || {};
	const zone = sec.zone || '';
	if (sec.state === 'signed')
		add('Security', 'pass', 'info', 'sec-dnssec', say('sec-dnssec.pass.title', { zone }), '', '');
	else if (sec.state === 'unsigned')
		add(
			'Security',
			'risk',
			'low',
			'sec-dnssec',
			say('sec-dnssec.title', { zone }),
			say('sec-dnssec.evidence', { zone }),
			say('sec-dnssec.fix'),
			{ effort: 'minutes' }
		);
	else if (sec.state === 'broken')
		add(
			'Security',
			'fail',
			'high',
			'sec-dnssec',
			say('sec-dnssec.broken.title', { zone }),
			say('sec-dnssec.broken.evidence', { zone }),
			say('sec-dnssec.broken.fix'),
			{ effort: 'minutes' }
		);
}

/* The fix-kit server snippet: lines for whatever the grade found open. "" when nothing is. */
function tlsConfigSnippet(grade, hsts) {
	const g = grade || {};
	const legacy = LEGACY.some((version) => (g.legacy || {})[version] === 'accepted');
	const oldProtocol = g.protocol && RANK[g.protocol] != null && RANK[g.protocol] < RANK['TLSv1.2'];
	const weak = !!(g.weak && g.weak.reasons && g.weak.reasons.length);
	const classic = !!(g.pq && g.pq.state === 'classic');
	const preload = hstsPreload(hsts);
	const wantPreload = !!(preload && preload.preload && !preload.ready);
	if (!legacy && !oldProtocol && !weak && !classic && !wantPreload) return '';
	const lines = ['# nginx: put inside the server { listen 443 ssl; ... } block, test with nginx -t, then reload.'];
	if (legacy || oldProtocol) lines.push('ssl_protocols TLSv1.2 TLSv1.3;');
	if (weak || legacy || oldProtocol)
		lines.push(
			'ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305;',
			'ssl_prefer_server_ciphers off;'
		);
	if (classic) lines.push('# Needs OpenSSL 3.5 or later.', 'ssl_ecdh_curve X25519MLKEM768:X25519:prime256v1;');
	if (wantPreload)
		lines.push('add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;');
	lines.push('', '# Behind a CDN, set the same in its dashboard: minimum TLS version 1.2, TLS 1.3 on.');
	return lines.concat('').join('\n');
}

module.exports = {
	HANDSHAKE_MS,
	PRELOAD_AGE,
	opensslOffersMlkem,
	cipherWeakness,
	pqState,
	hstsPreload,
	altSvcH3,
	legacyVerdict,
	handshake,
	publicAddress,
	readDnssec,
	readTlsGrade,
	tlsGradeFindings,
	tlsConfigSnippet,
};
