'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Pulse = require('../../functions/engagement-pulse');

const NOW = Date.parse('2026-11-29T18:00:00Z'); // 13:00 Bogotá — inside Mac window

test('mode kpi is yellow in dry run and red when paused', () => {
	assert.equal(Pulse.modeKpi(true, false).level, 'red');
	assert.equal(Pulse.modeKpi(false, false).level, 'yellow');
	assert.equal(Pulse.modeKpi(false, true).level, 'green');
});

test('scout kpi turns red after 90 minutes', () => {
	const ok = Pulse.scoutKpi({ at: new Date(NOW - 20 * 60000).toISOString() }, false, NOW);
	assert.equal(ok.level, 'green');
	const late = Pulse.scoutKpi({ at: new Date(NOW - 50 * 60000).toISOString() }, false, NOW);
	assert.equal(late.level, 'yellow');
	const dead = Pulse.scoutKpi({ at: new Date(NOW - 2 * 3600000).toISOString() }, true, NOW);
	assert.equal(dead.level, 'red');
});

test('mac kpi flags signed-out browser nets as yellow', () => {
	const mac = {
		at: new Date(NOW - 10 * 60000).toISOString(),
		signedIn: { x: true, linkedin: true, telegram: true, reddit: true, tiktok: true, facebook: true },
	};
	const twoOut = Pulse.macKpi(mac, NOW);
	assert.equal(twoOut.level, 'yellow');
	assert.match(twoOut.detail, /Instagram|Threads/i);
});

test('approval kpi goes red when expiry rate is high', () => {
	const red = Pulse.approvalKpi([], { drafted: 10, expired: 5 });
	assert.equal(red.level, 'red');
	const green = Pulse.approvalKpi([], { drafted: 10, expired: 0 });
	assert.equal(green.level, 'green');
});

test('build returns overall level and Ask-ready shape', () => {
	const pulse = Pulse.build({
		now: NOW,
		paused: false,
		live: false,
		stale: false,
		lastRun: { at: new Date(NOW - 15 * 60000).toISOString(), done: 2, dry: 5, posted: 1 },
		mac: {
			at: new Date(NOW - 12 * 60000).toISOString(),
			signedIn: {
				x: true,
				linkedin: true,
				facebook: true,
				instagram: false,
				threads: false,
				tiktok: true,
				telegram: true,
				reddit: true,
			},
		},
		reddit: { at: new Date(NOW - 20 * 60000).toISOString(), read: 4 },
		waiting: [],
		used: { mastodon: { like: 3, reply: 1 } },
		caps: { like: 60, reply: 15 },
		reportTotals: { drafted: 4, expired: 0, act_failed: 0 },
	});
	assert.equal(pulse.ok, true);
	assert.equal(pulse.mode, 'dry');
	assert.ok(['yellow', 'red'].includes(pulse.level));
	assert.ok(pulse.kpis.length >= 6);
	assert.ok(pulse.signedOut.includes('instagram'));
	assert.ok(pulse.signedOut.includes('threads'));
});
