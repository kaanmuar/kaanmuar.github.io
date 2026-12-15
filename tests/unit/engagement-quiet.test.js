'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Quiet = require('../../scripts/engagement-browser/quiet');

test('idleSecondsWanted defaults to 120 s', () => {
	assert.equal(Quiet.idleSecondsWanted({}, {}), Quiet.IDLE_DEFAULT_S);
});

test('idleSecondsWanted respects quiet:false and env/config', () => {
	assert.equal(Quiet.idleSecondsWanted({ quiet: false }, {}), 0);
	assert.equal(Quiet.idleSecondsWanted({}, { ENGAGEMENT_IDLE_SECONDS: '0' }), 0);
	assert.equal(Quiet.idleSecondsWanted({ idleSeconds: 90 }, {}), 90);
	assert.equal(Quiet.idleSecondsWanted({ idleSeconds: 90 }, { ENGAGEMENT_IDLE_SECONDS: '30' }), 30);
});

test('isSafeAppName blocks Chrome and injection', () => {
	assert.equal(Quiet.isSafeAppName('Cursor'), true);
	assert.equal(Quiet.isSafeAppName('Google Chrome'), false);
	assert.equal(Quiet.isSafeAppName('Chromium'), false);
	assert.equal(Quiet.isSafeAppName('Foo"; beep'), false);
	assert.equal(Quiet.isSafeAppName(''), false);
});

test('activateApp refuses unsafe names and never calls exec for them', () => {
	let called = 0;
	const exec = () => {
		called += 1;
		return '';
	};
	assert.equal(Quiet.activateApp('Google Chrome', exec), false);
	assert.equal(Quiet.activateApp('x"; tell', exec), false);
	assert.equal(called, 0);
	assert.equal(Quiet.activateApp('Cursor', exec), true);
	assert.equal(called, 1);
});

test('hidIdleSeconds treats missing/failed HID as busy (0)', () => {
	assert.equal(
		Quiet.hidIdleSeconds(() => 'no idle field here'),
		0
	);
	assert.equal(
		Quiet.hidIdleSeconds(() => {
			throw new Error('ioreg failed');
		}),
		0
	);
	assert.equal(
		Quiet.hidIdleSeconds(() => '"HIDIdleTime" = 5000000000'),
		5
	);
});

test('restoreFocus skips osascript when Chrome did not steal focus', () => {
	const calls = [];
	const exec = (cmd, args) => {
		calls.push([cmd, args && args.join(' ')]);
		if (String(args).includes('frontmost')) return 'Cursor';
		return '';
	};
	assert.equal(Quiet.restoreFocus('Cursor', exec), true);
	assert.ok(calls.some((c) => c[0] === 'osascript' && /frontmost/.test(c[1])));
	assert.ok(!calls.some((c) => c[0] === 'osascript' && /to activate/.test(c[1])));
});

test('restoreFocus activates prev when Chrome is frontmost', () => {
	const calls = [];
	const exec = (cmd, args) => {
		calls.push([cmd, args && args.join(' ')]);
		if (String(args).includes('frontmost')) return 'Google Chrome';
		return '';
	};
	assert.equal(Quiet.restoreFocus('Cursor', exec), true);
	assert.ok(calls.some((c) => c[0] === 'osascript' && /to activate/.test(c[1])));
});

test('waitForQuiet skips immediately when idle enough', async () => {
	const lines = [];
	const ok = await Quiet.waitForQuiet('run', {
		config: { idleSeconds: 60 },
		env: {},
		hidIdleSeconds: () => 120,
		log: (...a) => lines.push(a.join(' ')),
		sleep: async () => {},
	});
	assert.equal(ok, true);
	assert.equal(lines.length, 0);
});

test('waitForQuiet skips when still busy after wait budget', async () => {
	const lines = [];
	let polls = 0;
	const ok = await Quiet.waitForQuiet('run', {
		config: { idleSeconds: 120 },
		env: {},
		hidIdleSeconds: () => {
			polls += 1;
			return 5;
		},
		waitMs: 40,
		pollMs: 10,
		log: (...a) => lines.push(a.join(' ')),
		sleep: async () => {},
	});
	assert.equal(ok, false);
	assert.ok(polls >= 2);
	assert.match(lines.join('\n'), /still busy/);
});

test('waitForQuiet continues after becoming idle', async () => {
	let n = 0;
	const ok = await Quiet.waitForQuiet('run', {
		config: { idleSeconds: 30 },
		env: {},
		hidIdleSeconds: () => {
			n += 1;
			return n === 1 ? 5 : 60;
		},
		waitMs: 1000,
		pollMs: 1,
		log: () => {},
		sleep: async () => {},
	});
	assert.equal(ok, true);
	assert.ok(n >= 2);
});

test('launchArgs parks minimized windows; parkBounds stays headed-compatible', () => {
	assert.ok(!Quiet.launchArgs(false).some((a) => a.startsWith('--window-position=')));
	assert.ok(Quiet.launchArgs(true).includes('--window-position=32000,32000'));
	assert.equal(Quiet.parkBounds().windowState, 'minimized');
	assert.equal(Quiet.parkBounds().left, 32000);
});
