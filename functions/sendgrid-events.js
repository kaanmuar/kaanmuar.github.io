'use strict';
/* SendGrid Event Webhook (#4666): ECDSA verify + normalize to Firestore email_events rows.
   Headers: X-Twilio-Email-Event-Webhook-Signature / -Timestamp over timestamp+rawBody.
   Public key is either PEM or the base64 verification key from SendGrid Mail Settings. */
const crypto = require('crypto');

const KNOWN = new Set([
	'processed',
	'dropped',
	'delivered',
	'deferred',
	'bounce',
	'open',
	'click',
	'spamreport',
	'unsubscribe',
	'group_unsubscribe',
	'group_resubscribe',
]);

const ALERT = new Set(['bounce', 'dropped', 'spamreport']);

const SIG = 'x-twilio-email-event-webhook-signature';
const TS = 'x-twilio-email-event-webhook-timestamp';

const isAlert = (event) => ALERT.has(String(event || '').toLowerCase());

function asBuffer(raw) {
	if (Buffer.isBuffer(raw)) return raw;
	if (raw == null) return null;
	if (typeof raw === 'string') return Buffer.from(raw);
	if (raw instanceof Uint8Array) return Buffer.from(raw);
	return null;
}

/** Turn SendGrid's base64 verification key or a PEM into a KeyObject. */
function publicKeyObject(publicKey) {
	const raw = String(publicKey || '').trim();
	if (!raw) return null;
	if (raw.includes('BEGIN PUBLIC KEY')) {
		return crypto.createPublicKey(raw);
	}
	return crypto.createPublicKey({ key: Buffer.from(raw, 'base64'), format: 'der', type: 'spki' });
}

function verifySignature(publicKey, rawBody, signature, timestamp) {
	const body = asBuffer(rawBody);
	if (!body || !signature || !timestamp) return false;
	let key;
	try {
		key = publicKeyObject(publicKey);
	} catch (error) {
		return false;
	}
	if (!key) return false;
	try {
		return crypto
			.createVerify('SHA256')
			.update(String(timestamp))
			.update(body)
			.verify(key, Buffer.from(String(signature), 'base64'));
	} catch (error) {
		return false;
	}
}

function categoriesOf(ev) {
	const c = ev && ev.category;
	if (Array.isArray(c)) return c.map((x) => String(x || '')).filter(Boolean).slice(0, 8);
	if (c == null || c === '') return [];
	return [String(c)].slice(0, 8);
}

function normalize(ev) {
	const event = String((ev && ev.event) || '')
		.toLowerCase()
		.trim();
	const tsSec = Number(ev && ev.timestamp) || 0;
	const sgEventId = String((ev && ev.sg_event_id) || '').trim();
	const sgMessageId = String((ev && ev.sg_message_id) || '').trim();
	const id = sgEventId || [sgMessageId || 'no-id', event || 'unknown', String(tsSec || 0)].join('_');
	return {
		id: id.slice(0, 200),
		event,
		email: String((ev && ev.email) || '')
			.toLowerCase()
			.trim(),
		ts: tsSec ? new Date(tsSec * 1000).toISOString() : '',
		sgMessageId: sgMessageId.slice(0, 200),
		reason: String((ev && (ev.reason || ev.response)) || '').slice(0, 500),
		status: String((ev && ev.status) || '').slice(0, 40),
		ip: String((ev && ev.ip) || '').slice(0, 64),
		url: String((ev && ev.url) || '').slice(0, 500),
		category: categoriesOf(ev),
		isAlert: isAlert(event),
	};
}

function docRows(list) {
	const out = [];
	for (const ev of Array.isArray(list) ? list : []) {
		if (!ev || typeof ev !== 'object') continue;
		const row = normalize(ev);
		if (!KNOWN.has(row.event)) continue;
		out.push(row);
	}
	return out;
}

/**
 * Handle one Event Webhook POST.
 * opts: { publicKey, store: { set(id, row) }, now }
 * Returns { status, state, count? }.
 */
async function handle(req, opts) {
	const o = opts || {};
	if (!req || req.method !== 'POST') return { status: 405, state: 'method' };
	const get = typeof req.get === 'function' ? (n) => req.get(n) : (n) => (req.headers || {})[n];
	const signature = String(get(SIG) || get('X-Twilio-Email-Event-Webhook-Signature') || '');
	const timestamp = String(get(TS) || get('X-Twilio-Email-Event-Webhook-Timestamp') || '');
	const raw = asBuffer(req.rawBody);
	if (!raw || !signature || !timestamp) return { status: 401, state: 'missing' };
	if (!verifySignature(o.publicKey, raw, signature, timestamp)) return { status: 403, state: 'bad-sig' };

	const rows = docRows(Array.isArray(req.body) ? req.body : []);
	const store = o.store;
	if (store && typeof store.set === 'function') {
		const nowIso = new Date(o.now || Date.now()).toISOString();
		for (const row of rows) {
			await store.set(row.id, Object.assign({}, row, { createdAt: nowIso }));
		}
	}
	return { status: 204, state: 'ok', count: rows.length };
}

module.exports = {
	ALERT_EVENTS: ALERT,
	KNOWN_EVENTS: KNOWN,
	isAlert,
	verifySignature,
	normalize,
	docRows,
	handle,
	headers: { signature: SIG, timestamp: TS },
};
