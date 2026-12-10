#!/usr/bin/env node
'use strict';
/*
 * Branch-health monitor (#5094): survey open non-draft PRs + Pages deploy so nothing
 * stays silently CONFLICTING, red/queued on required checks, stale after a green main,
 * or lagging a Pages deploy. Default is report-only (--dry-run); --apply refreshes
 * stale PRs (#2245) and can workflow_dispatch pages.yml when main tip is undeployed.
 *
 *   node scripts/branch-health-monitor.js [--dry-run] [--apply] [--json]
 *   node scripts/branch-health-monitor.js --classify-fixture <file.json>
 *
 * Default: classify + sticky ops issue (no refresh/Pages).
 * --dry-run: print only (no issue, no acts). --apply: also refresh stale PRs + Pages dispatch.
 * Sticky issue title: "Branch health: open PRs need attention (#5094)"
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const REPO = process.env.GITHUB_REPOSITORY || 'kaanmuar/kaanmuar.github.io';
const ISSUE_TITLE = 'Branch health: open PRs need attention (#5094)';
const REQUIRED_DEFAULT = ['Lint Code', 'playwright', 'recheck-redos', 'url-review-unit'];
const PENDING_STUCK_MS = Number(process.env.BRANCH_HEALTH_PENDING_MS || 45 * 60 * 1000);
const STALE_REFRESH_CAP = Number(process.env.BRANCH_HEALTH_REFRESH_CAP || 8);
const PAGES_WORKFLOW = '.github/workflows/pages.yml';

const gh = (args, opts = {}) => {
	const out = execFileSync('gh', args, {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
		maxBuffer: 32 << 20,
		...opts,
	});
	return out;
};

const ghJson = (args) => JSON.parse(gh(args));

/** Pure: classify one PR snapshot. */
function classifyPr(pr, { now = Date.now(), required = REQUIRED_DEFAULT, pendingStuckMs = PENDING_STUCK_MS } = {}) {
	if (pr.draft) return { kind: 'draft', reasons: ['draft'] };
	const reasons = [];
	const state = String(pr.mergeStateStatus || pr.mergeable_state || '').toUpperCase();
	const mergeable = pr.mergeable;
	if (mergeable === false || state === 'DIRTY' || state === 'CONFLICTING') {
		reasons.push('conflicts');
	}
	if (state === 'BEHIND') reasons.push('behind');

	const checks = Array.isArray(pr.checks) ? pr.checks : [];
	const byName = new Map(checks.map((c) => [c.name, c]));
	const failing = [];
	const pending = [];
	const stuck = [];
	for (const name of required) {
		const c = byName.get(name);
		if (!c) {
			pending.push(name + ' (missing)');
			continue;
		}
		const conclusion = (c.conclusion || '').toUpperCase();
		const status = (c.status || '').toUpperCase();
		if (conclusion === 'FAILURE' || conclusion === 'TIMED_OUT' || conclusion === 'CANCELLED') {
			failing.push(name);
		} else if (!conclusion || conclusion === '' || status === 'QUEUED' || status === 'IN_PROGRESS' || status === 'PENDING') {
			pending.push(name);
			const started = c.startedAt ? Date.parse(c.startedAt) : 0;
			if (started && now - started >= pendingStuckMs) stuck.push(name);
		}
	}
	if (failing.length) reasons.push('failing:' + failing.join(','));
	if (stuck.length) reasons.push('pending_stuck:' + stuck.join(','));
	else if (pending.length && !failing.length) reasons.push('pending:' + pending.join(','));

	if (!reasons.length && (state === 'CLEAN' || state === 'HAS_HOOKS' || mergeable === true)) {
		return { kind: 'clean', reasons: [] };
	}
	if (!reasons.length) return { kind: 'unknown', reasons: [state || 'unclassified'] };

	const kind = reasons.some((r) => r === 'conflicts')
		? 'conflicts'
		: reasons.some((r) => r.startsWith('failing:'))
			? 'failing'
			: reasons.some((r) => r.startsWith('pending_stuck:'))
				? 'pending_stuck'
				: reasons.some((r) => r === 'behind')
					? 'behind'
					: reasons.some((r) => r.startsWith('pending:'))
						? 'pending'
						: 'attention';
	return { kind, reasons, failing, pending, stuck };
}

function summarize(rows, pages) {
	const open = rows.filter((r) => r.kind !== 'draft');
	const groups = {};
	for (const r of open) {
		(groups[r.kind] || (groups[r.kind] = [])).push(r);
	}
	const lines = [];
	lines.push(`Open non-draft PRs: ${open.length}`);
	for (const kind of ['conflicts', 'failing', 'pending_stuck', 'pending', 'behind', 'attention', 'clean', 'unknown']) {
		const list = groups[kind] || [];
		if (!list.length) continue;
		lines.push(`## ${kind} (${list.length})`);
		for (const r of list) {
			const why = r.reasons && r.reasons.length ? ` — ${r.reasons.join('; ')}` : '';
			lines.push(`- #${r.number} ${r.title}${why}`);
		}
	}
	if (pages) {
		lines.push('## pages');
		lines.push(
			pages.lag
				? `- lag: main \`${pages.mainSha.slice(0, 8)}\` not on latest successful Pages deploy \`${(pages.deploySha || '').slice(0, 8) || 'none'}\``
				: `- ok: Pages deploy matches main \`${pages.mainSha.slice(0, 8)}\``
		);
	}
	const needs = open.filter((r) => r.kind !== 'clean');
	return {
		text: lines.join('\n'),
		needs,
		clean: (groups.clean || []).length,
		pagesLag: !!(pages && pages.lag),
	};
}

function gatherPrs(required) {
	const pulls = ghJson([
		'pr',
		'list',
		'--repo',
		REPO,
		'--state',
		'open',
		'--limit',
		'100',
		'--json',
		'number,title,isDraft,mergeable,mergeStateStatus,url,headRefOid,statusCheckRollup,updatedAt',
	]);
	return pulls.map((p) => {
		const checks = (p.statusCheckRollup || []).map((c) => ({
			name: c.name,
			conclusion: c.conclusion,
			status: c.status,
			startedAt: c.startedAt || c.completedAt || null,
		}));
		return {
			number: p.number,
			title: (p.title || '').slice(0, 80),
			draft: !!p.isDraft,
			mergeable: p.mergeable === 'MERGEABLE' ? true : p.mergeable === 'CONFLICTING' ? false : null,
			mergeStateStatus: p.mergeStateStatus,
			url: p.url,
			headSha: p.headRefOid,
			checks,
			updatedAt: p.updatedAt,
			required,
		};
	});
}

function gatherPages() {
	const main = ghJson(['api', `repos/${REPO}/commits/main`, '--jq', '{sha:.sha}']);
	const runs = ghJson([
		'run',
		'list',
		'--repo',
		REPO,
		'--workflow',
		'pages.yml',
		'--branch',
		'main',
		'--limit',
		'15',
		'--json',
		'databaseId,conclusion,headSha,event,status',
	]);
	const ok = runs.find((r) => r.conclusion === 'success' && (r.event === 'push' || r.event === 'workflow_dispatch'));
	const deploySha = ok ? ok.headSha : null;
	return {
		mainSha: main.sha,
		deploySha,
		lag: !deploySha || deploySha !== main.sha,
	};
}

function requiredChecks() {
	try {
		const list = ghJson([
			'api',
			`repos/${REPO}/rules/branches/main`,
			'--jq',
			'[.[] | select(.type == "required_status_checks") | .parameters.required_status_checks[].context] | unique',
		]);
		if (Array.isArray(list) && list.length) return list;
	} catch (_) {
		/* fall through */
	}
	return REQUIRED_DEFAULT;
}

function upsertIssue(body, { dryRun }) {
	const existing = ghJson([
		'issue',
		'list',
		'--repo',
		REPO,
		'--state',
		'open',
		'--search',
		`in:title "${ISSUE_TITLE}"`,
		'--json',
		'number,title',
		'--limit',
		'5',
	]).find((i) => i.title === ISSUE_TITLE);
	if (dryRun) {
		console.log(existing ? `dry-run: would comment on #${existing.number}` : 'dry-run: would open sticky issue');
		return existing ? existing.number : null;
	}
	const file = path.join(require('os').tmpdir(), `branch-health-${Date.now()}.md`);
	fs.writeFileSync(file, body);
	try {
		if (existing) {
			gh(['issue', 'comment', String(existing.number), '--repo', REPO, '--body-file', file]);
			return existing.number;
		}
		const url = gh([
			'issue',
			'create',
			'--repo',
			REPO,
			'--title',
			ISSUE_TITLE,
			'--body-file',
			file,
			'--label',
			'area:Ops',
		]).trim();
		const n = Number((url.match(/\/issues\/(\d+)/) || [])[1]);
		return n || null;
	} finally {
		try {
			fs.unlinkSync(file);
		} catch (_) {
			/* ignore */
		}
	}
}

function applyRefresh({ dryRun }) {
	if (dryRun) {
		console.log('dry-run: would run scripts/refresh-prs.sh (cap via jarvis budget)');
		return { refreshed: 0 };
	}
	const jarvis = require('../functions/jarvis');
	const token = process.env.GITHUB_TOKEN || gh(['auth', 'token']).trim();
	const budget = { left: STALE_REFRESH_CAP, until: Infinity, seen: new Set() };
	return jarvis
		.rerunCi(fetch, token, 'E2E and Visual Tests', { rerunMain: false, budget })
		.then((res) => {
			console.log(res.note || JSON.stringify(res));
			return res;
		});
}

function applyPages({ dryRun, pages }) {
	if (!pages || !pages.lag) return Promise.resolve(null);
	if (dryRun) {
		console.log(`dry-run: would dispatch ${PAGES_WORKFLOW} on main`);
		return Promise.resolve(null);
	}
	const jarvis = require('../functions/jarvis');
	const token = process.env.GITHUB_TOKEN || gh(['auth', 'token']).trim();
	return jarvis.dispatchMain(fetch, token, PAGES_WORKFLOW).then((res) => {
		console.log('pages dispatch', res || 'ok');
		return res;
	});
}

function markdownReport(summary, meta) {
	const when = new Date(meta.now).toISOString();
	return [
		`Detected by branch-health-monitor at ${when} (sha ${(meta.sha || 'local').slice(0, 9)}).`,
		'',
		'Parent: #5094. Report-only unless the workflow ran with `apply=true`.',
		'',
		'## Snapshot',
		'',
		'```',
		summary.text,
		'```',
		'',
		summary.needs.length
			? `${summary.needs.length} PR(s) need attention; ${summary.clean} clean.`
			: `All ${summary.clean} open non-draft PR(s) look clean.`,
		summary.pagesLag ? 'Pages deploy lags main tip.' : 'Pages deploy matches main (or no lag detected).',
		'',
		'Safe acts when apply is on: refresh stale PRs after green main (#2245); workflow_dispatch Pages.',
		'No auto-merge (jarvis-merge / #2959).',
	].join('\n');
}

async function main(argv) {
	const dryRun = argv.includes('--dry-run');
	const apply = argv.includes('--apply');
	const asJson = argv.includes('--json');
	const fixtureIdx = argv.indexOf('--classify-fixture');
	if (fixtureIdx >= 0) {
		const file = argv[fixtureIdx + 1];
		const data = JSON.parse(fs.readFileSync(file, 'utf8'));
		const rows = (data.prs || data).map((pr) => {
			const c = classifyPr(pr, { now: data.now ? Date.parse(data.now) : Date.now(), required: data.required });
			return { number: pr.number, title: pr.title, ...c };
		});
		const summary = summarize(rows, data.pages);
		if (asJson) {
			process.stdout.write(JSON.stringify({ rows, summary }, null, 2) + '\n');
		} else {
			console.log(summary.text);
		}
		return summary.needs.length ? 1 : 0;
	}

	const required = requiredChecks();
	const now = Date.now();
	const prs = gatherPrs(required);
	const rows = prs.map((pr) => {
		const c = classifyPr(pr, { now, required });
		return { number: pr.number, title: pr.title, url: pr.url, ...c };
	});
	const pages = gatherPages();
	const summary = summarize(rows, pages);
	const sha = process.env.GITHUB_SHA || '';
	const body = markdownReport(summary, { now, sha });

	if (process.env.GITHUB_STEP_SUMMARY) {
		fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, body + '\n');
	}
	if (asJson) {
		process.stdout.write(JSON.stringify({ dryRun, required, rows, pages, summary }, null, 2) + '\n');
	} else {
		console.log(summary.text);
	}

	// Always keep the sticky issue fresh unless --dry-run (local print-only).
	const issueN = upsertIssue(body, { dryRun });
	if (issueN) console.log(`issue #${issueN}`);

	if (apply && (summary.needs.length || summary.pagesLag)) {
		await applyRefresh({ dryRun: false });
		await applyPages({ dryRun: false, pages });
	} else if (!apply && (summary.needs.length || summary.pagesLag)) {
		console.log('report-only: pass --apply to refresh stale PRs / dispatch Pages');
	}

	// Exit 0 after a successful survey so the cron stays green for opsWatchdog gaps;
	// the sticky issue is the alert. Fixture mode still returns 1 when needs > 0.
	return 0;
}

module.exports = { classifyPr, summarize, ISSUE_TITLE, REQUIRED_DEFAULT, PENDING_STUCK_MS };

if (require.main === module) {
	main(process.argv.slice(2)).then(
		(code) => process.exit(code),
		(err) => {
			console.error(err && err.stack ? err.stack : err);
			process.exit(2);
		}
	);
}
