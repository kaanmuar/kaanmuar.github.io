/**
 * Wompi webhook handler — pure logic shared by Firebase Functions (prod) and local stub (W13).
 * @module functions/wompi-webhook
 */
'use strict';

const VALID_EVENTS = new Set(['transaction.updated', 'transaction.created']);

/**
 * Encode Pro checkout reference carrying Firebase Auth uid (stub-friendly).
 * @param {string} uid
 * @returns {string}
 */
function proReferenceForUid(uid) {
	const id = String(uid || 'anon').trim() || 'anon';
	return `pulsoloto-pro|uid:${id}`;
}

/**
 * @param {string} reference
 * @returns {string}
 */
function uidFromReference(reference) {
	const ref = String(reference || '');
	const pipe = ref.match(/(?:^|\|)uid:([^|]+)/i);
	if (pipe) return pipe[1].trim();
	const legacy = ref.match(/^pl-stub-uid-(.+)$/i);
	if (legacy) return legacy[1].trim();
	return `uid-stub-${ref.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) || 'unknown'}`;
}

/**
 * @param {*} body
 * @returns {string|null}
 */
function validateWompiEventShape(body) {
	if (!body || typeof body !== 'object') return 'invalid_body';
	if (typeof body.event !== 'string' || !body.event.trim()) return 'missing_event';
	if (!VALID_EVENTS.has(body.event)) return 'unsupported_event';
	const tx = body.data?.transaction;
	if (!tx || typeof tx !== 'object') return 'missing_transaction';
	if (typeof tx.id !== 'string' || !tx.id.trim()) return 'missing_transaction_id';
	if (typeof tx.status !== 'string' || !tx.status.trim()) return 'missing_transaction_status';
	if (typeof tx.reference !== 'string' || !tx.reference.trim()) return 'missing_transaction_reference';
	return null;
}

/**
 * Normalize inbound webhook / replay body into Wompi event shape when only ids are sent.
 * @param {*} body
 * @param {{ id: string, status: string, reference: string, amount_in_cents?: number }|null} record
 * @returns {object}
 */
function normalizeWompiEventBody(body, record) {
	if (body?.data?.transaction?.id && body?.data?.transaction?.status && body?.data?.transaction?.reference) {
		return body;
	}
	if (!record) return body;
	return {
		event: typeof body?.event === 'string' ? body.event : 'transaction.updated',
		data: {
			transaction: {
				id: record.id,
				status: record.status,
				reference: record.reference,
				amount_in_cents: record.amount_in_cents,
				currency: 'COP',
			},
		},
	};
}

/**
 * @param {*} body — Wompi `transaction.updated` payload
 * @returns {{ ok: boolean, event?: string, error?: string, instruct: object|null }}
 */
function handleWompiEvent(body) {
	const shapeErr = validateWompiEventShape(body);
	if (shapeErr) {
		return { ok: false, error: shapeErr, instruct: null };
	}

	const tx = body.data.transaction;
	const status = String(tx.status).toUpperCase();
	const uid = uidFromReference(tx.reference);
	const txnId = tx.id;

	if (status === 'APPROVED') {
		return {
			ok: true,
			event: body.event,
			instruct: {
				activatePro: true,
				uid,
				planId: 'pro',
				txnId,
				reference: tx.reference,
				amountCop: typeof tx.amount_in_cents === 'number' ? Math.round(tx.amount_in_cents / 100) : undefined,
			},
		};
	}

	return {
		ok: false,
		event: body.event,
		instruct: {
			activatePro: false,
			uid,
			reason: status,
			txnId,
			reference: tx.reference,
		},
	};
}

module.exports = {
	handleWompiEvent,
	validateWompiEventShape,
	uidFromReference,
	proReferenceForUid,
	normalizeWompiEventBody,
	VALID_EVENTS,
};
