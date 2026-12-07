'use strict';

/* Staging access for one run (#4712, spec .cursor/handoffs/4695-staging-credentials-spec.md).
   A staging run may carry one of: a Basic Auth username and password, or a Cloudflare Access service token
   (client id + secret). The access lives only in the memory of the run that received it:
   - readAuth takes it off the request body before anything else reads the body, so it is never part of the intake
     value, the url_reviews record, the failure log, Jarvis rows or mail;
   - plain reads add its headers only to requests for the staging origin (originHeaders, via the #4711 lock);
   - the headless browser gets it sealed (AES-256-GCM, key derived from BROWSER_KEY, bound to the origin, 15 min TTL)
     and adds it only to same-origin requests in a fresh browser context that is closed with the job;
   - every log line of the run is scrubbed of Authorization, Cookie, Set-Cookie, Access headers, URL userinfo and the
     secret values themselves, and wipe() drops the run's references when it ends. */

const crypto = require('crypto');
const staging = require('./url-review-staging');

const SEAL_PREFIX = 'sa1.';
const TTL_MS = 15 * 60 * 1000;
const REDACTED = '[redacted]';
const SECRET_HEADERS = new Set([
	'authorization',
	'proxy-authorization',
	'cookie',
	'set-cookie',
	'cf-access-client-id',
	'cf-access-client-secret',
	'cf-access-jwt-assertion',
	'cf-authorization',
]);
const HEADER_LINE =
	/\b(proxy-authorization|authorization|set-cookie|cookie|cf-access-client-(?:secret|id)|cf-access-jwt-assertion|cf_authorization)\b(\s*[:=]\s*)[^\r\n]*/gi;
const SCHEME_TOKEN = /\b(Basic|Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/g;
// Bounded, so a long hostile log line cannot make a scrub slow.
const USERINFO = /(\b[a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/@?#]{1,512}@/gi;
const CONTROL = /[\u0000-\u001f\u007f]/;

function field(errors, name, message) {
	errors.push({ field: name, message });
}

// { auth, errors }; auth is null when the body carries no access. auth = { kind, headers, secrets }.
function readAuth(body) {
	const src = body && body.stagingAuth;
	const errors = [];
	if (src == null || src === '') return { auth: null, errors };
	if (!body || body.staging !== true) {
		field(errors, 'stagingAuth', 'Access details are taken only for a staging run.');
		return { auth: null, errors };
	}
	const kind = String((src && src.kind) || '');
	if (kind === 'basic') {
		const username = typeof src.username === 'string' ? src.username : '';
		const password = typeof src.password === 'string' ? src.password : '';
		if (!username || username.length > 256 || username.indexOf(':') !== -1 || CONTROL.test(username))
			field(errors, 'stagingAuth', 'Enter the staging username, without a colon.');
		if (!password || password.length > 512 || CONTROL.test(password))
			field(errors, 'stagingAuth', 'Enter the staging password.');
		if (errors.length) return { auth: null, errors };
		const token = Buffer.from(username + ':' + password, 'utf8').toString('base64');
		return { auth: { kind, headers: { authorization: 'Basic ' + token }, secrets: [password, token] }, errors };
	}
	if (kind === 'cf-access') {
		const clientId = typeof src.clientId === 'string' ? src.clientId.trim() : '';
		const clientSecret = typeof src.clientSecret === 'string' ? src.clientSecret.trim() : '';
		if (!/^[A-Za-z0-9._-]{8,128}$/.test(clientId))
			field(errors, 'stagingAuth', 'Enter the Cloudflare Access client ID of the service token.');
		if (!/^[A-Za-z0-9._-]{16,256}$/.test(clientSecret))
			field(errors, 'stagingAuth', 'Enter the Cloudflare Access client secret of the service token.');
		if (errors.length) return { auth: null, errors };
		return {
			auth: {
				kind,
				headers: { 'cf-access-client-id': clientId, 'cf-access-client-secret': clientSecret },
				secrets: [clientSecret, clientId],
			},
			errors,
		};
	}
	field(errors, 'stagingAuth', 'Choose Basic Auth or a Cloudflare Access service token.');
	return { auth: null, errors };
}

// Takes the access off the body in place, so nothing downstream can log or store it.
function takeAuth(body) {
	const out = readAuth(body);
	if (body && typeof body === 'object') delete body.stagingAuth;
	return out;
}

function keyOf(material) {
	const raw = String(material || '');
	if (!raw) return null;
	return Buffer.from(crypto.hkdfSync('sha256', raw, 'qa-lab-review', 'staging-auth-v1', 32));
}

function seal(auth, origin, material, now = Date.now()) {
	const key = keyOf(material);
	if (!auth || !auth.headers || !origin || !key) return '';
	const iv = crypto.randomBytes(12);
	const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
	cipher.setAAD(Buffer.from(origin));
	const body = Buffer.concat([
		cipher.update(JSON.stringify({ h: auth.headers, o: origin, e: now + TTL_MS }), 'utf8'),
		cipher.final(),
	]);
	return SEAL_PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

// The headers a sealed access holds, or null when it is expired, for another origin, or not sealed with this key.
function open(sealed, origin, material, now = Date.now()) {
	const key = keyOf(material);
	const text = String(sealed || '');
	if (!key || !origin || !text.startsWith(SEAL_PREFIX)) return null;
	try {
		const raw = Buffer.from(text.slice(SEAL_PREFIX.length), 'base64url');
		const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
		decipher.setAAD(Buffer.from(origin));
		decipher.setAuthTag(raw.subarray(12, 28));
		const plain = JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8'));
		if (!plain || plain.o !== origin || !(plain.e > now) || !plain.h || typeof plain.h !== 'object') return null;
		return plain.h;
	} catch (error) {
		return null;
	}
}

// The access headers for target when the active staging lock holds access and target is on its origin.
function originHeaders(target) {
	const lock = staging.current();
	if (!lock || !lock.headers) return null;
	return staging.originOf(target) === lock.origin ? lock.headers : null;
}

function secretsOf(holder) {
	if (!holder) return [];
	if (Array.isArray(holder)) return holder;
	if (Array.isArray(holder.secrets)) return holder.secrets;
	if (holder.headers) return Object.values(holder.headers).filter((value) => typeof value === 'string');
	return [];
}

function scrubText(text, holder) {
	let out = String(text == null ? '' : text);
	secretsOf(holder)
		.filter((value) => typeof value === 'string' && value.length >= 3)
		.sort((a, b) => b.length - a.length)
		.forEach((value) => {
			out = out.split(value).join(REDACTED);
		});
	return out
		.replace(HEADER_LINE, (all, name, sep) => name + sep + REDACTED)
		.replace(SCHEME_TOKEN, (all, scheme) => scheme + ' ' + REDACTED)
		.replace(USERINFO, (all, scheme) => scheme + REDACTED + '@');
}

// A copy of headers with every credential or cookie value replaced; other headers are kept as they are.
function scrubHeaders(headers) {
	const out = {};
	Object.entries(headers || {}).forEach(([name, value]) => {
		out[name] = SECRET_HEADERS.has(String(name).toLowerCase()) ? REDACTED : value;
	});
	return out;
}

function wipe(holder) {
	if (!holder || typeof holder !== 'object') return;
	if (holder.headers && typeof holder.headers === 'object')
		Object.keys(holder.headers).forEach((name) => delete holder.headers[name]);
	holder.headers = null;
	if (Array.isArray(holder.secrets)) holder.secrets.length = 0;
}

module.exports = {
	TTL_MS,
	REDACTED,
	readAuth,
	takeAuth,
	seal,
	open,
	originHeaders,
	scrubText,
	scrubHeaders,
	wipe,
};
