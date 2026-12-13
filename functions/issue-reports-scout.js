'use strict';
/* Issue-reports scout (#5248): poll Firestore issue_reports, retry stalled @cursor autofix,
   surface needs_human backlog in Jarvis Learn. Private — never public hub copy. */

const Learn = require('./scout-learn');
const issueReports = require('./issue-reports');

const STUCK_MS = 2 * 3600000;
const COLLECTION = issueReports.COLLECTION;
const QUERY_LIMIT = 80;
const RETRY_CAP = 5;
const ACTIVE = new Set(['open', 'autofix', 'agent']);

function msOf(value) {
	if (!value) return 0;
	if (typeof value === 'number' && Number.isFinite(value)) return value;
	if (typeof value.toMillis === 'function') return value.toMillis();
	if (typeof value.toDate === 'function') return value.toDate().getTime();
	const n = Date.parse(value);
	return Number.isFinite(n) ? n : 0;
}

function publicFromDoc(data, id) {
	const page = data.page || {};
	const user = data.user || {};
	const client = data.client || {};
	const context = data.context || {};
	return {
		schemaVersion: data.schemaVersion || issueReports.SCHEMA_VERSION,
		kind: 'user_issue',
		reportId: id,
		category: data.category || 'other',
		surface: data.surface || 'qa-lab',
		summary: data.summary || '',
		expected: data.expected || '',
		page: {
			url: page.url || '',
			route: page.route || '',
			lang: page.lang || 'en',
		},
		user: {
			signedIn: !!user.signedIn,
			provider: user.provider || '',
			uidSuffix: user.uidSuffix || '',
		},
		client: {
			ua: client.ua || '',
			viewport: client.viewport || [],
			deviceId: client.deviceId || '',
			build: client.build || '',
			timezone: client.timezone || '',
		},
		context: {
			reviewId: context.reviewId || '',
			reportId: context.reportId || '',
			runId: context.runId || '',
			lastError: context.lastError || '',
		},
		diagnostics: data.diagnostics || { consent: false, console: [], network: [] },
		redactedPublic: true,
	};
}

function isStuckAutofix(doc, now) {
	const data = doc.data || {};
	if (!data.autoFix && !(data.triage && data.triage.autoFix)) return false;
	const issue = Number(data.githubIssue) || 0;
	if (!issue) return false;
	const status = String(data.status || '');
	if (status === 'done' || status === 'closed') return false;
	if (status === 'agent' && data.agentAt) {
		const age = now - msOf(data.agentAt);
		return age >= STUCK_MS;
	}
	if (status === 'autofix' || status === 'open') {
		const age = now - (msOf(data.createdAt) || msOf(data.updatedAt) || now);
		return age >= STUCK_MS || status === 'autofix';
	}
	return false;
}

/**
 * @param {{
 *   db: object,
 *   launchAgent?: Function,
 *   agentPrompt?: Function,
 *   FieldValue?: { serverTimestamp: Function },
 *   now?: number,
 *   dry?: boolean,
 * }} opts
 */
async function run(opts = {}) {
	const db = opts.db;
	const now = opts.now || Date.now();
	const dry = !!opts.dry;
	const launchAgent = opts.launchAgent;
	const agentPrompt = opts.agentPrompt || issueReports.agentPrompt;
	const FieldValue = opts.FieldValue;

	if (!db || typeof db.collection !== 'function') {
		return {
			ok: false,
			summary: 'no Firestore',
			open: 0,
			needsHuman: 0,
			autofix: 0,
			agent: 0,
			retried: 0,
			acted: null,
		};
	}

	let rows = [];
	try {
		const snap = await db.collection(COLLECTION).orderBy('createdAt', 'desc').limit(QUERY_LIMIT).get();
		rows = (snap.docs || []).map((doc) => ({ id: doc.id, data: doc.data() || {} }));
	} catch (error) {
		// Fallback when createdAt index is missing: get without order.
		try {
			const snap = await db.collection(COLLECTION).limit(QUERY_LIMIT).get();
			rows = (snap.docs || []).map((doc) => ({ id: doc.id, data: doc.data() || {} }));
		} catch (inner) {
			return {
				ok: false,
				summary: 'query failed: ' + String((inner && inner.message) || inner).slice(0, 120),
				open: 0,
				needsHuman: 0,
				autofix: 0,
				agent: 0,
				retried: 0,
				acted: null,
			};
		}
	}

	const active = rows.filter((row) => ACTIVE.has(String(row.data.status || 'open')));
	let needsHuman = 0;
	let autofix = 0;
	let agent = 0;
	active.forEach((row) => {
		const status = String(row.data.status || '');
		const triage = row.data.triage || {};
		if (status === 'agent') agent += 1;
		else if (status === 'autofix' || triage.autoFix) autofix += 1;
		else needsHuman += 1;
	});

	const stuck = active.filter((row) => isStuckAutofix(row, now)).slice(0, RETRY_CAP);
	const retried = [];
	for (const row of stuck) {
		const data = row.data;
		const issue = Number(data.githubIssue) || 0;
		const pack = publicFromDoc(data, row.id);
		const triage = data.triage || issueReports.triage(pack);
		const prompt = agentPrompt(pack, triage, issue);
		if (!prompt || !issue) continue;
		if (dry || typeof launchAgent !== 'function') {
			retried.push({ id: row.id, githubIssue: issue, dry: true });
			continue;
		}
		try {
			await launchAgent({
				prompt,
				pr: issue,
				name: 'User issue #' + issue + ' (scout retry)',
				branch: 'main',
			});
			const patch = { status: 'agent', agentAt: now, scoutRetryAt: now };
			if (FieldValue && FieldValue.serverTimestamp) {
				patch.agentAt = FieldValue.serverTimestamp();
				patch.scoutRetryAt = FieldValue.serverTimestamp();
			}
			await db.collection(COLLECTION).doc(row.id).set(patch, { merge: true });
			retried.push({ id: row.id, githubIssue: issue });
		} catch (error) {
			retried.push({
				id: row.id,
				githubIssue: issue,
				error: String((error && error.message) || error).slice(0, 160),
			});
		}
	}

	const acted = retried.length ? 'retried ' + retried.filter((r) => !r.error).length + '/' + retried.length : null;
	const ok = needsHuman < 25;
	const slice = {
		open: active.length,
		needsHuman,
		autofix,
		agent,
		retried: retried.length,
		stuck: stuck.length,
		acted,
		ok,
		why:
			active.length +
			' open · ' +
			needsHuman +
			' needs_human · ' +
			autofix +
			' autofix · ' +
			agent +
			' agent' +
			(acted ? ' · ' + acted : ''),
	};

	if (db) {
		try {
			const learned = await Learn.learnDb(db, 'issue-reports', slice, now);
			await Learn.publishAiProposals(db, learned && learned.slice, now).catch(() => null);
		} catch (error) {
			console.error('Issue reports scout learn failed:', error);
		}
	}

	const summary = slice.why;
	return Object.assign({ summary, retried }, slice);
}

module.exports = {
	run,
	STUCK_MS,
	COLLECTION,
	isStuckAutofix,
	publicFromDoc,
};
