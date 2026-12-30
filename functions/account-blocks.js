'use strict';
/*
 * Blocked accounts (#5438). A blocked address, and every alias of it, cannot sign in, keep a session, send a message,
 * rating, issue report, booking or review, or open a report. The seeded addresses are blocked even when Firestore has
 * no row; more addresses are blocked by a `blocked_senders/<address>` row (the same list the contact forms already read).
 * A row may also carry `users: [email, ...]`, the accounts that belong to that blocked address; each of those is blocked too.
 * The owner is never blocked.
 *
 * Blocked networks (#5468) live in `blocked_ips/<any id>` as `{ cidr: '203.0.113.7' | '2001:db8::/64' }`. They stay in
 * Firestore because this repo is public. Functions are called on Google's domain, so Cloudflare rules do not cover them.
 */

const net = require('node:net');
const { canonicalEmail } = require('./url-review-email-canonical');

const COLLECTION = 'blocked_senders';
const OWNER = 'kaanmuar@gmail.com';
// Ginna's accounts (#5438).
const SEEDED = ['gicohiro@gmail.com', 'ingsofgicohiro@gmail.com', 'gina.higuera@cun.edu.co'];
const SEEDED_KEYS = new Set(SEEDED.map((e) => canonicalEmail(e)));
const BLOCKED_MESSAGE = 'This account is blocked.';

const EMAIL_FIELDS = new Set([
	'email',
	'emails',
	'clientEmail',
	'to',
	'from',
	'recipient',
	'recipients',
	'sender',
	'ownerEmail',
	'askerEmail',
	'contactEmail',
	'customerEmail',
	'userEmail',
]);
const SESSION_FIELDS = new Set(['session', 'sessionToken']);

function keyOf(email) {
	const key = canonicalEmail(email);
	return key && key.indexOf('/') === -1 ? key : '';
}

function seeded(email) {
	const key = keyOf(email);
	return !!key && key !== OWNER && SEEDED_KEYS.has(key);
}

async function readRow(store, id) {
	if (!store || !id || typeof store.get !== 'function') return null;
	try {
		return (await store.get(COLLECTION, id)) || null;
	} catch (error) {
		return null;
	}
}

/** True when this address is a blocked account or an alias of one. */
async function isBlocked(store, email) {
	const raw = String(email || '')
		.trim()
		.toLowerCase();
	const key = keyOf(raw);
	if (!key || key === OWNER) return false;
	if (SEEDED_KEYS.has(key)) return true;
	if (await readRow(store, key)) return true;
	if (raw !== key && raw.indexOf('/') === -1 && (await readRow(store, raw))) return true;
	if (store && typeof store.get === 'function') {
		try {
			const account = await store.get('url_review_accounts', key);
			if (account && account.blocked === true) return true;
			if (raw !== key) {
				const other = await store.get('url_review_accounts', raw);
				if (other && other.blocked === true) return true;
			}
		} catch (error) {}
	}
	// Users listed on a seeded account's row are blocked with it.
	for (const owner of SEEDED_KEYS) {
		const row = await readRow(store, owner);
		const users = row && Array.isArray(row.users) ? row.users : [];
		if (users.some((u) => keyOf(u) === key)) return true;
	}
	return false;
}

function blockedFailure() {
	return { ok: false, status: 403, error: BLOCKED_MESSAGE, code: 'blocked', blocked: true, signIn: true, locked: true };
}

/** Emails named in a request body or query, under the identity fields. */
function emailsIn(value, out, depth) {
	const found = out || [];
	const level = depth || 0;
	if (!value || level > 3 || found.length > 20) return found;
	if (Array.isArray(value)) {
		for (const item of value.slice(0, 20)) emailsIn(item, found, level + 1);
		return found;
	}
	if (typeof value !== 'object') return found;
	for (const [k, v] of Object.entries(value)) {
		if (EMAIL_FIELDS.has(k)) {
			const list = Array.isArray(v) ? v : [v];
			for (const item of list.slice(0, 20)) {
				const text = item && typeof item === 'object' ? item.email : item;
				if (typeof text === 'string' && text.indexOf('@') !== -1) found.push(text);
				else if (item && typeof item === 'object') emailsIn(item, found, level + 1);
			}
		} else if (v && typeof v === 'object') {
			emailsIn(v, found, level + 1);
		}
		if (found.length > 20) break;
	}
	return found;
}

function sessionsIn(value) {
	const out = [];
	if (!value || typeof value !== 'object') return out;
	for (const k of SESSION_FIELDS) {
		const v = value[k];
		if (typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)) out.push(v);
	}
	return out;
}

/**
 * Whether a request carries a blocked identity: an email in its body or query, a blocked session, or a report id
 * whose owner is blocked. `lookupSession(id)` and `lookupReport(id)` are optional.
 */
async function requestBlocked(store, req, opts) {
	const o = opts || {};
	const body = req && req.body && typeof req.body === 'object' ? req.body : {};
	const query = req && req.query && typeof req.query === 'object' ? req.query : {};
	const emails = emailsIn(body, []).concat(emailsIn(query, []));
	for (const email of emails) {
		if (await isBlocked(store, email)) return true;
	}
	const sessions = sessionsIn(body).concat(sessionsIn(query));
	if (sessions.length && typeof o.sessionEmail === 'function') {
		for (const s of sessions) {
			const email = await o.sessionEmail(s);
			if (email && (await isBlocked(store, email))) return true;
		}
	}
	if (typeof o.reportEmail === 'function') {
		const ids = new Set();
		for (const src of [body, query]) {
			for (const k of ['id', 'reportId', 'reviewId', 'runId']) {
				const v = src[k];
				if (typeof v === 'string' && /^[a-f0-9]{16,64}$/.test(v)) ids.add(v);
			}
		}
		for (const id of Array.from(ids).slice(0, 4)) {
			const email = await o.reportEmail(id);
			if (email && (await isBlocked(store, email))) return true;
		}
	}
	return false;
}

const IP_COLLECTION = 'blocked_ips';
const IP_CACHE_MS = 60 * 1000;
let ipCache = { at: 0, list: null };

/** A net.BlockList from `cidr` strings; entries that do not parse are skipped. */
function ipList(cidrs) {
	const list = new net.BlockList();
	for (const cidr of cidrs || []) {
		const [address, prefix] = String(cidr || '')
			.trim()
			.split('/');
		const version = net.isIP(address);
		if (!version) continue;
		const type = version === 6 ? 'ipv6' : 'ipv4';
		if (prefix === undefined) {
			list.addAddress(address, type);
			continue;
		}
		const bits = Number(prefix);
		// A very wide range is a typo that would lock out whole countries.
		if (!/^\d{1,3}$/.test(prefix) || bits > (version === 6 ? 128 : 32) || bits < (version === 6 ? 32 : 16)) continue;
		list.addSubnet(address, bits, type);
	}
	return list;
}

/** Every address on the request. The caller can forge the first forwarded entry, so all of them are checked. */
function requestIps(req) {
	const forwarded = String((req && req.headers && req.headers['x-forwarded-for']) || '').split(',');
	return forwarded
		.concat((req && req.ip) || '')
		.map((ip) => ip.trim().replace(/^::ffff:(?=\d+\.)/i, ''))
		.filter((ip) => net.isIP(ip));
}

/** True when the request comes from a blocked network. A failed read keeps the last list and never blocks everyone. */
async function ipBlocked(db, req, now) {
	const ips = requestIps(req);
	if (!ips.length) return false;
	const at = now || Date.now();
	if (!ipCache.list || at - ipCache.at > IP_CACHE_MS) {
		try {
			const snap = await db.collection(IP_COLLECTION).limit(500).get();
			ipCache = { at, list: ipList(snap.docs.map((doc) => (doc.data() || {}).cidr)) };
		} catch (error) {
			console.error('Blocked-network list failed:', error && error.message);
			ipCache = { at, list: ipCache.list || ipList([]) };
		}
	}
	return ips.some((ip) => ipCache.list.check(ip, net.isIP(ip) === 6 ? 'ipv6' : 'ipv4'));
}

/** Recipients of a SendGrid message that are blocked by the seeded list. */
function mailBlocked(to) {
	return [].concat(to || []).some((t) => seeded(t && typeof t === 'object' ? t.email : t));
}

/** A Firestore-backed store with the same shape url-review-auth uses. */
function firestoreStore(db) {
	return {
		async get(col, id) {
			const snap = await db.collection(col).doc(id).get();
			return snap.exists ? snap.data() || {} : null;
		},
	};
}

module.exports = {
	firestoreStore,
	COLLECTION,
	SEEDED,
	BLOCKED_MESSAGE,
	keyOf,
	seeded,
	isBlocked,
	blockedFailure,
	emailsIn,
	sessionsIn,
	requestBlocked,
	mailBlocked,
	ipList,
	requestIps,
	ipBlocked,
};
