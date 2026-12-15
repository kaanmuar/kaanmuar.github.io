'use strict';
/**
 * Quiet Chrome helpers for the engagement Mac agent (#5326).
 * Keep headed Chrome (sessions / bot checks) but do not steal focus while Carlos works.
 */
const { execFileSync } = require('child_process');

const IDLE_DEFAULT_S = 120;
const IDLE_WAIT_MS = 12 * 60 * 1000;
const IDLE_POLL_MS = 15000;

function idleSecondsWanted(config, env) {
	const c = config || {};
	if (c.quiet === false) return 0;
	const fromEnv = Number(env && env.ENGAGEMENT_IDLE_SECONDS);
	if (Number.isFinite(fromEnv) && fromEnv >= 0) return fromEnv;
	const n = Number(c.idleSeconds);
	return Number.isFinite(n) && n >= 0 ? n : IDLE_DEFAULT_S;
}

function hidIdleSeconds(exec) {
	const run = exec || execFileSync;
	try {
		const out = run('ioreg', ['-c', 'IOHIDSystem'], { encoding: 'utf8' });
		const m = String(out).match(/"HIDIdleTime"\s*=\s*(\d+)/);
		// Unreadable idle → treat as busy (0), not "idle enough" (#5326 Evaluator fix).
		if (!m) return 0;
		return Math.floor(Number(m[1]) / 1e9);
	} catch (error) {
		return 0;
	}
}

function isSafeAppName(name) {
	// Block Google Chrome and Chromium (substring "chrome" alone misses "Chromium").
	return !!(name && /^[A-Za-z0-9 .+\-()]+$/.test(name) && !/chrom/i.test(name));
}

function frontmostApp(exec) {
	const run = exec || execFileSync;
	try {
		return run(
			'osascript',
			['-e', 'tell application "System Events" to get name of first application process whose frontmost is true'],
			{ encoding: 'utf8' }
		)
			.toString()
			.trim();
	} catch (error) {
		return '';
	}
}

function activateApp(name, exec) {
	if (!isSafeAppName(name)) return false;
	const run = exec || execFileSync;
	try {
		run('osascript', ['-e', 'tell application "' + name + '" to activate'], { stdio: 'ignore' });
		return true;
	} catch (error) {
		return false;
	}
}

/**
 * After a minimized Chrome launch: restore prev only if Chrome (or unknown) took front.
 * Skip osascript when focus was not stolen (Mentor #5326).
 */
function restoreFocus(prev, exec) {
	if (!isSafeAppName(prev)) return false;
	const run = exec || execFileSync;
	const front = frontmostApp(run);
	if (front === prev) return true;
	if (front && !/chrom/i.test(front)) return true;
	return activateApp(prev, run);
}

/** Wait until HID idle >= need, or give up after IDLE_WAIT_MS. */
async function waitForQuiet(label, opts) {
	const o = opts || {};
	const need = idleSecondsWanted(o.config, o.env);
	const log = o.log || (() => {});
	const idleFn = o.hidIdleSeconds || hidIdleSeconds;
	const waitMs = Number.isFinite(o.waitMs) ? o.waitMs : IDLE_WAIT_MS;
	const pollMs = Number.isFinite(o.pollMs) ? o.pollMs : IDLE_POLL_MS;
	const sleep = o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
	if (need <= 0) return true;
	const until = Date.now() + waitMs;
	let last = -1;
	while (Date.now() < until) {
		const idle = idleFn();
		if (idle >= need) {
			if (last >= 0) log(label + ': Mac idle ' + idle + ' s; continuing.');
			return true;
		}
		if (idle !== last) {
			log(label + ': you are active (idle ' + idle + ' s, need ' + need + '); waiting…');
			last = idle;
		}
		await sleep(pollMs);
	}
	log(
		label +
			': still busy after ' +
			Math.round(waitMs / 60000) +
			' min; skipping headed Chrome (idle gate miss; next launchd tick may retry).'
	);
	return false;
}

function parkBounds() {
	return { windowState: 'minimized', left: 32000, top: 32000, width: 1280, height: 900 };
}

function launchArgs(minimized) {
	const args = [
		'--disable-blink-features=AutomationControlled',
		'--disable-background-timer-throttling',
		'--disable-renderer-backgrounding',
		'--disable-backgrounding-occluded-windows',
		'--window-size=1280,900',
	];
	if (minimized) args.push('--window-position=32000,32000');
	return args;
}

module.exports = {
	IDLE_DEFAULT_S,
	IDLE_WAIT_MS,
	IDLE_POLL_MS,
	idleSecondsWanted,
	hidIdleSeconds,
	isSafeAppName,
	frontmostApp,
	activateApp,
	restoreFocus,
	waitForQuiet,
	parkBounds,
	launchArgs,
};
