'use strict';
/*
 * Issue-reports scout (#5248 / #5275): poll Firestore issue_reports for open / autofix / stalled
 * agent filings, retry @cursor when autofix never launched, and Learn into Jarvis.
 *
 * run({ db, now, launchAgent, learnDb }) -> { note, stats, learned? }
 */

const reports = require('./issue-reports');

const STUCK_MS = 30 * 60 * 1000;
const MAX_TRIES = 3;
const PAGE = 80;

const toMs = (v) => {
	if (v == null || v === '') return NaN;
	if (typeof v.toDate === 'function') return v.toDate().getTime();
	if (v instanceof Date) return v.getTime();
	if (typeof v === 'number') return v;
	return Date.parse(String(v));
};

function isStuck(doc, now) {
	const d = doc || {};
	if ((Number(d.agentTries) || 0) >= MAX_TRIES) return false;
	if (d.status === 'autofix' && !d.agentAt) {
		const at = toMs(d.createdAt) || toMs(d.updatedAt) || 0;
		return now - at >= STUCK_MS;
	}
	if (d.status === 'agent' && d.agentError) {
		const at = toMs(d.agentAt) || toMs(d.createdAt) || 0;
		return now - at >= STUCK_MS;
	}
	return false;
}

async function loadOpen(db) {
	const snap = await db
		.collection(reports.COLLECTION)
		.where('status', 'in', ['open', 'autofix', 'agent'])
		.limit(PAGE)
		.get();
	return snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
}

async function run({ db, now = Date.now(), launchAgent, learnDb, FieldValue } = {}) {
	const rows = await loadOpen(db);
	const stats = {
		open: rows.filter((r) => r.status === 'open').length,
		autofix: rows.filter((r) => r.status === 'autofix').length,
		agent: rows.filter((r) => r.status === 'agent').length,
		stuck: 0,
		retried: 0,
		retryFailed: 0,
	};
	const stuck = rows.filter((r) => isStuck(r, now));
	stats.stuck = stuck.length;

	for (const row of stuck) {
		if (typeof launchAgent !== 'function' || !row.githubIssue || !row.autoFix) continue;
		const publicPack = {
			reportId: row.id || row.reportId,
			summary: row.summary,
			expected: row.expected,
			category: row.category,
			surface: row.surface,
			page: row.page,
			context: row.context,
			diagnostics: row.diagnostics,
			githubIssue: row.githubIssue,
		};
		const triage = row.triage || reports.triage(publicPack);
		const prompt = reports.agentPrompt(publicPack, triage, row.githubIssue);
		try {
			await launchAgent({
				prompt,
				pr: row.githubIssue,
				name: 'User issue #' + row.githubIssue + ' (retry)',
				branch: 'main',
			});
			await db
				.collection(reports.COLLECTION)
				.doc(row.id)
				.set(
					{
						status: 'agent',
						agentAt: FieldValue ? FieldValue.serverTimestamp() : new Date(now).toISOString(),
						agentError: '',
						agentTries: (Number(row.agentTries) || 0) + 1,
						scoutRetryAt: new Date(now).toISOString(),
					},
					{ merge: true }
				);
			stats.retried += 1;
		} catch (error) {
			stats.retryFailed += 1;
			await db
				.collection(reports.COLLECTION)
				.doc(row.id)
				.set(
					{
						agentError: String((error && error.message) || error).slice(0, 200),
						agentTries: (Number(row.agentTries) || 0) + 1,
						scoutRetryAt: new Date(now).toISOString(),
					},
					{ merge: true }
				)
				.catch(() => null);
		}
	}

	let learned = null;
	if (typeof learnDb === 'function') {
		learned = await learnDb(
			'issue-reports',
			{
				open: stats.open,
				autofix: stats.autofix,
				agent: stats.agent,
				stuck: stats.stuck,
				retried: stats.retried,
				retryFailed: stats.retryFailed,
				sample: rows.slice(0, 8).map((r) => ({
					id: r.id,
					status: r.status,
					classId: (r.triage && r.triage.classId) || '',
					issue: r.githubIssue || null,
				})),
			},
			now
		);
	}

	const note =
		stats.open +
		' open, ' +
		stats.autofix +
		' autofix, ' +
		stats.agent +
		' agent, ' +
		stats.stuck +
		' stuck, ' +
		stats.retried +
		' retried' +
		(stats.retryFailed ? ', ' + stats.retryFailed + ' retry failed' : '');
	return { note, stats, learned };
}

module.exports = { run, isStuck, loadOpen, STUCK_MS, MAX_TRIES };
