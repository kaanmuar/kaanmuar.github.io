'use strict';

/**
 * Short-lived HMAC links for evidence PDF download (#4710).
 * POST /account/evidence/pdf mints `download`; GET /account/evidence/download serves once the token is valid.
 * Bind REVIEW_EVIDENCE_SECRET in Secret Manager for production; without it, only the signed-in POST path works.
 */
const crypto = require('crypto');

const DEFAULT_TTL_MS = 15 * 60 * 1000;
const MAX_TTL_MS = 60 * 60 * 1000;

function secretOf(env) {
	return String((env || process.env).REVIEW_EVIDENCE_SECRET || '').trim();
}

function ttlMs(env) {
	const raw = Number((env || process.env).REVIEW_EVIDENCE_TTL_SEC);
	if (!Number.isFinite(raw) || raw < 60) return DEFAULT_TTL_MS;
	return Math.min(MAX_TTL_MS, Math.floor(raw) * 1000);
}

function cleanId(value) {
	return String(value || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
}

function cleanEmail(value) {
	return String(value || '')
		.trim()
		.toLowerCase()
		.slice(0, 200);
}

function sign(secret, reportId, email, exp) {
	return crypto
		.createHmac('sha256', secret)
		.update('evidence\n' + reportId + '\n' + email + '\n' + String(exp))
		.digest('hex')
		.slice(0, 32);
}

function mintDownloadToken(reportId, email, options) {
	const env = (options && options.env) || process.env;
	const secret = secretOf(env);
	const id = cleanId(reportId);
	const who = cleanEmail(email);
	if (!secret || !id || !who) return { ok: false, reason: 'no-secret' };
	const now = Number((options && options.now) || Date.now());
	const exp = now + ttlMs(env);
	const sig = sign(secret, id, who, exp);
	return {
		ok: true,
		exp,
		expiresAt: new Date(exp).toISOString(),
		token: id + '.' + exp + '.' + sig,
		ttlSec: Math.round((exp - now) / 1000),
	};
}

function verifyDownloadToken(token, reportId, email, options) {
	const env = (options && options.env) || process.env;
	const secret = secretOf(env);
	const id = cleanId(reportId);
	const who = cleanEmail(email);
	if (!secret || !id || !who) return { ok: false, reason: 'no-secret' };
	const parts = String(token || '').split('.');
	if (parts.length !== 3 || parts[0] !== id) return { ok: false, reason: 'bad-token' };
	const exp = Number(parts[1]);
	if (!Number.isFinite(exp)) return { ok: false, reason: 'bad-token' };
	const now = Number((options && options.now) || Date.now());
	if (now > exp) return { ok: false, reason: 'expired' };
	const want = sign(secret, id, who, exp);
	const got = parts[2];
	if (got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) {
		return { ok: false, reason: 'bad-sig' };
	}
	return { ok: true, exp, expiresAt: new Date(exp).toISOString() };
}

function downloadPath(baseUrl, reportId, token) {
	const root = String(baseUrl || '').replace(/\/$/, '');
	const id = cleanId(reportId);
	if (!root || !id || !token) return '';
	return root + '/account/evidence/download?id=' + encodeURIComponent(id) + '&token=' + encodeURIComponent(token);
}

module.exports = {
	DEFAULT_TTL_MS,
	ttlMs,
	mintDownloadToken,
	verifyDownloadToken,
	downloadPath,
	sign,
};