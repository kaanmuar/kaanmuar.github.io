'use strict';

/* CORS misconfiguration and open redirect (#4779). Like the exposed-files probes (url-review-exposed.js) these run only
   after core.siteProven for the reviewed host (exact-host DNS TXT or homepage token; never mailbox "own" or operator
   credentials), and only when the caller writes every probe to the owner-verification audit
   (url-review-verify-audit.js, event "probe"). Live Reports never carry the findings.
   At most MAX_REQUESTS plain GETs, all to the reviewed host itself, with no cookie or credentials, never redirected:
   - CORS: the homepage and up to MAX_API same-host API-looking URLs from the fetched HTML, each sent with
     Origin: PROBE_ORIGIN, a made-up origin that does not resolve. A finding needs that origin echoed back in
     Access-Control-Allow-Origin, or * or null together with Access-Control-Allow-Credentials: true.
   - Open redirect: same-host links already on the pages with a redirect-looking parameter (REDIRECT_PARAMS), that one
     parameter set to REDIRECT_TARGET. A finding needs a 3xx whose Location host is exactly REDIRECT_HOST. */
const http = require('http');
const https = require('https');
const { say, some } = require('./url-review-findings-en');

const PROBE_ORIGIN = 'https://cors-probe.example';
const REDIRECT_HOST = 'redirect-probe.example';
const REDIRECT_TARGET = 'https://' + REDIRECT_HOST + '/';
const REDIRECT_PARAMS = ['next', 'url', 'redirect', 'return', 'returnto', 'continue', 'dest', 'goto'];
const MAX_API = 3;
const MAX_REQUESTS = 6;
const BUDGET_MS = 15000;
const REQUEST_MS = 5000;

const CORS_SEVERITY = {
	'reflect-credentials': 'high',
	'null-credentials': 'high',
	reflect: 'medium',
	'wildcard-credentials': 'low',
};

const API_IN_QUOTES =
	/["'`]((?:https:\/\/[a-z0-9.-]{1,253})?\/(?:api|graphql|wp-json|rest|v[0-9]{1,2})(?:[/?][^"'`\s<>\\{}$]{0,160})?)["'`]/gi;
const STATIC_FILE = /\.(?:js|mjs|css|map|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|pdf)$/i;

function hostUrl(raw, origin) {
	try {
		const base = new URL(origin);
		const next = new URL(raw, base);
		if (next.protocol !== 'https:' || next.hostname !== base.hostname || (next.port && next.port !== '443'))
			return null;
		next.hash = '';
		return next;
	} catch (error) {
		return null;
	}
}

// Up to MAX_API distinct same-host URLs whose path starts /api, /graphql, /wp-json, /rest or /v1-style, from quoted strings.
function apiUrls(html, origin) {
	const out = [];
	for (const match of String(html || '').matchAll(API_IN_QUOTES)) {
		const url = hostUrl(match[1], origin);
		if (!url || STATIC_FILE.test(url.pathname)) continue;
		if (out.indexOf(url.href) === -1) out.push(url.href);
		if (out.length >= MAX_API) break;
	}
	return out;
}

// Same-host links with a redirect-looking parameter, one per path and parameter, that parameter set to REDIRECT_TARGET.
function redirectCandidates(links, origin) {
	const out = [];
	const seen = new Set();
	[].concat(links || []).forEach((link) => {
		const url = hostUrl(link, origin);
		if (!url) return;
		[...url.searchParams.keys()].forEach((key) => {
			const name = key.toLowerCase();
			const id = url.pathname + '?' + name;
			if (REDIRECT_PARAMS.indexOf(name) === -1 || seen.has(id)) return;
			seen.add(id);
			const probe = new URL(url.href);
			probe.searchParams.set(key, REDIRECT_TARGET);
			out.push({ url: probe.href, path: url.pathname, param: key });
		});
	});
	return out;
}

// The requests to send, CORS first, never more than MAX_REQUESTS.
function plan(input) {
	const src = input || {};
	let origin;
	try {
		origin = new URL(src.origin).origin;
	} catch (error) {
		return [];
	}
	const cors = [origin + '/']
		.concat(apiUrls(src.html, origin))
		.filter((url, i, all) => all.indexOf(url) === i)
		.map((url) => ({ check: 'cors', url, path: new URL(url).pathname }));
	const redirects = redirectCandidates(src.links, origin).map((row) => Object.assign({ check: 'redirect' }, row));
	return cors.concat(redirects).slice(0, MAX_REQUESTS);
}

const headerOf = (headers, name) => {
	const value = headers && headers[name];
	return String(Array.isArray(value) ? value[0] : value == null ? '' : value)
		.trim()
		.toLowerCase();
};

// '' when the answer to Origin: PROBE_ORIGIN is safe, else which permissive CORS answer it was.
function corsVerdict(headers) {
	const allow = headerOf(headers, 'access-control-allow-origin');
	const credentials = headerOf(headers, 'access-control-allow-credentials') === 'true';
	if (allow === PROBE_ORIGIN) return credentials ? 'reflect-credentials' : 'reflect';
	if (allow === '*' && credentials) return 'wildcard-credentials';
	if (allow === 'null' && credentials) return 'null-credentials';
	return '';
}

// True only for a 3xx whose Location, resolved against the probed URL, has exactly REDIRECT_HOST as its host.
function redirectVerdict(status, headers, url) {
	if (!(status >= 300 && status < 400)) return false;
	const location = headerOf(headers, 'location');
	if (!location) return false;
	try {
		return new URL(location, url).hostname === REDIRECT_HOST;
	} catch (error) {
		return false;
	}
}

// One GET that resolves on the response headers: no cookie, no credentials, no redirect followed, body not read.
function read(target, opts) {
	const lib = target.protocol === 'http:' ? http : https;
	const headers = {
		'user-agent': opts.agent,
		accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
		'accept-encoding': 'identity',
		connection: 'close',
	};
	if (opts.origin) headers.origin = opts.origin;
	return new Promise((resolve, reject) => {
		const req = lib.request(
			{
				protocol: target.protocol,
				hostname: target.hostname,
				port: target.port || (target.protocol === 'http:' ? 80 : 443),
				path: target.pathname + target.search,
				method: 'GET',
				timeout: REQUEST_MS,
				headers,
				lookup: opts.lookup,
			},
			(res) => {
				resolve({ status: res.statusCode, headers: res.headers });
				res.resume();
				req.destroy();
			}
		);
		const deadline = setTimeout(() => req.destroy(new Error('no answer in time')), REQUEST_MS + 1000);
		req.on('close', () => clearTimeout(deadline));
		req.on('timeout', () => req.destroy(new Error('no answer in time')));
		req.on('error', reject);
		req.end();
	});
}

// deps: { get(url, { origin }) -> { status, headers }, audit(row) -> Promise, allowed(path) -> bool, halt() -> bool, now() }.
// Without deps.audit nothing is sent.
async function probe(steps, deps) {
	if (!deps || typeof deps.audit !== 'function') return null;
	const now = deps.now || Date.now;
	const stop = now() + (deps.budgetMs || BUDGET_MS);
	const allowed = deps.allowed || (() => true);
	const out = { ran: true, requests: 0, checked: { cors: 0, redirect: 0 }, found: [] };
	for (const step of [].concat(steps || []).slice(0, MAX_REQUESTS)) {
		if ((deps.halt && deps.halt()) || now() > stop) break;
		if (!allowed(step.path)) continue;
		out.requests += 1;
		let res = null;
		try {
			res = await deps.get(step.url, { origin: step.check === 'cors' ? PROBE_ORIGIN : '' });
		} catch (error) {
			res = null;
		}
		const status = (res && res.status) || 0;
		const verdict = !res
			? ''
			: step.check === 'cors'
				? corsVerdict(res.headers)
				: redirectVerdict(status, res.headers, step.url)
					? 'redirect'
					: '';
		await Promise.resolve()
			.then(() =>
				deps.audit({ check: step.check, path: step.path, param: step.param || '', status, flagged: !!verdict })
			)
			.catch(() => null);
		if (!res) continue;
		out.checked[step.check] += 1;
		if (verdict) out.found.push({ check: step.check, kind: verdict, path: step.path, param: step.param || '' });
	}
	return out;
}

// Findings for insights.analyze: one per check that found something, or a pass for a check that ran clean.
function checks(result, add) {
	if (!result || !result.ran) return;
	const found = result.found || [];
	const cors = found.filter((row) => row.check === 'cors');
	const redirects = found.filter((row) => row.check === 'redirect');
	if (cors.length) {
		const worst = ['high', 'medium', 'low'].find((level) => cors.some((row) => CORS_SEVERITY[row.kind] === level));
		add(
			'Security',
			'fail',
			worst,
			'sec-cors',
			say('sec-cors.title'),
			say('sec-cors.evidence', {
				origin: PROBE_ORIGIN,
				list: some(
					cors.map((row) => say('pathNote', { path: row.path, note: say('sec-cors.' + row.kind) })),
					4
				),
			}),
			say('sec-cors.fix'),
			{ pages: cors.map((row) => row.path), count: cors.length, effort: 'hours' }
		);
	} else if (result.checked && result.checked.cors)
		add(
			'Security',
			'pass',
			'info',
			'sec-cors',
			say('sec-cors.pass.title'),
			say('sec-cors.pass.evidence', { n: result.checked.cors, origin: PROBE_ORIGIN }),
			''
		);
	if (redirects.length)
		add(
			'Security',
			'fail',
			'medium',
			'sec-open-redirect',
			say('sec-open-redirect.title'),
			say('sec-open-redirect.evidence', {
				target: REDIRECT_TARGET,
				list: some(
					redirects.map((row) => say('pathNote', { path: row.path, note: row.param })),
					4
				),
			}),
			say('sec-open-redirect.fix'),
			{ pages: redirects.map((row) => row.path), count: redirects.length, effort: 'hours' }
		);
	else if (result.checked && result.checked.redirect)
		add(
			'Security',
			'pass',
			'info',
			'sec-open-redirect',
			say('sec-open-redirect.pass.title'),
			say('sec-open-redirect.pass.evidence', { n: result.checked.redirect }),
			''
		);
}

module.exports = {
	PROBE_ORIGIN,
	REDIRECT_HOST,
	REDIRECT_TARGET,
	REDIRECT_PARAMS,
	MAX_API,
	MAX_REQUESTS,
	BUDGET_MS,
	apiUrls,
	redirectCandidates,
	plan,
	corsVerdict,
	redirectVerdict,
	read,
	probe,
	checks,
};
