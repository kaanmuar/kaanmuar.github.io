const test = require('node:test');
const assert = require('node:assert/strict');
const auth = require('../../functions/url-review-auth');
const blocks = require('../../functions/account-blocks');

const DEVICE = 'a'.repeat(64);
const GINNA = ['gicohiro@gmail.com', 'ingsofgicohiro@gmail.com', 'gina.higuera@cun.edu.co'];

test('Ginna accounts and their aliases are blocked; other accounts are not (#5438)', async () => {
	const store = auth.memoryStore();
	for (const email of GINNA.concat(['G.I.C.O.H.I.R.O+qa@googlemail.com', 'INGSOFGICOHIRO+x@gmail.com'])) {
		assert.equal(await blocks.isBlocked(store, email), true, email);
	}
	for (const email of ['kaanmuar@gmail.com', 'ana@example.com', 'notgicohiro@gmail.com', 'someone@cun.edu.co']) {
		assert.equal(await blocks.isBlocked(store, email), false, email);
	}
	await store.set('blocked_senders', 'linked@example.com', { blockedAt: new Date() });
	assert.equal(await blocks.isBlocked(store, 'Linked+1@example.com'), true);
	await store.set('blocked_senders', 'gicohiro@gmail.com', { users: ['helper@example.org'] });
	assert.equal(await blocks.isBlocked(store, 'helper@example.org'), true);
});

test('blocked accounts cannot start or finish a sign-in (#5438)', async () => {
	const store = auth.memoryStore();
	for (const email of GINNA) {
		const started = await auth.startEmail(store, { email, deviceKey: DEVICE, ip: '1.1.1.1' });
		assert.equal(started.ok, false);
		assert.equal(started.status, 403);
		assert.equal(started.code, 'blocked');
		const opened = await auth.openSession(store, { email, provider: 'email', deviceHash: auth.deviceHash(DEVICE) });
		assert.equal(opened.ok, false);
		assert.equal(opened.code, 'blocked');
	}
	assert.equal(store.cols.get('url_review_sessions') ? store.cols.get('url_review_sessions').size : 0, 0);
	const ok = await auth.startEmail(store, { email: 'ana@example.com', deviceKey: DEVICE, ip: '1.1.1.1' });
	assert.equal(ok.ok, true);
});

test('a session opened before the block stops working (#5438)', async () => {
	const store = auth.memoryStore();
	const session = 'c'.repeat(64);
	await store.set('url_review_sessions', auth.sha256Hex(session), {
		email: 'gicohiro@gmail.com',
		deviceHash: auth.deviceHash(DEVICE),
		expiresAt: new Date(Date.now() + 3600000).toISOString(),
	});
	const checked = await auth.checkSession(store, { session, deviceKey: DEVICE });
	assert.equal(checked.ok, false);
	assert.equal(checked.code, 'blocked');
	assert.equal(await store.get('url_review_sessions', auth.sha256Hex(session)), null);
});

test('a blocked account cannot open its report (#5438)', async () => {
	const store = auth.memoryStore();
	const row = { email: 'ingsofgicohiro@gmail.com', report: { host: 'example.com' }, paid: true };
	const access = await auth.reportAccess(store, {}, row, true);
	assert.equal(access.ok, false);
	assert.equal(access.code, 'blocked');
});

test('requests naming a blocked address or carrying its session are refused (#5438)', async () => {
	const store = auth.memoryStore();
	assert.equal(await blocks.requestBlocked(store, { body: { email: 'gicohiro@gmail.com' } }), true);
	assert.equal(await blocks.requestBlocked(store, { query: { email: 'gina.higuera@cun.edu.co' } }), true);
	assert.equal(await blocks.requestBlocked(store, { body: { email: 'ana@example.com' } }), false);
	assert.equal(
		await blocks.requestBlocked(
			store,
			{ body: { session: 'd'.repeat(64) } },
			{ sessionEmail: async () => 'ingsofgicohiro@gmail.com' }
		),
		true
	);
	assert.equal(
		await blocks.requestBlocked(
			store,
			{ body: { id: 'ab'.repeat(16) } },
			{ reportEmail: async () => 'gicohiro@gmail.com' }
		),
		true
	);
	assert.equal(blocks.mailBlocked('gicohiro@gmail.com'), true);
	assert.equal(blocks.mailBlocked({ email: 'kaanmuar@gmail.com' }), false);
});
