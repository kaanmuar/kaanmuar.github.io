'use strict';

/* Post-quantum probe for an OpenSSL that cannot offer X25519MLKEM768 itself (#4803).
   A raw TLS 1.3 ClientHello lists X25519MLKEM768, X25519 and secp256r1 in supported_groups, in that order, but
   carries only an X25519 key_share (32 random bytes; no ML-KEM key material is made up). A server that wants the
   hybrid group answers with a HelloRetryRequest selecting 0x11EC; one that is happy with X25519 answers with a
   ServerHello. Both are plaintext, so the socket is destroyed as soon as that first record is read and the
   handshake is never completed. Anything else (alert, TLS 1.2 reply, garbage, silence) stays "unknown". */

const net = require('net');
const crypto = require('crypto');

const GROUP_HYBRID = 0x11ec;
const GROUP_X25519 = 0x001d;
const GROUP_P256 = 0x0017;
const GROUP_NAME = { [GROUP_HYBRID]: 'X25519MLKEM768', [GROUP_X25519]: 'X25519', [GROUP_P256]: 'prime256v1' };
const OFFERED = [GROUP_HYBRID, GROUP_X25519, GROUP_P256];
const HRR_RANDOM = 'cf21ad74e59a6111be1d8c021e65b891c2a211167abb8c5e079e09e2c8a8339c';
const WIRE_MS = 4000;
const MAX_RECORD = 16384 + 5;

const u8 = (n) => Buffer.from([n & 0xff]);
const u16 = (n) => Buffer.from([(n >> 8) & 0xff, n & 0xff]);
const u24 = (n) => Buffer.from([(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
const vec16 = (body) => Buffer.concat([u16(body.length), body]);
const extension = (type, body) => Buffer.concat([u16(type), vec16(body)]);

/* servername: the host name for SNI ('' for an IP literal). random(n) is crypto.randomBytes in production.
   Returns one TLS record holding the ClientHello. */
function buildClientHello(servername, random) {
	const rand = random || crypto.randomBytes;
	const name = Buffer.from(String(servername || ''), 'ascii');
	const extensions = [];
	if (name.length) extensions.push(extension(0, vec16(Buffer.concat([u8(0), vec16(name)]))));
	extensions.push(
		extension(10, vec16(Buffer.concat(OFFERED.map(u16)))),
		extension(13, vec16(Buffer.concat([0x0403, 0x0804, 0x0401, 0x0503, 0x0805, 0x0501, 0x0806, 0x0601].map(u16)))),
		extension(43, Buffer.concat([u8(2), u16(0x0304)])),
		extension(51, vec16(Buffer.concat([u16(GROUP_X25519), vec16(rand(32))])))
	);
	const body = Buffer.concat([
		u16(0x0303),
		rand(32),
		u8(32),
		rand(32),
		vec16(Buffer.concat([0x1301, 0x1302, 0x1303].map(u16))),
		Buffer.from([1, 0]),
		vec16(Buffer.concat(extensions)),
	]);
	const handshake = Buffer.concat([u8(1), u24(body.length), body]);
	return Buffer.concat([Buffer.from([0x16, 0x03, 0x01]), vec16(handshake)]);
}

/* buffer: bytes read so far. Returns null while the first record is incomplete, else
   { state: 'hybrid' | 'classic' | 'unknown', group }. */
function parseServerHello(buffer) {
	const unknown = { state: 'unknown', group: '' };
	if (!buffer || buffer.length < 5) return null;
	if (buffer[0] !== 0x16) return unknown;
	const length = buffer.readUInt16BE(3);
	if (length > MAX_RECORD) return unknown;
	if (buffer.length < 5 + length) return null;
	const rec = buffer.subarray(5, 5 + length);
	try {
		if (rec[0] !== 2) return unknown;
		const hello = rec.subarray(4, 4 + rec.readUIntBE(1, 3));
		const random = hello.subarray(2, 34);
		let at = 34;
		at += 1 + hello[at];
		at += 3;
		const end = at + 2 + hello.readUInt16BE(at);
		at += 2;
		let version = 0;
		let group = 0;
		while (at + 4 <= end) {
			const type = hello.readUInt16BE(at);
			const size = hello.readUInt16BE(at + 2);
			if (at + 4 + size > end) return unknown;
			if (type === 43 && size === 2) version = hello.readUInt16BE(at + 4);
			if (type === 51 && size >= 2) group = hello.readUInt16BE(at + 4);
			at += 4 + size;
		}
		if (version !== 0x0304 || !group) return unknown;
		if (group === GROUP_HYBRID) return { state: 'hybrid', group: GROUP_NAME[group] };
		if (random.toString('hex') === HRR_RANDOM) return unknown;
		if (group === GROUP_X25519 || group === GROUP_P256) return { state: 'classic', group: GROUP_NAME[group] };
		return unknown;
	} catch (error) {
		return unknown;
	}
}

/* connect: net.connect or a stand-in. options: { host, servername, ms, random }. host is the already-pinned public
   address. Always resolves, never rejects. */
function probePqWire(connect, options) {
	const o = options || {};
	return new Promise((resolve) => {
		let socket = null;
		let settled = false;
		let received = Buffer.alloc(0);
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
		const none = { state: 'unknown', group: '' };
		const timer = setTimeout(() => finish(none), o.ms || WIRE_MS);
		try {
			socket = (connect || net.connect)({ host: o.host, port: 443 }, () => {
				try {
					socket.write(buildClientHello(o.servername, o.random));
				} catch (error) {
					finish(none);
				}
			});
			socket.on('data', (chunk) => {
				received = Buffer.concat([received, chunk]);
				const result = parseServerHello(received);
				if (result) finish(result);
			});
			socket.on('error', () => finish(none));
			socket.on('close', () => finish(none));
		} catch (error) {
			finish(none);
		}
	});
}

module.exports = { WIRE_MS, buildClientHello, parseServerHello, probePqWire };
