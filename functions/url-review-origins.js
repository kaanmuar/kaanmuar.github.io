'use strict';
/**
 * Blindar C+ (#4923): exact-origin allowlist for review CORS.
 * Production omits https://kaanmuar.github.io so a forked Pages copy cannot
 * ride our APIs via reflected Origin. Opt back in with REVIEW_ALLOW_GITHUB_IO=1
 * or the Functions emulator.
 */
const PROD = [
	'https://qalabreview.com',
	'https://www.qalabreview.com',
	'https://carlosandmunoz.com',
	'https://www.carlosandmunoz.com',
	'http://127.0.0.1:8765',
	'http://localhost:8765',
];

function list(env) {
	const e = env || process.env;
	const out = PROD.slice();
	if (e.REVIEW_ALLOW_GITHUB_IO === '1' || e.FUNCTIONS_EMULATOR === 'true') {
		out.push('https://kaanmuar.github.io');
	}
	return out;
}

function set(env) {
	return new Set(list(env));
}

function pick(req, env) {
	const origin = String((req && req.get && req.get('origin')) || '');
	const allowed = set(env);
	return allowed.has(origin) ? origin : 'https://qalabreview.com';
}

module.exports = { PROD, list, set, pick };
