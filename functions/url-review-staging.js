'use strict';

/* Staging / pre-prod mode (#4711, spec .cursor/handoffs/4695-staging-credentials-spec.md).
   A staging run reads only the origin the customer entered (scheme + host + port), never a path that signs out,
   deletes, administers, bills or resets a password, and only with GET or HEAD. Nothing is typed, nothing is submitted,
   the chat is not opened, and outbound links are not followed.
   The lock rides an AsyncLocalStorage, so every plain read inside reviewTarget checks it at each redirect hop without
   each caller passing it on. The headless browser gets the same rule as a job field (browserRule). */

const { AsyncLocalStorage } = require('async_hooks');

// The customer confirms the right to test the host and that staging data may hold personal data.
const ATTEST_VERSION = '2026-12-07';
// Tighter than a production run.
const CAPS = { pages: 40, depth: 3 };
const METHODS = new Set(['GET', 'HEAD']);
// One path segment equal to one of these is never read. Matching is per segment, so /administration-guide stays open.
const DENY_SEGMENTS = new Set([
	'logout',
	'log-out',
	'signout',
	'sign-out',
	'logoff',
	'delete',
	'remove',
	'destroy',
	'admin',
	'wp-admin',
	'administrator',
	'billing',
	'reset-password',
	'password-reset',
	'unsubscribe',
]);
// ?action=logout on wp-login.php and the like.
const DENY_ACTIONS = new Set(['logout', 'signout', 'delete', 'remove', 'destroy', 'reset', 'resetpass', 'unsubscribe']);
const ACTION_PARAMS = ['action', 'do', 'op', 'cmd'];

const LOCK = new AsyncLocalStorage();

function parse(raw) {
	if (raw instanceof URL) return raw;
	try {
		return new URL(String(raw || ''));
	} catch (error) {
		return null;
	}
}

function originOf(raw) {
	const url = parse(raw);
	if (!url || !/^https?:$/.test(url.protocol)) return '';
	return url.origin.toLowerCase();
}

function deniedPath(raw) {
	const url = parse(raw);
	if (!url) return true;
	let path = url.pathname;
	try {
		path = decodeURIComponent(path);
	} catch (error) {
		/* a malformed escape is matched as written */
	}
	const segments = path
		.toLowerCase()
		.split('/')
		.map((part) => part.replace(/\.(php|aspx?|jsp|html?)$/, ''))
		.filter(Boolean);
	if (segments.some((part) => DENY_SEGMENTS.has(part))) return true;
	return ACTION_PARAMS.some((name) => DENY_ACTIONS.has(String(url.searchParams.get(name) || '').toLowerCase()));
}

// '' when a staging run may read raw, or why it may not.
function refusal(raw, origin) {
	const url = parse(raw);
	if (!url) return 'invalid';
	if (url.username || url.password) return 'userinfo';
	if (!origin || originOf(url) !== origin) return 'off-origin';
	if (deniedPath(url)) return 'denied-path';
	return '';
}

function methodAllowed(method) {
	return METHODS.has(String(method || 'GET').toUpperCase());
}

const WHY = {
	invalid: 'it is not a valid address',
	userinfo: 'it carries a username or password',
	'off-origin': 'it leaves the staging origin',
	'denied-path': 'staging mode never opens sign-out, delete, admin, billing or password-reset paths',
	method: 'staging mode reads with GET and HEAD only',
};

function blockedError(raw, why) {
	const url = parse(raw);
	const shown = url ? url.origin + url.pathname : 'the address';
	const error = new Error('Staging mode did not open ' + shown + ': ' + (WHY[why] || why) + '.');
	error.code = 'STAGING_BLOCKED';
	error.why = why;
	return error;
}

function lockFor(raw) {
	const origin = originOf(raw);
	return origin ? { origin } : null;
}

function run(lock, fn) {
	return lock ? LOCK.run(lock, fn) : fn();
}

// One-shot fetches (production baseline) while a staging review is active (#5026).
function withoutGuard(fn) {
	return LOCK.exit(fn);
}

function current() {
	return LOCK.getStore() || null;
}

// Throws when the active staging lock refuses raw; a run outside staging mode passes.
function assertAllowed(raw) {
	const lock = current();
	if (!lock) return;
	const why = refusal(raw, lock.origin);
	if (why) throw blockedError(raw, why);
}

// The headless browser's request rule: abort any other method, a main-frame navigation off the origin, and any frame
// navigation to a denied path. Subresources and third-party frames (scripts, fonts, embeds) still load, so the page
// renders as visitors see it.
function browserRule(lock, request) {
	if (!lock) return '';
	if (!methodAllowed(request.method)) return 'method';
	if (!request.navigation) return '';
	const why = refusal(request.url, lock.origin);
	return why === 'off-origin' && !request.mainFrame ? '' : why;
}

// The lock a browser job carries, checked against its start address; null outside staging, false when it does not match.
function jobLock(job) {
	if (!job || !job.staging) return null;
	const origin = String(job.staging.origin || '').toLowerCase();
	return origin && origin === originOf(job.url) ? { origin } : false;
}

// The staging fields of an intake body: { staging, errors }.
function readIntake(src) {
	const body = src || {};
	if (body.staging !== true) return { staging: false, errors: [] };
	const errors = [];
	if (body.stagingAttest !== true || body.stagingAttestVersion !== ATTEST_VERSION)
		errors.push({
			field: 'stagingAttest',
			message: 'Confirm that you may test this staging site and that it may hold personal data.',
		});
	if (body.reasonCode === 'compare' || body.compareWith)
		errors.push({ field: 'staging', message: 'Staging mode reviews one site; comparisons run on production.' });
	return { staging: true, errors };
}

// The scope a staging run keeps: the asked scope, held under CAPS.
function capScope(pages, depth) {
	return { pages: Math.min(Number(pages) || CAPS.pages, CAPS.pages), depth: Math.min(Number(depth) || 2, CAPS.depth) };
}

module.exports = {
	ATTEST_VERSION,
	CAPS,
	DENY_SEGMENTS,
	originOf,
	deniedPath,
	refusal,
	methodAllowed,
	blockedError,
	lockFor,
	run,
	current,
	assertAllowed,
	browserRule,
	jobLock,
	readIntake,
	capScope,
	withoutGuard,
};
