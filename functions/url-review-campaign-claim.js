/**
 * Blow-push free first report (#4864 / #4862 / #5231):
 * One completed unpaid full report grants a first-view unlock (and one print/export/share)
 * for the signed-in owner, once per email per campaign. Soft previews never qualify.
 * The stored report stays unpaid — Your Reviews reopen stays frosted. Shared-link frost
 * for other accounts stays (#3477). Free/test accounts still open via hasFreeRuns.
 */
'use strict';

const CAMPAIGN = 'blow-push-free-first-2026-12';
const COL = 'url_review_campaign_claims';

// Default on through end of Dec 2026 campaign window unless explicitly off.
// Set BLOW_PUSH_FREE_FIRST=off to disable; =on|1 forces on (optional UNTIL).
function active(env, now) {
	const e = env || process.env;
	const flag = String(e.BLOW_PUSH_FREE_FIRST || '').toLowerCase();
	if (flag === 'off' || flag === '0') return false;
	if (flag === '1' || flag === 'on') {
		const untilRaw = e.BLOW_PUSH_FREE_FIRST_UNTIL;
		if (!untilRaw) return true;
		const until = Date.parse(untilRaw);
		const at = now == null ? Date.now() : Number(now);
		return Number.isFinite(until) ? at < until : true;
	}
	const until = Date.parse(e.BLOW_PUSH_FREE_FIRST_UNTIL || '2027-01-01T05:00:00.000Z');
	const at = now == null ? Date.now() : Number(now);
	return Number.isFinite(until) ? at < until : true;
}

function emailOf(v) {
	const e = String(v == null ? '' : v)
		.trim()
		.toLowerCase()
		.slice(0, 200);
	return /^[^\s@/]+@[^\s@/][^\s@/.]*\.[^\s@/]+$/.test(e) ? e : '';
}

function claimId(campaign, email) {
	return String(campaign || CAMPAIGN) + ':' + String(email).replace(/\//g, '_');
}

function eligible(row) {
	if (!row || !row.report) return false;
	if (row.softPreview === true || (row.report && row.report.softPreview === true)) return false;
	if (row.report.preview === true) return false;
	if (row.paid === true || row.free === true) return false;
	if (row.passId) return false;
	const status = String(row.status || '');
	if (status && status !== 'complete' && status !== 'done') return false;
	return true;
}

/**
 * Transaction: at most one first-view grant per email for the campaign.
 * Does not set paid/free on the report (#5231) — reopen from Your Reviews stays frosted.
 * Returns { ok, again?, why?, grant? }. why: off | email | ineligible | used | owner
 */
async function claim(db, opts) {
	const o = opts || {};
	const campaign = String(o.campaignId || CAMPAIGN).slice(0, 80);
	const email = emailOf(o.email);
	const at = o.now == null ? Date.now() : Number(o.now);
	const row = o.row || {};
	const reportId = String(o.reportId || row.id || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
	if (!active(o.env || process.env, at)) return { ok: false, why: 'off' };
	if (!email) return { ok: false, why: 'email' };
	if (!reportId || !eligible(row)) return { ok: false, why: 'ineligible' };
	if (emailOf(row.email) !== email) return { ok: false, why: 'owner' };

	const marker = db.collection(COL).doc(claimId(campaign, email));
	const runRef = db.collection('url_reviews').doc(reportId);
	const iso = new Date(at).toISOString();

	const out = await db.runTransaction(async (tx) => {
		const [mine, runSnap] = await Promise.all([tx.get(marker), tx.get(runRef)]);
		if (mine.exists) {
			const prior = mine.data() || {};
			if (prior.reportId === reportId) return { ok: true, again: true, grant: 'once' };
			return { ok: false, why: 'used' };
		}
		const live = runSnap.exists ? runSnap.data() : null;
		if (!live || !eligible(Object.assign({ id: reportId }, live))) return { ok: false, why: 'ineligible' };
		if (emailOf(live.email) !== email) return { ok: false, why: 'owner' };
		tx.set(marker, { email, reportId, campaignId: campaign, at: iso, grant: 'once' });
		return { ok: true, again: false, grant: 'once' };
	});

	if (!out.ok) return out;
	return { ok: true, again: !!out.again, grant: 'once', campaignId: campaign };
}

module.exports = {
	CAMPAIGN,
	COL,
	active,
	emailOf,
	claimId,
	eligible,
	claim,
};
