/* Append-only audit of owner-verification events (#4749): every time URL Review accepts or withdraws proof that an
   account may run owner-only probes on a host (url-review-owner-proof.js), one row is added to Firestore
   url_review_verify_audit with an auto id. Rows are never updated or deleted by the app, and firestore.rules deny every
   client read and write. A row keeps who (a hash of the account email, never the address), the host, the method, the UTC
   time and a summary of the evidence: the TXT names or homepage that were checked and a short fingerprint of the token.
   The token itself is never stored. expireAt is set for a Firestore TTL policy (RETAIN_MS).
   Each owner-gated active request a review sends (#4779, url-review-cors-redirect.js) is a "probe" row whose method is
   the check (cors, redirect); its evidence is the path, the redirect parameter name, the status and whether it flagged.
   isStale / freshness give the re-verification window: a proof older than STALE_MS (the 30-day site proof life) is stale. */
const crypto = require('crypto');
const ownerProofs = require('./url-review-owner-proof');

const COLLECTION = 'url_review_verify_audit';
const VERSION = 1;
const RETAIN_MS = 2 * 365 * 24 * 60 * 60 * 1000;
const STALE_MS = ownerProofs.SITE_MS;
const EVENTS = new Set(['verified', 'revoked', 'probe']);
const METHODS = new Set(['dns', 'meta', 'operator']);
const PROBES = new Set(['cors', 'redirect']);
const PROOFS = new Set(['own', 'credentials', 'site']);
const SOURCES = new Set(['account', 'review', 'desk']);

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

// Stable pseudonymous id for an account email; "" when the input is not an email.
function emailHash(email) {
	const who = ownerProofs.emailOf(email);
	return who ? sha256('url-review-verify-audit\n' + who).slice(0, 32) : '';
}

// Enough to match a row to the token an owner published without keeping the token.
function tokenFingerprint(token) {
	const value = String(token || '').trim();
	return value ? sha256('qa-lab-verify-token\n' + value).slice(0, 12) : '';
}

function evidenceOf(method, input, host) {
	const fp = tokenFingerprint(input.token);
	if (method === 'dns') {
		const names = [...new Set([].concat(input.txtNames || [host]).map(ownerProofs.hostOf).filter(Boolean))].slice(0, 4);
		return { record: 'TXT', names, prefix: ownerProofs.PREFIX, tokenFp: fp };
	}
	if (method === 'meta') return { record: 'meta', page: 'https://' + host + '/', name: 'qa-lab-verify', tokenFp: fp };
	if (PROBES.has(method))
		return {
			record: 'probe',
			path: String(input.path || '/').slice(0, 200),
			param: String(input.param || '').slice(0, 40),
			status: Number(input.status) || 0,
			flagged: !!input.flagged,
			proof: PROOFS.has(input.proof) ? input.proof : '',
		};
	return { record: 'desk', byHash: emailHash(input.by) };
}

/**
 * One audit row, or null when the event cannot be attributed (bad host, email, method or event).
 * input: { event: 'verified'|'revoked', method: 'dns'|'meta'|'operator', source: 'account'|'review'|'desk',
 *          host, email, token?, txtNames?, by? (operator email) }
 *     or: { event: 'probe', method: 'cors'|'redirect', source: 'review', host, email, path, param?, status, flagged, proof }
 */
function auditRecord(input, now) {
	const src = input || {};
	const event = EVENTS.has(src.event) ? src.event : '';
	const method = (event === 'probe' ? PROBES : METHODS).has(src.method) ? src.method : '';
	const host = ownerProofs.hostOf(src.host);
	const who = emailHash(src.email);
	if (!event || !method || !host || !who) return null;
	const at = Number.isFinite(now) ? now : Date.now();
	return {
		v: VERSION,
		event,
		method,
		source: SOURCES.has(src.source) ? src.source : 'unknown',
		host,
		emailHash: who,
		evidence: evidenceOf(method, src, host),
		at: new Date(at).toISOString(),
		expireAt: new Date(at + RETAIN_MS),
	};
}

// Adds the row with an auto id (append-only). Never throws: a failed audit write is logged and must not undo the proof.
async function appendAudit(db, input, now) {
	const row = auditRecord(input, now);
	if (!row || !db) return null;
	try {
		const ref = await db.collection(COLLECTION).add(row);
		return Object.assign({ id: ref && ref.id }, row);
	} catch (error) {
		console.error('Verification audit write failed:', error && error.message);
		return null;
	}
}

function timeOf(value) {
	if (!value) return 0;
	if (typeof value.toDate === 'function') return value.toDate().getTime();
	return new Date(value).getTime() || 0;
}

// Re-verification window: true when the verification time is unknown or older than windowMs.
function isStale(verifiedAt, now, windowMs) {
	const at = timeOf(verifiedAt);
	if (!at) return true;
	return (Number.isFinite(now) ? now : Date.now()) - at > (windowMs || STALE_MS);
}

// { stale, ageMs, reverifyBy } for a proof row (its `at`), for callers that want to show or act on the window.
function freshness(row, now, windowMs) {
	const at = timeOf(row && row.at);
	const t = Number.isFinite(now) ? now : Date.now();
	const span = windowMs || STALE_MS;
	if (!at) return { stale: true, ageMs: null, reverifyBy: '' };
	return { stale: t - at > span, ageMs: Math.max(0, t - at), reverifyBy: new Date(at + span).toISOString() };
}

module.exports = {
	COLLECTION,
	VERSION,
	RETAIN_MS,
	STALE_MS,
	emailHash,
	tokenFingerprint,
	auditRecord,
	appendAudit,
	isStale,
	freshness,
};
