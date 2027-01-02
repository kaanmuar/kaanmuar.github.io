'use strict';

const assert = require('assert');
const {
	handleWompiEvent,
	validateWompiEventShape,
	uidFromReference,
	proReferenceForUid,
} = require('../../functions/wompi-webhook');

function approvedBody(overrides = {}) {
	return {
		event: 'transaction.updated',
		data: {
			transaction: {
				id: 'wompi-stub-j13',
				status: 'APPROVED',
				reference: proReferenceForUid('pl_j13_user'),
				amount_in_cents: 1290000,
				...overrides,
			},
		},
	};
}

function run() {
	assert.strictEqual(uidFromReference('pulsoloto-pro|uid:abc123'), 'abc123');
	assert.strictEqual(proReferenceForUid('abc123'), 'pulsoloto-pro|uid:abc123');
	assert.strictEqual(validateWompiEventShape(approvedBody()), null);

	const approved = handleWompiEvent(approvedBody());
	assert.strictEqual(approved.ok, true);
	assert.strictEqual(approved.instruct.activatePro, true);
	assert.strictEqual(approved.instruct.uid, 'pl_j13_user');
	assert.strictEqual(approved.instruct.txnId, 'wompi-stub-j13');
	assert.strictEqual(approved.instruct.planId, 'pro');

	const declined = handleWompiEvent(approvedBody({ status: 'DECLINED', id: 'wompi-stub-declined' }));
	assert.strictEqual(declined.ok, false);
	assert.strictEqual(declined.instruct.activatePro, false);
	assert.strictEqual(declined.instruct.reason, 'DECLINED');
	assert.strictEqual(declined.instruct.uid, 'pl_j13_user');

	const bad = handleWompiEvent({ event: 'transaction.updated' });
	assert.strictEqual(bad.ok, false);
	assert.strictEqual(bad.error, 'missing_transaction');

	console.log('wompi-webhook.test.js OK');
}

run();
