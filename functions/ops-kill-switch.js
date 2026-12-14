'use strict';
/*
 * Per-scout / per-job kill switches + daily token caps (#5281).
 * Phone-editable via jarvis_settings/kill-switches:
 *   { scouts: { "issue-reports": { enabled: false, tokenCap: 0 } }, jobs: { jarvisWatch: { enabled: true } } }
 */

const DOC = 'kill-switches';
const COLLECTION = 'jarvis_settings';

function normalize(raw) {
	const d = raw && typeof raw === 'object' ? raw : {};
	return {
		scouts: d.scouts && typeof d.scouts === 'object' ? d.scouts : {},
		jobs: d.jobs && typeof d.jobs === 'object' ? d.jobs : {},
		updatedAt: d.updatedAt || '',
	};
}

async function load(db) {
	const snap = await db
		.collection(COLLECTION)
		.doc(DOC)
		.get()
		.catch(() => null);
	return normalize(snap && snap.exists ? snap.data() : {});
}

function scoutEnabled(settings, scoutId) {
	const row = (settings.scouts || {})[scoutId];
	if (!row) return true;
	return row.enabled !== false;
}

function jobEnabled(settings, job) {
	const row = (settings.jobs || {})[job];
	if (!row) return true;
	return row.enabled !== false;
}

function tokenCap(settings, scoutId) {
	const row = (settings.scouts || {})[scoutId];
	if (!row || row.tokenCap == null || row.tokenCap === '') return null;
	const n = Number(row.tokenCap);
	return Number.isFinite(n) && n >= 0 ? n : null;
}

function underCap(settings, scoutId, usedToday) {
	const cap = tokenCap(settings, scoutId);
	if (cap == null) return true;
	return (Number(usedToday) || 0) < cap;
}

module.exports = {
	DOC,
	COLLECTION,
	normalize,
	load,
	scoutEnabled,
	jobEnabled,
	tokenCap,
	underCap,
};
