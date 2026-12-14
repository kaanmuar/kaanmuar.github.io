const test = require('node:test');
const assert = require('node:assert/strict');
const fanout = require('../../functions/ops-fanout');
const kill = require('../../functions/ops-kill-switch');
const push = require('../../functions/ops-push-budget');
const scouts = require('../../functions/jarvis-scouts');

test('fanout enqueue local mode runs handler', async () => {
	const out = await fanout.enqueue({
		scope: 'watch',
		key: 'uptime',
		handler: async (p) => ({ ok: true, p }),
		payload: { a: 1 },
	});
	assert.equal(out.mode, 'local');
	assert.equal(out.value.ok, true);
	assert.equal(fanout.takeChunk([1, 2, 3, 4], 2).length, 2);
});

test('kill-switch: missing row enabled; enabled:false disables', () => {
	const settings = kill.normalize({
		scouts: { hound: { enabled: false, tokenCap: 100 } },
		jobs: { jarvisWatch: { enabled: false } },
	});
	assert.equal(kill.scoutEnabled(settings, 'tool'), true);
	assert.equal(kill.scoutEnabled(settings, 'hound'), false);
	assert.equal(kill.jobEnabled(settings, 'jarvisWatch'), false);
	assert.equal(kill.underCap(settings, 'hound', 50), true);
	assert.equal(kill.underCap(settings, 'hound', 100), false);
});

test('push budget: third alert ok, fourth deferred', () => {
	let state = null;
	const now = Date.parse('2026-12-14T12:00:00Z');
	for (let i = 0; i < 3; i++) {
		const d = push.decide(state, { kind: 'alert', now });
		assert.equal(d.send, true);
		state = d.state;
	}
	const blocked = push.decide(state, { kind: 'alert', now });
	assert.equal(blocked.send, false);
	assert.equal(blocked.deferTo, 'opsWatchdog');
});

test('neverRunPastCadence lists never_run scouts with cadence', () => {
	const rows = scouts.neverRunPastCadence([
		{ scout: 'hound', status: 'never_run', label: 'Hound' },
		{ scout: 'tool', status: 'ok', label: 'Tool' },
	]);
	assert.equal(rows.length, 1);
	assert.equal(rows[0].scout, 'hound');
});

test('runbookRows covers BOOTSTRAP scouts', () => {
	const rows = scouts.runbookRows(
		[{ job: 'issueReportsScout', cron: '0 */4 * * *' }],
		[{ scout: 'issue-reports', status: 'ok' }]
	);
	assert.ok(rows.some((r) => r.scout === 'issue-reports' && r.cron));
	assert.ok(rows.length >= 10);
});
