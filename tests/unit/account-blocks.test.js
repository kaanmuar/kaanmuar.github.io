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

function ipDb(cidrs, state) {
	return {
		collection: (name) => ({
			limit: () => ({
				get: async () => {
					assert.equal(name, 'blocked_ips');
					if (state && state.fail) throw new Error('down');
					return { docs: cidrs.map((cidr) => ({ data: () => ({ cidr }) })) };
				},
			}),
		}),
	};
}

test('requests from a blocked network are refused, also with a forged forwarded entry (#5468)', async () => {
	const db = ipDb(['203.0.113.7', '2001:db8:1:2::/64', 'not-an-ip', '0.0.0.0/0', '::/0']);
	const at = Date.now() + 10 * 60 * 1000;
	const from = (forwarded, ip) => blocks.ipBlocked(db, { headers: { 'x-forwarded-for': forwarded }, ip }, at);
	assert.equal(await from('203.0.113.7'), true);
	assert.equal(await from('8.8.8.8, 203.0.113.7', '8.8.8.8'), true);
	assert.equal(await from('', '::ffff:203.0.113.7'), true);
	assert.equal(await from('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), true);
	assert.equal(await from('2001:db8:1:3::1'), false);
	assert.equal(await from('203.0.113.8'), false);
	assert.equal(await from(''), false);
	assert.equal(await blocks.ipBlocked(db, undefined, at), false);
});

test('a failed network list read keeps the last list and does not block everyone (#5468)', async () => {
	const start = Date.now() + 60 * 60 * 1000;
	const req = (ip) => ({ headers: {}, ip });
	assert.equal(await blocks.ipBlocked(ipDb(['203.0.113.7']), req('203.0.113.7'), start), true);
	const down = ipDb([], { fail: true });
	assert.equal(await blocks.ipBlocked(down, req('203.0.113.7'), start + 120000), true);
	assert.equal(await blocks.ipBlocked(down, req('203.0.113.8'), start + 240000), false);
});

test('the review gate, message form, booking and past re-runs use the block lists (#5468)', () => {
	const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../functions/index.js'), 'utf8');
	const part = (from, to) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));
	assert.match(part('async function refuseBlockedReviewRequest', '\n}\n'), /accountBlocks\.ipBlocked\(db, req\)/);
	assert.match(part('async function bookCall', '\n}\n'), /accountBlocks\.ipBlocked\(db, req\)/);
	assert.match(part('exports.submitGuardedForm', '\n);\n'), /accountBlocks\.ipBlocked\(getFirestore\(\)/);
	const rerun = part('async function pastRerunReviews', '\n}\n');
	assert.ok(rerun.indexOf('accountBlocks.isBlocked(blockStore, claimed.email)') !== -1);
	assert.ok(rerun.indexOf('accountBlocks.isBlocked') < rerun.indexOf('reviewSiteOnce('));
});
