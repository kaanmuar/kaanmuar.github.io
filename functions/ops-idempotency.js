'use strict';
/*
 * Ops idempotency for GHA callbacks, Cloud Tasks, Ask mutations (#5283).
 * Same claim / runOnce / lease pattern as webhook-idempotency (#3837); separate
 * collection so payment webhooks stay isolated. Doc id = scope + '-' + sha256(scope:key).
 */

const crypto = require('node:crypto');
const webhookIdem = require('./webhook-idempotency');

const COLLECTION = 'ops_idempotency';
const LEASE_MS = webhookIdem.LEASE_MS;
const KEEP_DAYS = 90;
const SCOPES = new Set(['gha', 'task', 'ask', 'ops']);

function sha(text, size) {
	return crypto
		.createHash('sha256')
		.update(String(text))
		.digest('hex')
		.slice(0, size || 32);
}

/** Build a stable key. Returns null if scope/key unusable. */
function key(scope, idempotencyKey) {
	const s = String(scope || '')
		.toLowerCase()
		.replace(/[^a-z]/g, '')
		.slice(0, 12);
	const k = String(idempotencyKey || '')
		.trim()
		.slice(0, 200);
	if (!SCOPES.has(s) || !k) return null;
	return {
		scope: s,
		idempotencyKey: k,
		docId: s + '-' + sha(s + ':' + k),
		// Shape compatible with webhook decide() which expects provider/mode/source/eventId/type
		provider: s,
		mode: 'live',
		source: 'id',
		eventId: k.slice(0, 80),
		type: 'ops',
	};
}

const firestoreStore = (db) => webhookIdem.firestoreStore(db, COLLECTION);
const memoryStore = () => webhookIdem.memoryStore();

async function runOnce(store, scopeKey, apply, opts) {
	if (!scopeKey) return { state: 'invalid', value: undefined };
	return webhookIdem.runOnce(store, scopeKey, apply, opts);
}

module.exports = {
	COLLECTION,
	LEASE_MS,
	KEEP_DAYS,
	SCOPES,
	key,
	runOnce,
	claim: webhookIdem.claim,
	finish: webhookIdem.finish,
	firestoreStore,
	memoryStore,
};
