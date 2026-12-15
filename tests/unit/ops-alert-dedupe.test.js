const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../../functions/ops-alert-dedupe');

const NOW = Date.parse('2026-12-14T16:00:00Z');

test('decide: first alert sends; same job inside cooldown suppresses', () => {
	assert.equal(D.decide(null, null, NOW).send, true);
	const sent = { lastSentAt: new Date(NOW).toISOString(), occurrenceCount: 1 };
	const again = D.decide(sent, sent, NOW + 10 * 60000);
	assert.equal(again.send, false);
	assert.equal(again.reason, 'job_cooldown');
});

test('decide: after cooldown, send again', () => {
	const sent = { lastSentAt: new Date(NOW).toISOString() };
	const later = D.decide(sent, sent, NOW + D.DEFAULT_COOLDOWN_MS + 1);
	assert.equal(later.send, true);
});

test('gate: repeated crashes same job within 60m send once', async () => {
	const store = D.memoryStore();
	const fp1 = D.crashFingerprint('jarvisWatch', 'run-1', 1);
	const fp2 = D.crashFingerprint('jarvisWatch', 'run-2', 2);
	const jobKey = D.jobCooldownKey('crash', 'jarvisWatch');
	const a = await D.gate(store, {
		fingerprint: fp1,
		jobKey,
		job: 'jarvisWatch',
		runId: 'run-1',
		fencingToken: 1,
		why: 'oom',
		now: NOW,
	});
	const b = await D.gate(store, {
		fingerprint: fp2,
		jobKey,
		job: 'jarvisWatch',
		runId: 'run-2',
		fencingToken: 2,
		why: 'oom again',
		now: NOW + 5 * 60000,
	});
	assert.equal(a.send, true);
	assert.equal(b.send, false);
	assert.equal(b.reason, 'job_cooldown');
});

test('crashFingerprint differs by runId/fencing', () => {
	assert.notEqual(D.crashFingerprint('j', 'a', 1), D.crashFingerprint('j', 'b', 1));
	assert.notEqual(D.crashFingerprint('j', 'a', 1), D.crashFingerprint('j', 'a', 2));
});
