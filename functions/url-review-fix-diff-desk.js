'use strict';

/**
 * Desk queue for surgical fix packs (#4364 / #4376). Preview Git diffs or CMS drafts;
 * Approve/Reject records the operator choice — never auto-merge or publish.
 */

const fixDiff = require('./url-review-fix-diff');
const outcomesSnapshot = require('./url-review-outcomes-snapshot');
const fixDiffVerify = require('./url-review-fix-diff-verify-wire');
const deskOutcomes = require('./url-review-fix-diff-desk-outcomes');
const fixRereview = require('./url-review-fix-rereview');

const COLLECTION = 'url_review_fix_diff_packs';
const STATUSES = ['pending', 'approved', 'rejected'];
const KINDS = ['git', 'cms'];
/** Keys auto-enqueued for cyber fix packs when wire defaults apply (#4854). */
const CYBER_FINDING_KEYS = ['sec-hsts', 'sec-dmarc'];

function clip(value, max) {
	const text = String(value == null ? '' : value)
		.replace(/\s+/g, ' ')
		.trim();
	if (!text) return '';
	return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

function cleanId(value) {
	return String(value || '')
		.replace(/[^A-Za-z0-9_-]/g, '')
		.slice(0, 60);
}

function hostFrom(value) {
	try {
		return new URL(String(value || '')).hostname;
	} catch (error) {
		return '';
	}
}

/** Build a stored row and embedded preview from operator or automation input. */
function recordFromBody(body, nowMs) {
	const kind = String((body && body.kind) || '')
		.trim()
		.toLowerCase();
	if (!KINDS.includes(kind)) return { error: 'Pick git or cms.' };
	const findingId = clip(body.findingId, 80);
	const reportId = String(body.reportId || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
	const host = clip(body.host || hostFrom(body.url), 120);
	const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString();
	const base = {
		kind,
		findingId,
		reportId,
		host,
		status: 'pending',
		createdAt: at,
		updatedAt: at,
		decidedAt: '',
		decidedBy: '',
		note: clip(body.note, 240),
	};
	if (kind === 'git') {
		const filePath = clip(body.path, 200);
		const before = String(body.before ?? '');
		const after = String(body.after ?? '');
		if (!filePath) return { error: 'Git packs need a file path.' };
		if (!after.trim()) return { error: 'Git packs need after text.' };
		const patch = fixDiff.buildFixPatch({ findingId, path: filePath, before, after });
		return Object.assign(base, { path: filePath, patch });
	}
	const title = String(body.title || '').trim();
	const bodyHtml = String(body.bodyHtml ?? '');
	if (!title) return { error: 'CMS packs need a title.' };
	const cmsPayload = fixDiff.buildCmsDraftPayload({ title, bodyHtml, status: body.status });
	return Object.assign(base, { title, bodyHtml, cmsPayload });
}

/** Desk-safe copy of server-persisted verifyLoop (#5028 / #5040). */
function deskVerifyLoop(raw) {
	if (!raw || typeof raw !== 'object') return null;
	const cap = raw.capture && typeof raw.capture === 'object' ? raw.capture : null;
	const ix = raw.indexnow && typeof raw.indexnow === 'object' ? raw.indexnow : null;
	return {
		at: String(raw.at || ''),
		phase: String(raw.phase || ''),
		capture: cap
			? {
					ok: !!cap.ok,
					urls: Array.isArray(cap.urls) ? cap.urls.map(String).slice(0, 32) : [],
					summaries: Array.isArray(cap.summaries) ? cap.summaries.slice(0, 32) : [],
				}
			: null,
		indexnow: ix
			? {
					attempted: !!ix.attempted,
					desk: ix.desk && typeof ix.desk === 'object'
						? { ok: !!ix.desk.ok, reason: ix.desk.reason || '', indexnow: ix.desk.indexnow }
						: null,
					contentGap: ix.contentGap && typeof ix.contentGap === 'object'
						? { ok: !!ix.contentGap.ok, reason: ix.contentGap.reason || '', indexnow: ix.contentGap.indexnow }
						: null,
				}
			: null,
	};
}

function deskRow(id, data) {
	const row = data || {};
	const verifyLoop = deskVerifyLoop(row.verifyLoop);
	return {
		id,
		kind: row.kind || '',
		findingId: row.findingId || '',
		reportId: row.reportId || '',
		host: row.host || '',
		status: row.status || '',
		createdAt: row.createdAt || '',
		updatedAt: row.updatedAt || '',
		decidedAt: row.decidedAt || '',
		decidedBy: row.decidedBy || '',
		note: row.note || '',
		path: row.path || '',
		patch: row.patch || '',
		title: row.title || '',
		cmsPayload: row.cmsPayload && typeof row.cmsPayload === 'object' ? row.cmsPayload : null,
		verifyLoop,
	};
}

function summarize(items) {
	const counts = { pending: 0, approved: 0, rejected: 0 };
	for (const item of items || []) {
		if (item && Object.prototype.hasOwnProperty.call(counts, item.status)) counts[item.status]++;
	}
	return { total: (items || []).length, byStatus: counts };
}

function previewTarget(row) {
	const kind = String((row && row.kind) || '')
		.trim()
		.toLowerCase();
	if (kind === 'cms') return row.title || '—';
	return row.path || '—';
}

/** Map a desk row finding ref (id or rule key) to report finding ids for fixOffers.requestRecord. */
function findingIdsForRereview(report, findingRef) {
	const ref = String(findingRef || '').trim();
	if (!ref) return [];
	const findings = (report && report.insights && report.insights.findings) || [];
	const upper = ref.toUpperCase();
	const byId = findings.find((f) => String(f.id || '').toUpperCase() === upper);
	if (byId && byId.id) return [String(byId.id)];
	const byKey = findings.filter((f) => String(f.key || '') === ref);
	const ids = byKey.map((f) => f.id).filter(Boolean);
	if (ids.length) return ids.map(String);
	if (/^F-\d+/i.test(ref)) return [ref];
	return [];
}

async function deskRows(db, deps) {
	if (!db || typeof db.collection !== 'function') return [];
	const snap = await db.collection(COLLECTION).orderBy('createdAt', 'desc').limit(100).get();
	const rows = snap.docs.map((doc) => deskRow(doc.id, doc.data()));
	if (!deps || !deps.enrich) return rows;
	return Promise.all(rows.map((pack) => deskOutcomes.enrichPackRow(db, pack, deps)));
}

async function findRereviewForPack(db, packId) {
	if (!db || !packId) return null;
	try {
		const id = 'pack-' + String(packId).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60);
		const snap = await db.collection(fixRereview.COLLECTION).doc(id).get();
		if (!snap.exists) return null;
		const data = snap.data() || {};
		return data.rereview || null;
	} catch (error) {
		return null;
	}
}

function decisionPatch(before, body, operator, nowMs) {
	const action = String((body && body.decision) || (body && body.status) || '')
		.trim()
		.toLowerCase();
	const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString();
	if (action === 'approve' || action === 'approved') {
		if (before.status !== 'pending') return { error: 'Only pending packs can be approved.' };
		return {
			status: 'approved',
			decidedAt: at,
			decidedBy: clip(operator, 160),
			updatedAt: at,
			note: body.note !== undefined ? clip(body.note, 240) : before.note,
		};
	}
	if (action === 'reject' || action === 'rejected') {
		if (before.status !== 'pending') return { error: 'Only pending packs can be rejected.' };
		return {
			status: 'rejected',
			decidedAt: at,
			decidedBy: clip(operator, 160),
			updatedAt: at,
			note: body.note !== undefined ? clip(body.note, 240) : before.note,
		};
	}
	return { error: 'Use approve or reject.' };
}

function fail(res, status, error) {
	res.status(status).json({ error });
}

async function deskDecide(req, res, operator, deps) {
	const body = req.body || {};
	const id = cleanId(body.id);
	if (!id) return fail(res, 400, 'Which fix pack?');
	const ref = deps.db.collection(COLLECTION).doc(id);
	const snap = await ref.get();
	if (!snap.exists) return fail(res, 404, 'That fix pack is not saved.');
	const before = snap.data() || {};
	const patch = decisionPatch(before, body, operator, deps.nowMs);
	if (patch.error) return fail(res, 400, patch.error);
	await ref.update(patch);
	const merged = Object.assign({}, before, patch);
	let captureResult = null;
	try {
		let report = deps && deps.report;
		if (!report && merged.reportId && deps.db) report = await deskOutcomes.loadReportRow(deps.db, merged.reportId);
		captureResult = await outcomesSnapshot.captureOnPackApproved(deps.db, Object.assign({ id }, merged), {
			env: (deps && deps.env) || process.env,
			hooks: (deps && deps.hooks) || {},
			report,
		});
	} catch (error) {
		console.error('Outcomes snapshot baseline failed:', error);
		captureResult = { enabled: true, ok: false, reason: 'error', error: String(error && error.message).slice(0, 120) };
	}
	const baseline =
		captureResult && captureResult.ok
			? await deskOutcomes.loadBaseline(deps.db, id)
			: merged.status === 'approved'
				? await deskOutcomes.loadBaseline(deps.db, id)
				: null;
	const outcomes = deskOutcomes.outcomesView({
		env: (deps && deps.env) || process.env,
		hooks: (deps && deps.hooks) || {},
		captureResult,
		baseline,
		packStatus: merged.status,
		baselineId: id,
	});
	let rereview = null;
	try {
		rereview = await findRereviewForPack(deps.db, id);
	} catch (error) {
		rereview = null;
	}
	const verify = deskOutcomes.verifyView(Object.assign({ id }, merged), { rereview });
	let loopRow = merged;
	if (merged.status === 'approved') {
		try {
			await fixDiffVerify.afterApprove(deps.db, Object.assign({ id }, deskRow(id, merged)), {
				env: (deps && deps.env) || process.env,
				hooks: (deps && deps.hooks) || {},
				fetch: deps && deps.fetch,
				nowMs: deps.nowMs,
				key: body.indexNowKey || body.key,
				db: deps.db,
				operator,
				note: deps && deps.note,
			});
			const loopSnap = await ref.get();
			loopRow = Object.assign({}, merged, loopSnap.data() || {});
		} catch (error) {
			console.error('Fix-diff verify loop after approve failed:', error);
		}
	}
	const packRow = deskRow(id, loopRow);
	const verifyLoopView = deskOutcomes.verifyLoopView(packRow.verifyLoop);
	const pack = Object.assign(packRow, { outcomes, verify, verifyLoopView });
	res.status(200).json({ ok: true, pack, outcomes, verify, verifyLoopView });
}

async function deskQueueRereview(req, res, operator, deps) {
	const body = req.body || {};
	const id = cleanId(body.id);
	if (!id) return fail(res, 400, 'Which fix pack?');
	const ref = deps.db.collection(COLLECTION).doc(id);
	const snap = await ref.get();
	if (!snap.exists) return fail(res, 404, 'That fix pack is not saved.');
	const row = snap.data() || {};
	if (row.status !== 'approved') return fail(res, 400, 'Only approved packs can queue a re-review.');
	let pack = Object.assign({ id }, deskRow(id, row));
	if (pack.reportId && pack.findingId) {
		const original = await deskOutcomes.loadReportRow(deps.db, pack.reportId);
		const resolved = findingIdsForRereview(original && original.report, pack.findingId);
		if (resolved.length) pack = Object.assign({}, pack, { findingId: resolved[0] });
	}
	const out = await deskOutcomes.queueOperatorRereview(deps.db, pack, operator, deps);
	if (out.error) return fail(res, out.rereview ? 409 : 400, out.error);
	let rereview = null;
	try {
		rereview = await findRereviewForPack(deps.db, id);
	} catch (error) {
		rereview = null;
	}
	res.status(200).json({
		ok: true,
		id: out.id,
		rereview,
		verify: deskOutcomes.verifyView(Object.assign({ id }, deskRow(id, row)), { rereview }),
	});
}

async function enqueue(db, body, nowMs) {
	const record = recordFromBody(body, nowMs);
	if (record.error) return record;
	const ref = await db.collection(COLLECTION).add(record);
	return { ok: true, id: ref.id, pack: deskRow(ref.id, record) };
}

module.exports = {
	COLLECTION,
	STATUSES,
	KINDS,
	CYBER_FINDING_KEYS,
	recordFromBody,
	deskRow,
	deskVerifyLoop,
	previewTarget,
	findingIdsForRereview,
	summarize,
	deskRows,
	decisionPatch,
	deskDecide,
	deskQueueRereview,
	findRereviewForPack,
	enqueue,
};