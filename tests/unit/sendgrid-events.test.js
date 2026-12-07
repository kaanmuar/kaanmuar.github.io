'use strict';
/* #4666 SendGrid Event Webhook: normalize + verify seams. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const events = require('../../functions/sendgrid-events');
const secrets = require('../../functions/secrets');

test('sendgrid-events: ALERT_EVENTS mark bounce, dropped, spamreport', () => {
	assert.equal(events.isAlert('bounce'), true);
	assert.equal(events.isAlert('dropped'), true);
	assert.equal(events.isAlert('spamreport'), true);
	assert.equal(events.isAlert('delivered'), false);
	assert.equal(events.isAlert('open'), false);
});

test('sendgrid-events: normalize one event into the Firestore shape', () => {
	const row = events.normalize({
		email: 'Owner@Example.com',
		timestamp: 1733280000,
		event: 'bounce',
		sg_event_id: 'sg_evt_1',
		sg_message_id: 'filterdrecv-abc',
		reason: '550 5.7.1 Blocked - see https://www.spamcop.net/bl.shtml',
		status: '5.7.1',
		ip: '149.72.40.63',
		category: ['url-review-owner', 'face'],
	});
	assert.deepEqual(row, {
		id: 'sg_evt_1',
		event: 'bounce',
		email: 'owner@example.com',
		ts: '2024-12-04T02:40:00.000Z',
		sgMessageId: 'filterdrecv-abc',
		reason: '550 5.7.1 Blocked - see https://www.spamcop.net/bl.shtml',
		status: '5.7.1',
		ip: '149.72.40.63',
		url: '',
		category: ['url-review-owner', 'face'],
		isAlert: true,
	});
});

test('sendgrid-events: normalize falls back to message+event+ts id and string category', () => {
	const row = events.normalize({
		email: 'a@b.co',
		timestamp: 100,
		event: 'open',
		sg_message_id: 'm1',
		category: 'canary',
		url: 'https://example.com/x',
	});
	assert.equal(row.id, 'm1_open_100');
	assert.equal(row.isAlert, false);
	assert.deepEqual(row.category, ['canary']);
	assert.equal(row.url, 'https://example.com/x');
});

test('sendgrid-events: docRows skips junk and keeps only known event names', () => {
	const rows = events.docRows([
		{ email: 'a@b.co', timestamp: 1, event: 'delivered', sg_event_id: 'd1' },
		{ email: 'a@b.co', timestamp: 2, event: 'not-a-real-event', sg_event_id: 'x' },
		null,
		{ email: 'a@b.co', timestamp: 3, event: 'bounce', sg_event_id: 'b1', reason: 'bad' },
	]);
	assert.equal(rows.length, 2);
	assert.equal(rows[0].event, 'delivered');
	assert.equal(rows[1].isAlert, true);
});

test('sendgrid-events: verifySignature accepts a valid ECDSA payload', () => {
	const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
	const raw = Buffer.from(JSON.stringify([{ event: 'delivered', email: 'a@b.co', timestamp: 1 }]));
	const timestamp = '1733280000';
	const signature = crypto
		.createSign('SHA256')
		.update(timestamp)
		.update(raw)
		.sign(privateKey)
		.toString('base64');
	const pem = publicKey.export({ type: 'spki', format: 'pem' });
	assert.equal(events.verifySignature(pem, raw, signature, timestamp), true);
	assert.equal(events.verifySignature(pem, raw, 'bad', timestamp), false);
	assert.equal(events.verifySignature(pem, Buffer.from('[]'), signature, timestamp), false);
});

test('sendgrid-events: verifySignature accepts SendGrid-style verification key (base64 DER)', () => {
	const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
	const der = publicKey.export({ type: 'spki', format: 'der' });
	const verificationKey = der.toString('base64');
	const raw = Buffer.from('[{"event":"bounce"}]');
	const timestamp = '42';
	const signature = crypto.createSign('SHA256').update(timestamp).update(raw).sign(privateKey).toString('base64');
	assert.equal(events.verifySignature(verificationKey, raw, signature, timestamp), true);
});

test('sendgrid-events: handle stores rows when signature is valid', async () => {
	const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
	const body = [
		{
			email: 'canary@carlosandmunoz.com',
			timestamp: 1733280000,
			event: 'bounce',
			sg_event_id: 'sg_store_1',
			reason: 'SpamCop',
			category: ['mail-canary'],
		},
	];
	const raw = Buffer.from(JSON.stringify(body));
	const timestamp = '1733280000';
	const signature = crypto
		.createSign('SHA256')
		.update(timestamp)
		.update(raw)
		.sign(privateKey)
		.toString('base64');
	const pem = publicKey.export({ type: 'spki', format: 'pem' });
	const saved = [];
	const store = {
		async set(id, row) {
			saved.push({ id, row });
		},
	};
	const out = await events.handle(
		{
			method: 'POST',
			rawBody: raw,
			body,
			get: (h) =>
				h.toLowerCase() === 'x-twilio-email-event-webhook-signature'
					? signature
					: h.toLowerCase() === 'x-twilio-email-event-webhook-timestamp'
						? timestamp
						: '',
		},
		{ publicKey: pem, store, now: 1733280000000 }
	);
	assert.equal(out.status, 204);
	assert.equal(saved.length, 1);
	assert.equal(saved[0].id, 'sg_store_1');
	assert.equal(saved[0].row.isAlert, true);
	assert.equal(saved[0].row.email, 'canary@carlosandmunoz.com');
});

test('sendgrid-events: handle refuses bad method or bad signature', async () => {
	const bad = await events.handle({ method: 'GET', rawBody: Buffer.from('[]'), get: () => '' }, {});
	assert.equal(bad.status, 405);
	const unauth = await events.handle(
		{
			method: 'POST',
			rawBody: Buffer.from('[]'),
			body: [],
			get: () => 'x',
		},
		{ publicKey: 'not-a-key' }
	);
	assert.equal(unauth.status, 403);
});

test('secrets: sendgridEvents lists the webhook public key', () => {
	assert.ok(secrets.sendgridEvents.includes('SENDGRID_WEBHOOK_PUBLIC_KEY'));
});
