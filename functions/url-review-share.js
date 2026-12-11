'use strict';

/**
 * Read-only share links for a finished report (#4830).
 * POST /account/report/share mints a token; GET /review/share serves a stripped publicReport.
 * Bind REVIEW_SHARE_SECRET or reuse REVIEW_EVIDENCE_SECRET via Secret Manager.
 */
const crypto = require('crypto');

const TTL_MS = { 7: 7 * 24 * 60 * 60 * 1000, 30: 30 * 24 * 60 * 60 * 1000 };

function secretOf(env) {
	const e = env || process.env;
	return String(e.REVIEW_SHARE_SECRET || e.REVIEW_EVIDENCE_SECRET || '').trim();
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

function cleanJti(value) {
	return String(value || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
}

function newJti() {
	return crypto.randomBytes(16).toString('hex');
}

function ttlDaysOf(options) {
	const raw = Number(options && (options.ttlDays != null ? options.ttlDays : options.ttl));
	if (raw === 30) return 30;
	return 7;
}

function sign(secret, reportId, jti, exp) {
	return crypto
		.createHmac('sha256', secret)
		.update('share\n' + reportId + '\n' + jti + '\n' + String(exp))
		.digest('hex')
		.slice(0, 32);
}

function mintShareToken(reportId, ownerEmail, options) {
	const env = (options && options.env) || process.env;
	const secret = secretOf(env);
	const id = cleanId(reportId);
	const who = cleanEmail(ownerEmail);
	if (!secret || !id || !who) return { ok: false, reason: 'no-secret' };
	const days = ttlDaysOf(options);
	const ttl = TTL_MS[days] || TTL_MS[7];
	const now = Number((options && options.now) || Date.now());
	const exp = now + ttl;
	const jti = cleanJti((options && options.jti) || newJti());
	if (jti.length < 16) return { ok: false, reason: 'bad-jti' };
	const sig = sign(secret, id, jti, exp);
	return {
		ok: true,
		reportId: id,
		ownerEmail: who,
		jti,
		exp,
		expiresAt: new Date(exp).toISOString(),
		ttlDays: days,
		ttlSec: Math.round((exp - now) / 1000),
		token: id + '.' + jti + '.' + exp + '.' + sig,
	};
}

function verifyShareToken(token, reportId, options) {
	const env = (options && options.env) || process.env;
	const secret = secretOf(env);
	const id = cleanId(reportId);
	if (!secret || !id) return { ok: false, reason: 'no-secret' };
	const parts = String(token || '').split('.');
	if (parts.length !== 4 || parts[0] !== id) return { ok: false, reason: 'bad-token' };
	const jti = cleanJti(parts[1]);
	const exp = Number(parts[2]);
	if (!jti || jti.length < 16 || !Number.isFinite(exp)) return { ok: false, reason: 'bad-token' };
	const now = Number((options && options.now) || Date.now());
	if (now > exp) return { ok: false, reason: 'expired' };
	const want = sign(secret, id, jti, exp);
	const got = parts[3];
	if (got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) {
		return { ok: false, reason: 'bad-sig' };
	}
	return { ok: true, jti, exp, expiresAt: new Date(exp).toISOString() };
}

function sharePath(baseUrl, reportId, token) {
	const root = String(baseUrl || '').replace(/\/$/, '');
	const id = cleanId(reportId);
	if (!root || !id || !token) return '';
	return root + '/review/share?id=' + encodeURIComponent(id) + '&token=' + encodeURIComponent(token);
}

function sharePagePath(pageBase, reportId, token) {
	const root = String(pageBase || 'https://carlosandmunoz.com/qa-review.html').split('?')[0];
	const id = cleanId(reportId);
	if (!root || !id || !token) return '';
	return root + '?share=' + encodeURIComponent(id) + '&token=' + encodeURIComponent(token);
}

/** Firestore row for url_review_shares/{jti}. */
function shareRow(input) {
	const id = cleanId(input && input.reportId);
	const who = cleanEmail(input && input.ownerEmail);
	const exp = Number(input && input.exp);
	if (!id || !who || !Number.isFinite(exp)) return null;
	return {
		reportId: id,
		ownerEmail: who,
		exp: Math.floor(exp),
		revokedAt: '',
		createdAt: String((input && input.createdAt) || new Date().toISOString()),
	};
}

function revokeSharePatch(now) {
	return { revokedAt: new Date(Number(now || Date.now())).toISOString() };
}

function shareRevoked(row) {
	return !!(row && String(row.revokedAt || '').trim());
}

module.exports = {
	TTL_MS,
	secretOf,
	mintShareToken,
	verifyShareToken,
	sharePath,
	sharePagePath,
	shareRow,
	revokeSharePatch,
	shareRevoked,
	sign,
	newJti,
};