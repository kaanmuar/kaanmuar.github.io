const test = require('node:test');
const assert = require('node:assert/strict');
const daily = require('../../scripts/community-daily');

test('digest summarizes four agents', () => {
	const pack = {
		day: '2026-12-12',
		scout: {
			eligibleInWindow: 2,
			pendingHuman: 1,
			secrets: { QIITA_TOKEN_ES: true, DEVTO_API_KEY: true },
		},
		composer: { count: 3, ai: false },
		studio: { cards: [{ cardOk: true }, { cardOk: false }], missingSlots: ['en/banners'] },
		publisher: { actions: [{ ready: true }, { ready: false }] },
	};
	const text = daily.digest(pack);
	assert.match(text, /4 agents/);
	assert.match(text, /Composer: 3 packs/);
	assert.match(text, /1\/2 cards ok/);
	assert.match(text, /1\/2 workflows ready/);
});

test('publisher never lists auto-submit', () => {
	const pub = daily.publisher(Date.now(), {
		secrets: { QIITA_TOKEN_ES: true, DEVTO_API_KEY: false, QIITA_TOKEN: false, DEVTO_API_KEY_ES: false },
		pendingHuman: 0,
	});
	assert.ok(pub.never.includes('auto-submit-hn'));
	assert.ok(pub.actions.some((a) => a.workflow === 'qiita.yml' && a.ready));
	assert.ok(pub.actions.some((a) => a.workflow === 'devto.yml' && !a.ready));
});
