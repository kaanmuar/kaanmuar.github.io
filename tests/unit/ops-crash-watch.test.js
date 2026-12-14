const test = require('node:test');
const assert = require('node:assert/strict');
const crash = require('../../functions/ops-crash-watch');

const NOW = Date.parse('2026-12-14T16:00:00Z');

test('startedAt newer than endedAt past crash window is a crash', () => {
	const runs = {
		jarvisWatch: {
			startedAt: '2026-12-14T15:05:13.982Z',
			endedAt: '2026-12-11T04:05:51.863Z',
			ok: true,
			note: 'stale note from last ok run',
		},
	};
	const out = crash.run({ runs, now: NOW, jobs: ['jarvisWatch'], crashAfterMs: 45 * 60000 });
	assert.equal(out.crashed.length, 1);
	assert.equal(out.crashed[0].job, 'jarvisWatch');
	assert.match(out.note, /jarvisWatch/);
});

test('fresh start inside the crash window is not a crash yet', () => {
	const runs = {
		jarvisWatch: {
			startedAt: '2026-12-14T15:50:00.000Z',
			endedAt: '2026-12-11T04:05:51.863Z',
			ok: true,
		},
	};
	const out = crash.run({ runs, now: NOW, jobs: ['jarvisWatch'], crashAfterMs: 45 * 60000 });
	assert.deepEqual(out.crashed, []);
	assert.equal(out.note, 'no crashes');
});

test('finished run with endedAt after startedAt is healthy', () => {
	const runs = {
		jarvisWatch: {
			startedAt: '2026-12-14T15:05:00.000Z',
			endedAt: '2026-12-14T15:05:45.000Z',
			ok: true,
			note: 'ok',
		},
	};
	assert.deepEqual(crash.run({ runs, now: NOW, jobs: ['jarvisWatch'] }).crashed, []);
});

test('lease path: expired running lease past crash window is a crash with fingerprint', () => {
	const runs = {
		jarvisWatch: {
			status: 'running',
			runId: 'run-x',
			fencingToken: 3,
			startedAt: '2026-12-14T14:00:00.000Z',
			leaseExpiresAt: '2026-12-14T14:03:00.000Z',
			endedAt: '',
		},
	};
	const out = crash.run({ runs, now: NOW, jobs: ['jarvisWatch'], crashAfterMs: 45 * 60000 });
	assert.equal(out.crashed.length, 1);
	assert.equal(out.crashed[0].runId, 'run-x');
	assert.equal(out.crashed[0].fencingToken, 3);
	assert.equal(out.crashed[0].fingerprint, crash.crashFingerprint('jarvisWatch', 'run-x', 3));
});

test('lease path: heartbeating job with future leaseExpiresAt is not a crash', () => {
	const runs = {
		jarvisWatch: {
			status: 'running',
			runId: 'run-live',
			fencingToken: 1,
			startedAt: '2026-12-14T14:00:00.000Z',
			leaseExpiresAt: '2026-12-14T16:05:00.000Z',
			endedAt: '',
		},
	};
	assert.deepEqual(crash.run({ runs, now: NOW, jobs: ['jarvisWatch'] }).crashed, []);
});
