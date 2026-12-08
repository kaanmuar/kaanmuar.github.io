'use strict';
/*
 * User "Report an issue" packets (#4877). Shared by QA-lab and Jarvis so any AI sees the same shape.
 *
 * Public GitHub issues are redacted (no emails, query strings, tokens). The full pack lives in
 * Firestore `issue_reports` for 90 days. High-confidence, known classes ask @cursor without a human.
 */

const crypto = require('crypto');

const SCHEMA_VERSION = 1;
const PARENT = 4877;
const COLLECTION = 'issue_reports';
const RETAIN_DAYS = 90;

const CATEGORIES = ['review', 'account', 'payment', 'report', 'jarvis', 'other'];
const SURFACES = ['qa-lab', 'jarvis', 'jarvis-android'];
const AREA_OF = {
	review: 'area:be',
	account: 'area:fe',
	payment: 'area:payments',
	report: 'area:fe',
	jarvis: 'area:jarvis',
	other: 'area:fe',
};

/** Classes Jarvis may hand to @cursor without a human (#4877). Keep this allowlist tight. */
const AUTO_FIX = {
	review_run_failed: {
		confidence: 0.85,
		hint: 'Reproduce from diagnostics.reviewId / lastError; fix the review path or add a FIXES row if it is a known failure class.',
	},
	jarvis_panel_error: {
		confidence: 0.85,
		hint: 'Reproduce from page.route and diagnostics.console; fix the Jarvis panel or snapshot op named in the summary.',
	},
	sign_in_blocked: {
		confidence: 0.8,
		hint: 'Check qa-review-auth and Turnstile/Firebase sign-in; do not change secrets. Fix the client error path named in lastError.',
	},
};

const failures = require('./url-review-failures');

const text = (value, max) =>
	String(value == null ? '' : value)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, max);

const block = (value, max) => String(value == null ? '' : value).slice(0, max);

/** Linear scan for Bearer / Google / JWT-looking tokens — no nested quantifiers (ReDoS gate). */
function hideTokens(value) {
	let s = String(value == null ? '' : value);
	const out = [];
	let i = 0;
	while (i < s.length) {
		const slice = s.slice(i);
		const bearer = slice.match(/^Bearer\s+\S+/i);
		const ya = slice.match(/^ya29\.\S+/);
		const jwt = slice.match(/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
		const hit = bearer || ya || jwt;
		if (hit) {
			out.push('[redacted]');
			i += hit[0].length;
			continue;
		}
		out.push(s[i]);
		i += 1;
	}
	return out.join('');
}

function hideSecrets(value) {
	return failures.hideQueries(failures.hideEmails(hideTokens(value)));
}

function scrubLines(list, maxLines, maxEach) {
	const rows = Array.isArray(list) ? list : [];
	return rows
		.slice(0, maxLines)
		.map((line) => hideSecrets(text(line, maxEach)))
		.filter(Boolean);
}

function categoryOf(value) {
	const c = text(value, 40).toLowerCase();
	return CATEGORIES.includes(c) ? c : 'other';
}

function surfaceOf(value) {
	const s = text(value, 40).toLowerCase();
	return SURFACES.includes(s) ? s : 'qa-lab';
}

function areaOf(category) {
	return AREA_OF[category] || 'area:fe';
}

/** Normalize a client payload into private + public views. Never keeps passwords or tokens. */
function normalize(raw, meta) {
	const m = meta || {};
	const input = raw && typeof raw === 'object' ? raw : {};
	const category = categoryOf(input.category);
	const surface = surfaceOf(input.surface || m.surface);
	const summary = text(input.summary, 200);
	const expected = text(input.expected, 400);
	const detail = block(input.detail || input.message, 4000);
	const pageUrl = hideSecrets(text(input.pageUrl || (input.page && input.page.url) || m.pageUrl, 500));
	const route = text((input.page && input.page.route) || input.route || m.route, 200);
	const lang = text((input.page && input.page.lang) || input.lang || m.lang, 16) || 'en';
	const consent = input.diagnostics !== false && input.attachDiagnostics !== false;

	const user = {
		email: text(input.email || (input.user && input.user.email) || m.email, 120).toLowerCase(),
		uid: text(input.uid || (input.user && input.user.uid) || m.uid, 128),
		provider: text(input.provider || (input.user && input.user.provider) || m.provider, 40),
		signedIn: !!(input.signedIn || (input.user && input.user.signedIn) || m.uid || m.email),
		name: text(input.name || (input.user && input.user.name) || m.name, 120),
	};

	const client = {
		ua: text((input.client && input.client.ua) || input.ua || m.ua, 300),
		viewport: Array.isArray(input.viewport)
			? input.viewport.slice(0, 2).map((n) => Number(n) || 0)
			: Array.isArray(input.client && input.client.viewport)
				? input.client.viewport.slice(0, 2).map((n) => Number(n) || 0)
				: [],
		deviceId: text((input.client && input.client.deviceId) || input.deviceId || m.deviceId, 80),
		build: text((input.client && input.client.build) || input.build || m.build, 80),
		timezone: text((input.client && input.client.timezone) || input.timezone || m.timezone, 80),
	};

	const context = {
		reviewId: text((input.context && input.context.reviewId) || input.reviewId, 120),
		reportId: text((input.context && input.context.reportId) || input.reportId, 120),
		lastError: hideSecrets(text((input.context && input.context.lastError) || input.lastError, 500)),
		runId: text((input.context && input.context.runId) || input.runId, 120),
	};

	const diagnostics = consent
		? {
				consent: true,
				console: scrubLines((input.diagnostics && input.diagnostics.console) || input.console, 40, 400),
				network: scrubLines((input.diagnostics && input.diagnostics.network) || input.network, 20, 400),
			}
		: { consent: false, console: [], network: [] };

	const reportId = text(input.reportId || m.reportId, 40) || crypto.randomBytes(8).toString('hex');

	const privatePack = {
		schemaVersion: SCHEMA_VERSION,
		kind: 'user_issue',
		reportId,
		category,
		surface,
		summary,
		expected,
		detail,
		page: { url: pageUrl, route, lang },
		user,
		client,
		context,
		diagnostics,
		fileURL: /^https:\/\/.+/.test(text(input.fileURL, 2048)) ? text(input.fileURL, 2048) : '',
		ip: text(m.ip, 80),
		createdAt: m.now || new Date().toISOString(),
		redactedPublic: true,
	};

	const publicPack = {
		schemaVersion: SCHEMA_VERSION,
		kind: 'user_issue',
		reportId,
		category,
		surface,
		summary: hideSecrets(summary),
		expected: hideSecrets(expected),
		page: { url: pageUrl, route, lang },
		user: {
			signedIn: user.signedIn,
			provider: user.provider || '',
			uidSuffix: user.uid ? user.uid.slice(-6) : '',
		},
		client: {
			ua: client.ua,
			viewport: client.viewport,
			deviceId: client.deviceId ? client.deviceId.slice(0, 8) + '…' : '',
			build: client.build,
			timezone: client.timezone,
		},
		context: {
			reviewId: context.reviewId,
			reportId: context.reportId,
			runId: context.runId,
			lastError: context.lastError,
		},
		diagnostics: {
			consent: diagnostics.consent,
			console: diagnostics.console.slice(0, 15),
			network: diagnostics.network.slice(0, 8),
		},
		redactedPublic: true,
	};

	return { privatePack, publicPack };
}

function validate(input) {
	const summary = text(input && input.summary, 200);
	const email = text(input && input.email, 120).toLowerCase();
	const category = categoryOf(input && input.category);
	if (summary.length < 8) return { ok: false, reason: 'summary' };
	if (email && !/^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/.test(email)) return { ok: false, reason: 'email' };
	if (!CATEGORIES.includes(category)) return { ok: false, reason: 'category' };
	return { ok: true };
}

function classify(pack) {
	const p = pack || {};
	const hay = [
		p.summary,
		p.detail,
		p.context && p.context.lastError,
		(p.diagnostics && p.diagnostics.console && p.diagnostics.console[0]) || '',
	]
		.join(' ')
		.toLowerCase();
	if (p.category === 'review' && /fail|error|timeout|stuck|crash|500|502|503/.test(hay)) return 'review_run_failed';
	if (p.category === 'jarvis' && /panel|snapshot|kpi|console|tab|error/.test(hay)) return 'jarvis_panel_error';
	if (p.category === 'account' && /sign.?in|oauth|login|turnstile|auth|blocked/.test(hay)) return 'sign_in_blocked';
	return '';
}

function triage(pack) {
	const classId = classify(pack);
	const rule = classId ? AUTO_FIX[classId] : null;
	const autoFix = !!(rule && rule.confidence >= 0.8);
	return {
		classId: classId || 'needs_human',
		confidence: rule ? rule.confidence : 0,
		autoFix,
		hint: rule ? rule.hint : 'Triage manually; not in the auto-fix allowlist.',
	};
}

function bugTitle(pack) {
	const p = pack || {};
	const cat = p.category || 'other';
	const summary = text(p.summary, 72) || 'User report';
	return 'User issue (' + cat + '): ' + summary;
}

function bugBody(publicPack, triageResult) {
	const p = publicPack || {};
	const t = triageResult || triage(p);
	const area = areaOf(p.category);
	const json = JSON.stringify(p, null, 2).slice(0, 20000);
	return [
		'**Kind:** Bug',
		'**Area:** ' +
			({
				'area:be': 'BE',
				'area:fe': 'FE',
				'area:payments': 'Payments',
				'area:jarvis': 'Jarvis',
			}[area] || 'FE'),
		'**Found while:** #4877, user Report an issue (' + (p.surface || 'qa-lab') + ')',
		'**Where it stands:** ' + (t.autoFix ? 'Dev' : 'Backlog'),
		'',
		'## What happened',
		hideSecrets(p.summary || '(no summary)'),
		p.expected ? '\n**Expected:** ' + hideSecrets(p.expected) : '',
		'',
		'### Triage',
		'- Class: `' + t.classId + '`',
		'- Confidence: ' + t.confidence,
		'- Auto-fix: ' + (t.autoFix ? 'yes' : 'no'),
		'- Hint: ' + t.hint,
		'',
		'### Context',
		'- Page: ' + ((p.page && p.page.url) || '(unknown)'),
		'- Route: ' + ((p.page && p.page.route) || '(none)'),
		'- Review: ' + ((p.context && p.context.reviewId) || '(none)'),
		'- Last error: ' + ((p.context && p.context.lastError) || '(none)'),
		'- Signed in: ' +
			(p.user && p.user.signedIn ? 'yes' : 'no') +
			(p.user && p.user.provider ? ' (' + p.user.provider + ')' : ''),
		'',
		'## Fix',
		t.autoFix
			? 'Jarvis may ask @cursor. Private pack: Firestore `issue_reports/' + (p.reportId || '') + '` (90 days).'
			: 'Not written yet. Private pack: Firestore `issue_reports/' + (p.reportId || '') + '` (90 days).',
		'',
		'```issue-report',
		json,
		'```',
	]
		.filter((line) => line !== '')
		.join('\n')
		.slice(0, 60000);
}

function agentPrompt(publicPack, triageResult, issueNumber) {
	const p = publicPack || {};
	const t = triageResult || triage(p);
	return [
		'Fix user-reported issue #' + (issueNumber || '') + ' (' + t.classId + ').',
		'Report id: ' + (p.reportId || '') + '. Surface: ' + (p.surface || '') + '. Category: ' + (p.category || '') + '.',
		'Summary: ' + hideSecrets(p.summary || ''),
		p.expected ? 'Expected: ' + hideSecrets(p.expected) : '',
		'Page: ' + ((p.page && p.page.url) || '') + ' route ' + ((p.page && p.page.route) || ''),
		'Last error: ' + ((p.context && p.context.lastError) || ''),
		'Review id: ' + ((p.context && p.context.reviewId) || '(none)'),
		t.hint,
		'Read the ```issue-report block on the issue. Do not ask for passwords or tokens. Open a PR that fixes the root cause and cite #' +
			(issueNumber || '') +
			'.',
		'Console (redacted):',
		((p.diagnostics && p.diagnostics.console) || []).slice(0, 8).join('\n') || '(none)',
	]
		.filter(Boolean)
		.join('\n')
		.slice(0, 12000);
}

/**
 * Persist private pack, open a board issue under #4877, optionally return autofix prompt.
 * deps: { db, FieldValue, openIssue({ title, body, labels, parent }), now? }
 */
async function submit(raw, meta, deps) {
	const check = validate(raw);
	if (!check.ok) {
		const err = new Error('invalid:' + check.reason);
		err.code = 'invalid-argument';
		throw err;
	}
	const { privatePack, publicPack } = normalize(raw, meta);
	const decision = triage(privatePack);
	const title = bugTitle(publicPack);
	const body = bugBody(publicPack, decision);
	const labels = ['bug', areaOf(privatePack.category)];

	const ref = deps.db.collection(COLLECTION).doc(privatePack.reportId);
	await ref.set({
		...privatePack,
		status: 'open',
		triage: decision,
		githubIssue: null,
		githubUrl: '',
		autoFix: decision.autoFix,
		expireAt: new Date(Date.now() + RETAIN_DAYS * 86400000),
		createdAt: deps.FieldValue ? deps.FieldValue.serverTimestamp() : privatePack.createdAt,
	});

	let issue = null;
	if (typeof deps.openIssue === 'function') {
		issue = await deps.openIssue({ title, body, labels, parent: PARENT });
		const number = Number(issue && issue.number) || 0;
		const url = (issue && issue.html_url) || '';
		await ref.set(
			{
				githubIssue: number || null,
				githubUrl: url,
				status: decision.autoFix ? 'autofix' : 'open',
			},
			{ merge: true }
		);
		publicPack.githubIssue = number || null;
	}

	const number = Number(issue && issue.number) || 0;
	return {
		ok: true,
		reportId: privatePack.reportId,
		githubIssue: number || null,
		githubUrl: (issue && issue.html_url) || '',
		triage: decision,
		autoFix: decision.autoFix,
		prompt: decision.autoFix ? agentPrompt(publicPack, decision, number) : '',
		publicPack,
	};
}

module.exports = {
	SCHEMA_VERSION,
	PARENT,
	COLLECTION,
	RETAIN_DAYS,
	CATEGORIES,
	SURFACES,
	AUTO_FIX,
	hideSecrets,
	normalize,
	validate,
	classify,
	triage,
	bugTitle,
	bugBody,
	agentPrompt,
	areaOf,
	submit,
};
