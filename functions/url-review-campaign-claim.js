/**
 * Blow-push free first report (#4864 / #4862): one completed unpaid full report unlocks free
 * (paid + free) for the signed-in owner, once per email per campaign. Soft previews never qualify.
 * Shared-link frost for other accounts stays (#3477).
 */
'use strict';

const CAMPAIGN = 'blow-push-free-first-2026-12';
const COL = 'url_review_campaign_claims';

// #5231: unpaid reports stay frosted on reopen. Free/test accounts still open via
// FREE_RUN_EMAILS / url_review_free_runs (hasFreeRuns), not this campaign claim.
// Opt in only with BLOW_PUSH_FREE_FIRST=on|1 (optional UNTIL for a timed window).
function active(env, now) {
	const e = env || process.env;
	const flag = String(e.BLOW_PUSH_FREE_FIRST || '').toLowerCase();
	if (flag === 'off' || flag === '0' || flag === '') return false;
	if (flag !== '1' && flag !== 'on') return false;
	const untilRaw = e.BLOW_PUSH_FREE_FIRST_UNTIL;
	if (!untilRaw) return true;
	const until = Date.parse(untilRaw);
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
 * Transaction: at most one free unlock per email for the campaign.
 * Returns { ok, again?, why?, patch? }. why: off | email | ineligible | used | owner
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
	const patch = {
		paid: true,
		free: true,
		priceUsd: 0,
		campaignId: campaign,
		campaignClaimedAt: iso,
	};

	const out = await db.runTransaction(async (tx) => {
		const [mine, runSnap] = await Promise.all([tx.get(marker), tx.get(runRef)]);
		if (mine.exists) {
			const prior = mine.data() || {};
			if (prior.reportId === reportId) {
				const live = runSnap.exists ? runSnap.data() : row;
				if (live && (live.paid === true || live.free === true)) return { ok: true, again: true };
			}
			return { ok: false, why: 'used' };
		}
		const live = runSnap.exists ? runSnap.data() : null;
		if (!live || !eligible(Object.assign({ id: reportId }, live))) return { ok: false, why: 'ineligible' };
		if (emailOf(live.email) !== email) return { ok: false, why: 'owner' };
		tx.set(marker, { email, reportId, campaignId: campaign, at: iso });
		tx.set(runRef, patch, { merge: true });
		return { ok: true, again: false };
	});

	if (!out.ok) return out;
	return { ok: true, again: !!out.again, patch, campaignId: campaign };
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
