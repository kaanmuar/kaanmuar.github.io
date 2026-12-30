'use strict';
/*
 * Shared scout learn loop (#4237). Private to Carlos and the scouts — never public hub/PR
 * copy. Every scout reflects after a run: lessons, odds, exceptions, in-scope knowledge,
 * and (on a cadence) questions with decision options. Authoritative store is Firestore
 * (jarvis_settings/scout-learn-<scout>); CLI may cache under scripts/scout-learn/<scout>.json
 * for the scout itself. Jarvis Learn tab reads jarvisBundle / source().
 * Nothing here edits tool-arsenal.mdc.
 */
const fs = require('fs');
const path = require('path');

const DAY = 86400000;
const DEFAULT_DIR = path.join(__dirname, '..', 'scripts', 'scout-learn');
const SCOUTS = [
	'tool',
	'engagement',
	'field-sweep',
	'trending',
	'hound',
	'buffer-media',
	'promoter',
	'agency-prospect',
	'live-reports',
	'pages-weight',
	'url-run',
	'repo-clones',
	'marketing-health',
	'email-prospect',
	'posts',
	'holidays',
];
const ASK_EVERY_MS = {
	tool: 5 * DAY,
	engagement: 1 * DAY,
	'field-sweep': 2 * DAY,
	trending: 2 * DAY,
	hound: 1 * DAY,
	'buffer-media': 1 * DAY,
	promoter: 5 * DAY,
	'agency-prospect': 5 * DAY,
	'live-reports': 1 * DAY,
	'pages-weight': 5 * DAY,
	'url-run': 1 * DAY,
	'repo-clones': 5 * DAY,
	'marketing-health': 1 * DAY,
	'email-prospect': 1 * DAY,
	posts: 1 * DAY,
	holidays: 1 * DAY,
};

/** Private data branches Jarvis github-work pulls into Firestore when FIREBASE_SA is missing (#5090 / #4714). */
const LEARN_BRANCHES = {
	tool: { branch: 'tool-scout-data', file: 'tool.json' },
	hound: { branch: 'hound-scouts-data', file: 'hound.json' },
	promoter: { branch: 'promoter-scout-data', file: 'promoter.json' },
	'field-sweep': { branch: 'field-sweep-data', file: 'field-sweep.json' },
	trending: { branch: 'trending-scout-data', file: 'trending.json' },
	'buffer-media': { branch: 'buffer-media-data', file: 'buffer-media.json' },
	'repo-clones': { branch: 'repo-clone-scout-data', file: 'repo-clones.json' },
	'email-prospect': { branch: 'email-prospect-scout-data', file: 'email-prospect.json' },
	posts: { branch: 'posts-scout-data', file: 'posts.json' },
};
const MAX = { lessons: 20, knowledge: 60, odds: 12, exceptions: 18, questions: 8, asked: 40 };

const text = (v, n) =>
	String(v === null || v === undefined ? '' : v)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, n || 240);

const clip = (list, n) => (Array.isArray(list) ? list : []).filter(Boolean).slice(0, n);

const filePath = (scout) => path.join(module.exports.DIR || DEFAULT_DIR, scout + '.json');
const stateDoc = (scout) => 'scout-learn-' + scout;

/** Decision buttons on open questions (Jarvis Learn tab). */
const OPTIONS = {
	tool: [
		{ id: 'ticket', label: 'Ticket it' },
		{ id: 'skip', label: 'Skip' },
		{ id: 'suppress', label: 'known.json' },
		{ id: 'later', label: 'Ask later' },
	],
	engagement: [
		{ id: 'fix', label: 'Fix it' },
		{ id: 'pause', label: 'Keep as-is' },
		{ id: 'ignore', label: 'Ignore' },
		{ id: 'later', label: 'Ask later' },
	],
	'field-sweep': [
		{ id: 'approve', label: 'Approve in hub' },
		{ id: 'dismiss', label: 'Dismiss' },
		{ id: 'expand-sources', label: 'Expand sources' },
		{ id: 'later', label: 'Ask later' },
	],
	trending: [
		{ id: 'wire-ui', label: 'Wire #3814' },
		{ id: 'keep-file', label: 'Keep file-only' },
		{ id: 'drop', label: 'Drop scout' },
		{ id: 'later', label: 'Ask later' },
	],
	hound: [
		{ id: 'reply', label: 'Approve reply' },
		{ id: 'connect', label: 'Queue LinkedIn' },
		{ id: 'seed', label: 'Publish seed' },
		{ id: 'skip', label: 'Skip' },
		{ id: 'later', label: 'Ask later' },
	],
	'buffer-media': [
		{ id: 'remedia', label: 'Run remedia' },
		{ id: 'ticket', label: 'Ticket it' },
		{ id: 'ignore', label: 'Ignore' },
		{ id: 'later', label: 'Ask later' },
	],
	promoter: [
		{ id: 'draft', label: 'Draft intros' },
		{ id: 'expand-kinds', label: 'Expand kinds' },
		{ id: 'skip', label: 'Skip batch' },
		{ id: 'later', label: 'Ask later' },
	],
	'agency-prospect': [
		{ id: 'more-metros', label: 'More metros' },
		{ id: 'enrich-emails', label: 'Prioritize emails' },
		{ id: 'hold', label: 'Hold volume' },
		{ id: 'later', label: 'Ask later' },
	],
	'live-reports': [
		{ id: 'dispatch', label: 'Dispatch catch-up' },
		{ id: 'cards-only', label: 'Cards only' },
		{ id: 'ignore', label: 'Ignore' },
		{ id: 'later', label: 'Ask later' },
	],
	'pages-weight': [
		{ id: 'offload', label: 'Offload to Release' },
		{ id: 'ticket', label: 'Ticket it' },
		{ id: 'ignore', label: 'Ignore' },
		{ id: 'later', label: 'Ask later' },
	],
	'url-run': [
		{ id: 'fix', label: 'Fix pipeline' },
		{ id: 'ticket', label: 'Ticket it' },
		{ id: 'ignore', label: 'Ignore' },
		{ id: 'later', label: 'Ask later' },
	],
	'repo-clones': [
		{ id: 'ticket', label: 'Ticket clone' },
		{ id: 'ignore', label: 'Ignore fork' },
		{ id: 'later', label: 'Ask later' },
	],
	'marketing-health': [
		{ id: 'refill-in', label: 'Refill /in/ CSVs' },
		{ id: 'scrape-company', label: 'Scrape company URLs' },
		{ id: 'ignore', label: 'Ignore' },
		{ id: 'later', label: 'Ask later' },
	],
	'email-prospect': [
		{ id: 'keep-watching', label: 'Keep watching' },
		{ id: 'pause-campaigns', label: 'Pause Instantly' },
		{ id: 'expand-wave', label: 'Expand wave' },
		{ id: 'later', label: 'Ask later' },
	],
	posts: [
		{ id: 'review', label: 'Review drafts' },
		{ id: 'keep-file', label: 'Keep file-only' },
		{ id: 'drop', label: 'Drop scout' },
		{ id: 'later', label: 'Ask later' },
	],
	holidays: [
		{ id: 'keep-growing', label: 'Keep growing' },
		{ id: 'hold', label: 'Hold this boost' },
		{ id: 'reset', label: 'Reset boost' },
		{ id: 'later', label: 'Ask later' },
	],
};

function withOptions(scout, q) {
	const opts = OPTIONS[scout] || OPTIONS.tool;
	return Object.assign({}, q, { options: (q && q.options) || opts, private: true });
}

function emptyState(scout) {
	return {
		scout,
		runs: 0,
		at: '',
		private: true,
		lessons: [],
		knowledge: [],
		exceptions: [],
		odds: [],
		openQuestions: [],
		asked: [],
		askedAt: '',
		lastStats: {},
	};
}

function normalizeScout(name) {
	const s = text(name, 40);
	if (s === 'field') return 'field-sweep';
	if (s === 'buffer' || s === 'buffer-doc' || s === 'linkedin-media') return 'buffer-media';
	if (s === 'agency' || s === 'agencies') return 'agency-prospect';
	if (s === 'promoters') return 'promoter';
	if (s === 'pages' || s === 'pages-size') return 'pages-weight';
	if (s === 'url-run-scout' || s === 'urlrun' || s === 'url-report') return 'url-run';
	if (s === 'clones' || s === 'clone-scout' || s === 'blindar-clones') return 'repo-clones';
	if (s === 'marketing' || s === 'linkedin-health' || s === 'mk-health') return 'marketing-health';
	if (s === 'email' || s === 'ep5391' || s === 'gmail-prospect') return 'email-prospect';
	if (s === 'posts-scout' || s === 'publications' || s === 'flyers') return 'posts';
	if (s === 'holiday' || s === 'holiday-boost' || s === 'dates') return 'holidays';
	return SCOUTS.includes(s) ? s : 'tool';
}

/** Build lessons / odds / questions from one run's stats. */
function analyze(scout, stats, prior, now) {
	const s = stats || {};
	const at = new Date(now).toISOString();
	const lessons = [];
	const odds = [];
	const exceptions = [];
	const knowledge = [];
	const questions = [];

	if (scout === 'tool') {
		const teaching =
			s.teach === true ||
			(Array.isArray(s.knowledge) && s.knowledge.length) ||
			(Array.isArray(s.lessons) && s.lessons.length) ||
			Array.isArray(s.drift) ||
			Array.isArray(s.traps) ||
			Array.isArray(s.flags);
		let drift = 0;
		if (Array.isArray(s.drift)) {
			s.drift.forEach((d) => {
				if (d && d.id && (d.note || d.text))
					knowledge.push({
						key: 'ci:' + text(d.id, 40),
						text: text(d.note || d.text, 240),
						at,
					});
			});
		} else drift = Number(s.drift) || 0;
		const candidates = Number(s.candidates) || 0;
		let traps = 0;
		if (Array.isArray(s.traps)) {
			s.traps.forEach((t) => {
				if (t && t.id && (t.note || t.text))
					knowledge.push({
						key: 'tool:trap:' + text(t.id, 40),
						text: text(t.note || t.text, 240),
						at,
					});
			});
		} else traps = Number(s.traps) || 0;
		let flags = 0;
		if (Array.isArray(s.flags)) {
			s.flags.forEach((f) => {
				if (f && f.id && (f.note || f.text))
					knowledge.push({
						key: 'tool:flag:' + text(f.id, 40),
						text: text(f.note || f.text, 240),
						at,
					});
			});
		} else flags = Number(s.flags) || 0;
		clip(s.knowledge, 12).forEach((k) => {
			if (k && k.key && (k.text || k.note))
				knowledge.push({ key: text(k.key, 60), text: text(k.text || k.note, 240), at });
		});
		clip(s.lessons, MAX.lessons).forEach((l) => {
			if (typeof l === 'string' && l.trim()) lessons.push(text(l, 240));
		});
		if (drift) lessons.push(drift + ' arsenal drift row' + (drift === 1 ? '' : 's') + ' need a human look.');
		if (candidates)
			lessons.push(candidates + ' new candidate' + (candidates === 1 ? '' : 's') + '; ticket only what fits a corner.');
		if (!drift && !candidates && !teaching) lessons.push('Arsenal checked clean; no new usable candidates this week.');
		if (traps)
			lessons.push(traps + ' trap/unknown license hit' + (traps === 1 ? '' : 's') + ' kept out of the usable list.');
		if (flags) lessons.push(flags + ' README flag' + (flags === 1 ? '' : 's') + ' on permissive/attribution hits.');
		odds.push({
			id: 'usable-candidates',
			p: candidates ? Math.min(0.85, 0.35 + candidates * 0.08) : 0.15,
			claim: candidates
				? candidates + ' candidates may deserve an arsenal ticket'
				: 'quiet week; low chance of a new arsenal row',
		});
		if (drift)
			odds.push({
				id: 'drift-real',
				p: Math.min(0.9, 0.5 + drift * 0.1),
				claim: drift + ' drift row' + (drift === 1 ? '' : 's') + ' likely need a row update or known.json suppress',
			});
		(s.corners || []).forEach((c) => {
			if (c && c.usable)
				knowledge.push({
					key: 'tool:corner:' + c.id,
					text: 'Corner ' + c.id + ' (' + text(c.name, 60) + '): ' + c.usable + ' usable, ' + (c.traps || 0) + ' traps',
					at,
				});
			else if (c && c.id && (c.note || c.text))
				knowledge.push({
					key: 'tool:corner:' + c.id,
					text: text(c.note || c.text, 240),
					at,
				});
		});
		exceptions.push({ id: 'no-auto-arsenal', reason: 'Scout never edits tool-arsenal.mdc; Carlos tickets each row.' });
		if (candidates)
			questions.push({
				id: 'tool:ticket-candidates',
				text:
					"Ticket any of this week's " +
					candidates +
					' tool-scout candidates, skip them, or add suppressions to known.json?',
				why: 'new arsenal candidates',
			});
		if (drift)
			questions.push({
				id: 'tool:drift-' + drift,
				text:
					'Resolve ' +
					drift +
					' arsenal drift row' +
					(drift === 1 ? '' : 's') +
					': update the row, suppress in known.json, or leave?',
				why: 'arsenal drift',
			});
	} else if (scout === 'engagement') {
		const fresh = Number(s.fresh) || 0;
		const drafted = Number(s.drafted) || 0;
		const readTotal = s.read ? Object.values(s.read).reduce((a, b) => a + Number(b || 0), 0) : 0;
		if (fresh) lessons.push(fresh + ' fresh post' + (fresh === 1 ? '' : 's') + ' ingested.');
		if (drafted) lessons.push(drafted + ' reply draft' + (drafted === 1 ? '' : 's') + ' waiting for review.');
		if (readTotal) lessons.push(readTotal + ' posts read across networks.');
		if (s.paused) lessons.push('Engagement is paused; learning still records the envelope.');
		if (s.aiError) lessons.push('Gemini: ' + text(s.aiError, 120));
		(s.needs || []).slice(0, 4).forEach((need) => lessons.push('Need: ' + text(need, 160)));
		const errN = s.errors ? Object.keys(s.errors).length : 0;
		if (errN)
			exceptions.push({
				id: 'read-errors',
				reason: errN + ' network read error' + (errN === 1 ? '' : 's') + ' this run.',
			});
		exceptions.push({
			id: 'human-gate-replies',
			reason: 'Reply drafts stay human-gated; discovery/competitor posts get no AI reply.',
		});
		// Standing playbook (#4523): Mac browser session skew (LinkedIn/X/Reddit cold while API networks stay hot).
		exceptions.push({
			id: 'mac-sqlite-cookies',
			reason:
				'Do not decrypt or copy Cursor/Chrome Cookies DB into the agent; use storageState vault or CDP harvest (#4523).',
		});
		exceptions.push({
			id: 'discovery-not-trending',
			reason:
				'Discovery uses problem/workflow phrases (staging, broken links, CWV, a11y) in regional languages; trending hashtags stay a capped sidecar (#4542 / #3814).',
		});
		knowledge.push({
			key: 'engagement:mac-session-vault',
			text: 'Mac browser sessions: vault first (session-status / snapshot / restore-sessions), harvest --cdp for decrypted cookies, never Chrome SQLite fights; 429 → hold 12h, no login-spam (#4523).',
			at,
		});
		knowledge.push({
			key: 'engagement:discovery-lanes',
			text: 'Mac/Mastodon discovery: 12-query lanes (4 EN core / 5 regional / 3 wildcard), packs rotate APAC→Europe→LatAm→…; topics include Staging/Broken/Visual/Shipping in 17 langs (#4542).',
			at,
		});
		// Gemini consult 2026-11-29 (#4561): phased live, never global flip; pulse KPIs.
		knowledge.push({
			key: 'engagement:live-rollout',
			text: 'Do not flip global live blindly. API-first (Bluesky/Mastodon/YouTube) at ~30% caps, then X/Reddit canary, then Meta/TikTok one-per-week at low caps. Keep replies human-gated. No catch-up bursts after Mac sleep (#4561).',
			at,
		});
		knowledge.push({
			key: 'engagement:pulse',
			text: 'Engagement pulse (#4561): green≤35m scout/Mac, yellow 36–90m, red>90m in 07–22 Bogotá; action success≥95% green; approval expiry<15% green; caps 20–85% green. Jarvis Engagement + Ask read pulse.',
			at,
		});
		if (!s.paused && s.live === false) {
			lessons.push('Mode is dry run: likes/reposts/follows logged only; approved replies still post.');
		} else if (!s.paused && s.live === true) {
			lessons.push('Mode is live: likes/reposts/follows go out within caps; replies still need approval.');
		}
		odds.push({
			id: 'draft-worth',
			p: drafted ? Math.min(0.8, 0.3 + drafted * 0.05) : 0.2,
			claim: drafted ? drafted + ' drafts may be worth posting after review' : 'no new drafts this run',
		});
		if (fresh)
			knowledge.push({
				key: 'engagement:fresh',
				text: fresh + ' fresh / ' + drafted + ' drafted at ' + at.slice(0, 16),
				at,
			});
		(s.needs || []).slice(0, 3).forEach((need) =>
			questions.push({
				id: 'engagement:need:' + text(need, 40).replace(/\W+/g, '_'),
				text: text(need, 200),
				why: 'meta-scout need',
			})
		);
		if (drafted > 5)
			questions.push({
				id: 'engagement:backlog',
				text: drafted + ' reply drafts waiting — raise the worth bar, pause a network, or clear the queue first?',
				why: 'draft backlog',
			});
	} else if (scout === 'field-sweep') {
		const proposed = Number(s.proposed) || 0;
		const sources = Number(s.sources) || 0;
		const failed = Number(s.failedSources) || 0;
		lessons.push(proposed + ' field proposal' + (proposed === 1 ? '' : 's') + ' ranked for the Social hub.');
		if (failed) lessons.push(failed + ' source' + (failed === 1 ? '' : 's') + ' failed this sweep.');
		odds.push({
			id: 'hub-approve',
			p: proposed ? Math.min(0.75, 0.25 + proposed * 0.02) : 0.1,
			claim: proposed ? 'some of ' + proposed + ' proposals may clear the Social hub gate' : 'no proposals this run',
		});
		exceptions.push({
			id: 'discovery-only',
			reason: 'Field-sweep posts are discovery-only in engagement; approve/dismiss in the Social hub.',
		});
		knowledge.push({
			key: 'field:last',
			text: proposed + ' proposals from ' + sources + ' sources (' + failed + ' failed)',
			at,
		});
		if (proposed)
			questions.push({
				id: 'field:approve',
				text:
					'Approve any of the ' +
					proposed +
					' field-sweep proposals, dismiss them, or expand scripts/field-sweep/sources.js?',
				why: 'Social hub proposals',
			});
		if (failed)
			questions.push({
				id: 'field:sources',
				text:
					failed + ' field-sweep source' + (failed === 1 ? '' : 's') + ' failed — fix, replace, or ignore this week?',
				why: 'source health',
			});
	} else if (scout === 'trending') {
		const drafts = Number(s.drafts) || 0;
		const tags = Number(s.tags) || 0;
		lessons.push(drafts + ' trending-tag draft' + (drafts === 1 ? '' : 's') + ' queued (review-only, no auto-post).');
		if (tags) lessons.push(tags + ' distinct tag' + (tags === 1 ? '' : 's') + ' this run.');
		odds.push({
			id: 'trend-fit',
			p: drafts ? Math.min(0.7, 0.3 + drafts * 0.05) : 0.15,
			claim: drafts ? drafts + ' drafts may fit after Jarvis review' : 'no trending drafts',
		});
		exceptions.push({
			id: 'no-autopost',
			reason: 'Trending drafts never set trendSafe or approved; #3814 stays review-only until wired.',
		});
		knowledge.push({ key: 'trending:last', text: drafts + ' drafts / ' + tags + ' tags', at });
		questions.push({
			id: 'trending:wire-ui',
			text: 'Wire scout-drafts.json into Jarvis Engagement (#3814), keep the review-only file, or drop the trending scout?',
			why: 'trending drafts still orphaned from UI',
		});
	} else if (scout === 'posts') {
		const drafts = Number(s.drafts) || 0;
		const topics = Number(s.topics) || 0;
		const networks = Number(s.networks) || 0;
		const d2 = Number(s.d2) || 0;
		const d3 = Number(s.d3) || 0;
		const trends = Number(s.trends) || 0;
		const missingTopics = Number(s.missingTopics) || 0;
		const missingNetworks = Number(s.missingNetworks) || 0;
		lessons.push(
			drafts +
				' 2D/3D post draft' +
				(drafts === 1 ? '' : 's') +
				' queued (review-only, no auto-post) across ' +
				topics +
				' topics and ' +
				networks +
				' networks.'
		);
		if (d2 || d3) lessons.push(d2 + ' 2D and ' + d3 + ' 3D cards this run.');
		if (trends) lessons.push(trends + ' trending tag' + (trends === 1 ? '' : 's') + ' correlated into drafts.');
		if (missingTopics || missingNetworks)
			lessons.push('Coverage gap: ' + missingTopics + ' topic(s), ' + missingNetworks + ' network(s).');
		odds.push({
			id: 'posts-review',
			p: drafts ? Math.min(0.7, 0.25 + drafts * 0.01) : 0.1,
			claim: drafts ? drafts + ' drafts may clear Jarvis review' : 'no post drafts this run',
		});
		exceptions.push({
			id: 'no-autopost',
			reason: 'Posts scout never sets approved; drafts stay in Jarvis Scouts (#5404).',
		});
		knowledge.push({
			key: 'posts:last',
			text: drafts + ' drafts / ' + d2 + ' 2D / ' + d3 + ' 3D / ' + trends + ' trends',
			at,
		});
		if (missingTopics || missingNetworks)
			questions.push({
				id: 'posts:coverage',
				text:
					'Posts scout missed ' +
					missingTopics +
					' topic(s) and ' +
					missingNetworks +
					' network(s) — review drafts, keep file-only, or drop the scout?',
				why: 'daily coverage',
			});
		else if (drafts)
			questions.push({
				id: 'posts:review',
				text:
					"Review today's " +
					drafts +
					' 2D/3D post drafts in Jarvis Scouts, keep the file-only queue, or drop the scout?',
				why: 'daily posts queue',
			});
	} else if (scout === 'hound') {
		const hits = Number(s.hits) || 0;
		const queued = Number(s.queued) || 0;
		const drafts = Number(s.drafts) || 0;
		const hounds = Number(s.hounds) || 0;
		const linkedin = Number(s.linkedin) || 0;
		const topHeat = Number(s.topHeat) || 0;
		lessons.push(
			queued +
				' inverse-funnel lead' +
				(queued === 1 ? '' : 's') +
				' queued from ' +
				hits +
				' raw hit' +
				(hits === 1 ? '' : 's') +
				' across ' +
				hounds +
				' hound' +
				(hounds === 1 ? '' : 's') +
				'.'
		);
		if (drafts)
			lessons.push(drafts + ' problem-first reply draft' + (drafts === 1 ? '' : 's') + ' waiting on the human gate.');
		if (linkedin)
			lessons.push(linkedin + ' LinkedIn boolean hunt' + (linkedin === 1 ? '' : 's') + ' ready for the Mac agent.');
		if (topHeat) lessons.push('Hottest intent heat this run: ' + topHeat + '.');
		odds.push({
			id: 'hound-convert',
			p: queued ? Math.min(0.7, 0.2 + queued * 0.03 + topHeat / 400) : 0.12,
			claim: queued
				? queued + ' queued leads may convert after reply/connect/seed review'
				: 'quiet hunt; low chance of a paid unlock from this run alone',
		});
		exceptions.push({
			id: 'human-gate-hound',
			reason:
				'Hound scouts never auto-post, email, or LinkedIn-connect; Carlos approves from the report / hound-queue.json.',
		});
		knowledge.push({
			key: 'hound:last',
			text: queued + ' queued / ' + hits + ' hits / topHeat ' + topHeat + ' / LI ' + linkedin,
			at,
		});
		if (queued)
			questions.push({
				id: 'hound:act',
				text:
					'Act on any of the ' +
					queued +
					' hound leads (approve reply, queue LinkedIn, publish a problem seed), or skip this batch?',
				why: 'inverse-funnel human gate',
			});
		if (linkedin)
			questions.push({
				id: 'hound:linkedin',
				text: 'Run the ' + linkedin + ' LinkedIn boolean searches on the Mac agent this week?',
				why: 'LinkedIn intent queue',
			});
	} else if (scout === 'buffer-media') {
		const siteDocs = Number(s.siteDocs) || 0;
		const deadAssets = Number(s.deadAssets) || 0;
		const ledgerFails = Number(s.ledgerFails) || 0;
		const batches = Array.isArray(s.batches) ? s.batches.filter(Boolean) : [];
		const total = Number(s.total) || siteDocs + deadAssets + ledgerFails;
		if (total)
			lessons.push(
				total +
					' Buffer media finding' +
					(total === 1 ? '' : 's') +
					' (' +
					siteDocs +
					' site docs, ' +
					deadAssets +
					' scheduled dead, ' +
					ledgerFails +
					' ledger fails).'
			);
		else lessons.push('Buffer media clean: no stranded LinkedIn documents or media failures this run.');
		if (batches.length) lessons.push('Remedia batches: ' + batches.join(', ') + '.');
		odds.push({
			id: 'remedia-clears',
			p: batches.length ? Math.min(0.9, 0.55 + batches.length * 0.08) : 0.12,
			claim: batches.length
				? 'remedia on ' +
					batches.length +
					' batch' +
					(batches.length === 1 ? '' : 'es') +
					' should clear most scheduled document 404s'
				: 'low chance of a send-time media failure from this scan',
		});
		exceptions.push({
			id: 'sent-docs-manual',
			reason:
				'Sent LinkedIn documents cannot be remedia’d; delete in the LinkedIn UI → --clear-sent-linkedin → --batch (#4246).',
		});
		exceptions.push({
			id: 'pages-no-docs',
			reason: 'Pages never hosts /document/*.pdf after #4643; Release flat {slug}.pdf or feed JPG only (#4679).',
		});
		knowledge.push({
			key: 'buffer-media:playbook',
			text: 'LinkedIn PDF carousel: upload missing {slug}.pdf to the batch Release, then buffer-batch.yml mode=remedia for those batches. Queue uses withLiveAssets feed fallback when the Release PDF 404s. Do not re-run Pages for missing docs.',
			at,
		});
		if (batches.length)
			knowledge.push({
				key: 'buffer-media:last-batches',
				text: 'Last remedia list: ' + batches.join(', '),
				at,
			});
		if (batches.length)
			questions.push({
				id: 'buffer-media:remedia',
				text:
					'Run remedia for ' +
					batches.join(', ') +
					' (buffer-batch.yml mode=remedia), ticket a systemic Pages-path regression, or ignore this scan?',
				why: 'stranded LinkedIn document media',
			});
		else if (ledgerFails)
			questions.push({
				id: 'buffer-media:ledger',
				text:
					ledgerFails +
					' ledger media failure' +
					(ledgerFails === 1 ? '' : 's') +
					' — retry in Buffer, remedia nearby batches, or ticket?',
				why: 'ledger media failures',
			});
	} else if (scout === 'promoter') {
		const candidates = Number(s.candidates) || 0;
		const reachable = Number(s.reachable) || 0;
		const discovered = Number(s.discovered) || 0;
		const langs = Array.isArray(s.langs) ? s.langs.filter(Boolean) : [];
		lessons.push(
			candidates
				? candidates +
						' promoter candidate' +
						(candidates === 1 ? '' : 's') +
						' (' +
						reachable +
						' reachable with email/submit/contact).'
				: 'Promoter scout found no new candidates this week.'
		);
		if (discovered) lessons.push(discovered + ' AI-discovered host' + (discovered === 1 ? '' : 's') + ' after judge.');
		if (langs.length) lessons.push('Languages in report: ' + langs.join(', ') + '.');
		odds.push({
			id: 'promoter-outreach',
			p: reachable ? Math.min(0.75, 0.25 + reachable * 0.03) : 0.12,
			claim: reachable
				? reachable + ' reachable hosts may deserve a drafted intro'
				: 'quiet week; low chance of useful outreach from this batch',
		});
		exceptions.push({
			id: 'human-gate-promoter',
			reason: 'Promoter scout never emails; Carlos drafts and sends intros himself (#4151).',
		});
		knowledge.push({
			key: 'promoter:last',
			text: candidates + ' candidates / ' + reachable + ' reachable / ' + discovered + ' discovered',
			at,
		});
		if (reachable)
			questions.push({
				id: 'promoter:outreach',
				text:
					'Draft intros for any of the ' +
					reachable +
					' reachable promoters, expand kinds/langs next week, or skip this batch?',
				why: 'human-gated outreach',
			});
		else
			questions.push({
				id: 'promoter:kinds',
				text: 'No reachable promoters — expand kinds/langs, reseeds, or hold until next Thursday?',
				why: 'dry promoter pass',
			});
	} else if (scout === 'agency-prospect') {
		const added = Number(s.added) || 0;
		const rows = Number(s.rows) || 0;
		const metros = Number(s.metros) || 0;
		const emails = Number(s.withEmail) || 0;
		const sheetOk = !!s.sheetOk;
		lessons.push(
			added
				? added + ' new agency domain' + (added === 1 ? '' : 's') + ' merged this run.'
				: 'No new domains this pass; metro rotation still advanced.'
		);
		if (rows) lessons.push('Master list now at ' + rows + ' agencies.');
		if (metros) lessons.push(metros + ' metro' + (metros === 1 ? '' : 's') + ' scouted.');
		odds.push({
			id: 'sheet-growth',
			p: added ? Math.min(0.85, 0.4 + added * 0.02) : 0.2,
			claim: added ? added + ' new rows likely useful for Carlos outreach' : 'quiet discover pass',
		});
		exceptions.push({
			id: 'no-auto-email',
			reason:
				'Agency scout never emails prospects; Carlos contacts from the live Sheet (#4638 / #4641). Instantly buy-click stays operational-only.',
		});
		if (!sheetOk)
			exceptions.push({
				id: 'sheet-local',
				reason: 'CI skips Google Sheet sync; live Sheet updates from local launchd / publish with gcloud ADC.',
			});
		knowledge.push({
			key: 'agency-prospect:last',
			text:
				'+' +
				added +
				' domains · ' +
				rows +
				' master · ' +
				emails +
				' with email · sheet ' +
				(sheetOk ? 'ok' : 'skipped'),
			at,
		});
		if (added)
			questions.push({
				id: 'agency-prospect:volume',
				text:
					'Agency scout added ' +
					added +
					' domains — raise metro count next week, prioritize email enrich, or hold volume?',
				why: 'list growth vs enrich depth',
			});
		else
			questions.push({
				id: 'agency-prospect:dry',
				text: 'Agency discover added 0 domains — try more metros, another query pack, or hold until cache/Gemini seeds land?',
				why: 'dry discover pass',
			});
	} else if (scout === 'email-prospect') {
		const leads = Number(s.leads) || 0;
		const active = Number(s.active) || 0;
		const opens = Number(s.opens) || 0;
		const replies = Number(s.replies) || 0;
		const clicks = Number(s.clicks) || 0;
		const campaigns = Number(s.campaigns) || 0;
		const deltas = Array.isArray(s.deltas) ? s.deltas.filter(Boolean).slice(0, 6) : [];
		lessons.push(
			'EP5391 Sequence C: ' +
				active +
				'/' +
				campaigns +
				' Instantly campaigns active · ' +
				leads +
				' leads · opens ' +
				opens +
				' · replies ' +
				replies +
				' · clicks ' +
				clicks +
				'.'
		);
		if (deltas.length) lessons.push('Monitor delta: ' + deltas.join('; ') + '.');
		odds.push({
			id: 'reply-odds',
			p: leads ? Math.min(0.55, 0.08 + replies * 0.12 + opens * 0.03) : 0.05,
			claim: replies
				? replies + ' reply signal' + (replies === 1 ? '' : 's') + ' on mailbox-sourced ICP'
				: opens
					? 'opens without replies yet — C2–C4 still in flight'
					: 'C1 waits for next Mon–Fri 08:30–11:00 America/Bogota window',
		});
		exceptions.push({
			id: 'instantly-owns-cadence',
			reason:
				'Instantly delivers C1→C4 (d1/d5/d10/d17); this scout only monitors + Learn. Solvd and self carlos.munoz@ addresses stay excluded (#5391).',
		});
		if (s.ok === false)
			exceptions.push({
				id: 'campaigns-down',
				reason: 'One or more EP5391 campaigns are not active — check Instantly before the next send window.',
			});
		knowledge.push({
			key: 'email-prospect:last',
			text:
				active +
				'/' +
				campaigns +
				' active · ' +
				leads +
				' leads · o' +
				opens +
				'/r' +
				replies +
				'/c' +
				clicks +
				(deltas.length ? ' · ' + deltas[0] : ''),
			at,
		});
		if (replies)
			questions.push({
				id: 'email-prospect:replies',
				text:
					'Email-prospect has ' +
					replies +
					' Instantly reply signal' +
					(replies === 1 ? '' : 's') +
					' — keep watching Sequence C, pause campaigns, or expand the next wave?',
				why: 'reply triage vs wave expansion',
			});
		else if (s.changed && deltas.length && deltas[0] !== 'first monitor pass')
			questions.push({
				id: 'email-prospect:delta',
				text:
					'Email-prospect monitor moved (' +
					deltas.slice(0, 3).join(', ') +
					') — keep watching, pause Instantly, or expand wave?',
				why: 'Instantly engagement change',
			});
		else
			questions.push({
				id: 'email-prospect:watch',
				text:
					'EP5391 Sequence C is live with ' +
					leads +
					' leads — keep the agent watching, pause campaigns, or queue another wave from the Contacts Takeout pool?',
				why: 'monitor cadence vs volume',
			});
	} else if (scout === 'pages-weight') {
		const mb = (b) => (Number(b) / 1048576).toFixed(1) + ' MB';
		const level = String(s.level || 'missing');
		const bytes = Number(s.bytes) || 0;
		const top = String(s.top || '');
		if (bytes)
			lessons.push(
				'Pages artifact ' +
					mb(bytes) +
					' (' +
					(Number(s.pct) || 0) +
					'% of 1 GiB)' +
					(top ? '; heaviest ' + top + ' ' + mb(s.topBytes) : '') +
					'.'
			);
		if (level === 'over' || level === 'warn')
			lessons.push(
				'Heavy group goes to the batch GitHub Release (social-release.js / CLIP_BASE) and MEDIA_SKIP — never re-run Pages for size (#4643 / #4740).'
			);
		if (level === 'stale')
			lessons.push('Weight report is stale: Pages has not deployed for days; read the newest Pages run cause first.');
		if (level === 'missing')
			lessons.push('No weight report on the live site yet; the next Pages deploy writes assets/pages-weight.json.');
		if (Number.isFinite(s.perDay))
			odds.push({
				id: 'pages-runway',
				p: Number.isFinite(s.daysToGate) ? Math.max(0.05, Math.min(0.95, 1 - s.daysToGate / 60)) : 0.05,
				claim: Number.isFinite(s.daysToGate)
					? 'Pages reaches the 980 MB gate in ~' + s.daysToGate + ' days at ' + mb(s.perDay) + '/day'
					: 'Pages is not growing (' + mb(s.perDay) + '/day)',
			});
		exceptions.push({
			id: 'pages-no-rerun',
			reason:
				'Oversized is not a stall: re-running Pages cannot shrink the artifact; only a commit that offloads media can (#4639).',
		});
		knowledge.push({
			key: 'pages-weight:last',
			text: level + ' · ' + mb(bytes) + (top ? ' · top ' + top : '') + (s.acted ? ' · ' + s.acted : ''),
			at,
		});
		if ((level === 'warn' || level === 'over') && top)
			questions.push({
				id: 'pages-weight:offload:' + top,
				text:
					'Pages is ' +
					mb(bytes) +
					' and ' +
					top +
					' is the heaviest (' +
					mb(s.topBytes) +
					'). Offload it to the batch Release, ticket it, or ignore?',
				why: level === 'over' ? 'over the gate — Pages will not deploy' : 'past the warning or under 14 days of runway',
			});
	} else if (scout === 'url-run') {
		const level = String(s.level || 'ok');
		const why = text(s.why || '', 200);
		const canary = text(s.canary || '', 80);
		if (s.ok === false) {
			lessons.push('URL run scout unhealthy (' + level + '): ' + (why || 'see facts'));
			if (level === 'bot-protection' || level === 'soft-403' || level === 'spike')
				lessons.push('Likely 403/bot wall or soft-preview Turnstile/MCP path — check canary probe + review/preview.');
		} else lessons.push('URL run canary healthy' + (canary ? ' (' + canary + ')' : '') + '.');
		odds.push({
			id: 'url-run-held',
			p: s.ok === false ? 0.75 : 0.1,
			claim: s.ok === false ? 'URL report run may be held by ' + level : 'URL report run answering normally',
		});
		exceptions.push({
			id: 'url-run-example-canary',
			reason: 'Default canary is example.com; override with URL_RUN_SCOUT_CANARY when a lab host is preferred (#5044).',
		});
		knowledge.push({
			key: 'url-run:last',
			text: level + (why ? ' · ' + why : '') + (s.acted ? ' · ' + text(s.acted, 60) : ''),
			at,
		});
		if (s.ok === false)
			questions.push({
				id: 'url-run:' + level,
				text: 'URL run scout flagged ' + level + (why ? ' — ' + why : '') + '. Fix the pipeline, ticket it, or ignore?',
				why: 'canary / soft preview / failure spike',
			});
	} else if (scout === 'repo-clones') {
		const forks = Number(s.forkCount) || 0;
		const hits = Number(s.hitCount) || (Array.isArray(s.clones) ? s.clones.length : 0);
		const alerts = Number(s.alertCount) || 0;
		const top = Array.isArray(s.clones) && s.clones[0] && s.clones[0].repo ? s.clones[0].repo.full_name : '';
		const topScore = Array.isArray(s.clones) && s.clones[0] ? Number(s.clones[0].score) || 0 : 0;
		lessons.push(
			'Blindar clone scout: ' +
				forks +
				' fork(s), ' +
				hits +
				' ranked hit(s), ' +
				alerts +
				' alert candidate(s)' +
				(top ? '; top ' + top + ' (score ' + topScore + ')' : '') +
				'.'
		);
		exceptions.push({
			id: 'repo-clones-human-gate',
			reason: 'Ignore empty personal CV forks; ticket only commercial engine clones (#4903 / #4957).',
		});
		knowledge.push({
			key: 'repo-clones:last',
			text: forks + ' forks · ' + hits + ' hits · ' + alerts + ' alerts' + (top ? ' · top ' + top : ''),
			at,
		});
		if (alerts > 0 && top)
			questions.push({
				id: 'repo-clones:alert:' + text(top, 80).replace(/\W+/g, '-').slice(0, 60),
				text:
					'Clone scout flagged ' +
					top +
					' (score ' +
					topScore +
					', ' +
					alerts +
					' alert(s)). Ticket as a commercial clone, ignore as an empty fork, or ask later?',
				why: 'canary or high fingerprint hit outside owned repos',
			});
		else if (hits > 0 && topScore >= 70 && top)
			questions.push({
				id: 'repo-clones:hit:' + text(top, 80).replace(/\W+/g, '-').slice(0, 60),
				text: 'High-score lookalike ' + top + ' (score ' + topScore + '). Review for engine code, ticket, or ignore?',
				why: 'ranked lookalike above soft threshold',
			});
	} else if (scout === 'marketing-health') {
		const level = String(s.level || 'ok');
		const streak = Number(s.emptyStreak) || 0;
		const company = Number(s.companyUrls) || 0;
		const left = Number(s.left) || 0;
		const items = Number(s.items) || 0;
		const livePct = s.livePct;
		if (s.ok === false) {
			lessons.push(
				'Marketing LinkedIn unhealthy (' +
					level +
					'): ' +
					text(s.why || '', 160) +
					(streak ? ' · streak ' + streak : '') +
					(company ? ' · ' + company + ' company URLs' : '')
			);
			if (level === 'exhausted' || level === 'empty')
				lessons.push(
					'Day list stays empty until tools/linkedin_people.py finds people again: read the "LinkedIn people" step of the Outreach action, or run it with mode people (#3572).'
				);
			if (level === 'settle' && left)
				lessons.push(
					left + ' personal /in/ prospects wait; linkedin-day.py should refill after CSV settle under lock.'
				);
			if (livePct === 0)
				lessons.push('Live-report coverage on the outreach queue is 0% — Marketing health REPORTS ring.');
		} else if (items)
			lessons.push('LinkedIn day has ' + items + ' people' + (s.date ? ' on ' + text(s.date, 10) : '') + '.');
		else lessons.push('Marketing LinkedIn quiet/ok this pass.');
		odds.push({
			id: 'linkedin-refill',
			p: s.ok === false ? (company || left ? 0.8 : 0.55) : 0.12,
			claim:
				s.ok === false
					? company
						? company + ' company URLs may unlock a refill after personal /in/ scrape'
						: left
							? left + ' /in/ rows should appear on the next settled sync'
							: 'LinkedIn day stays empty until new /in/ prospects land'
					: 'LinkedIn day list is healthy',
		});
		exceptions.push({
			id: 'linkedin-no-company-as-in',
			reason:
				'linkedin-day.py never treats /company/ or /school/ as connect targets; only personal /in/ fills the day file.',
		});
		knowledge.push({
			key: 'marketing-health:linkedin',
			text:
				level +
				(s.date ? ' · ' + text(s.date, 10) : '') +
				' · items ' +
				items +
				' · streak ' +
				streak +
				' · company ' +
				company +
				(Number.isFinite(livePct) ? ' · live ' + livePct + '%' : ''),
			at,
		});
		if (s.ok === false && (streak >= 3 || level === 'exhausted' || level === 'settle'))
			questions.push({
				id: 'marketing-health:linkedin:' + level,
				text:
					'LinkedIn day empty' +
					(streak ? ' for ' + streak + ' working days' : '') +
					(company ? ' with ' + company + ' company URLs waiting' : '') +
					(left ? ' and ' + left + ' /in/ still unlisted' : '') +
					'. Refill /in/ CSVs, scrape company URLs, ignore, or ask later?',
				why: text(s.playbook || s.why || 'LinkedIn pool', 200),
			});
	} else if (scout === 'holidays') {
		const upcoming = Number(s.upcoming) || 0;
		const extra = Number(s.extra) || 0;
		const streak = Number(s.streak) || 0;
		if (upcoming)
			lessons.push(
				upcoming +
					' date' +
					(upcoming === 1 ? '' : 's') +
					' in the next 14 days. Prospect boost +' +
					extra +
					' (day ' +
					streak +
					')' +
					(s.next ? ' before ' + text(s.next, 60) : '') +
					'. Campaigns are not paused on the holiday.'
			);
		else lessons.push('No holiday or dated hook in the next 14 days. Boost is off and campaigns keep sending.');
		odds.push({
			id: 'boost-lands',
			p: upcoming ? Math.min(0.85, 0.4 + streak * 0.05) : 0.15,
			claim: upcoming
				? 'the pre-holiday boost may add replies if the extra prospects are reviewed before the date'
				: 'quiet window; no boost needed',
		});
		exceptions.push({
			id: 'no-holiday-pause',
			reason:
				'Outreach does not pause campaigns on the holiday date (#5403). Sending hours and daily caps still apply.',
		});
		knowledge.push({
			key: 'holidays:boost',
			text:
				'extra ' + extra + ' · streak ' + streak + ' · upcoming ' + upcoming + (s.next ? ' · ' + text(s.next, 40) : ''),
			at,
		});
		if (upcoming)
			questions.push({
				id: 'holidays:boost:' + (s.next ? text(s.next, 40).replace(/\W+/g, '-') : 'window'),
				text:
					'Boost is +' +
					extra +
					' prospects before ' +
					(s.next || 'the next date') +
					'. Keep growing it daily, hold this level, or reset?',
				why: 'pre-holiday outreach boost',
			});
	}

	const lastAsk = prior && prior.askedAt ? Date.parse(prior.askedAt) : 0;
	const askDue = !lastAsk || now - lastAsk >= (ASK_EVERY_MS[scout] || 3 * DAY);
	const answeredIds = new Set(((prior && prior.asked) || []).map((q) => q.id));
	const openIds = new Set(((prior && prior.openQuestions) || []).map((q) => q.id));
	const freshQuestions = askDue
		? questions
				.filter((q) => q && q.id && !answeredIds.has(q.id) && !openIds.has(q.id))
				.map((q) => withOptions(scout, Object.assign({ at, scout }, q)))
				.slice(0, MAX.questions)
		: [];

	return {
		lessons: clip(lessons, MAX.lessons),
		odds: clip(odds, MAX.odds),
		exceptions: clip(exceptions, MAX.exceptions),
		knowledge: clip(knowledge, 12),
		openQuestions: freshQuestions,
		askDue,
		at,
		private: true,
	};
}

function mergeKnowledge(prior, next) {
	const map = new Map();
	clip(prior, MAX.knowledge).forEach((k) => k && k.key && map.set(k.key, k));
	clip(next, MAX.knowledge).forEach((k) => k && k.key && map.set(k.key, k));
	return Array.from(map.values())
		.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))
		.slice(0, MAX.knowledge);
}

function mergeQuestions(priorOpen, fresh, askedIds) {
	const answered = new Set(askedIds || []);
	const map = new Map();
	clip(priorOpen, MAX.questions * 4).forEach((q) => {
		if (q && q.id && !answered.has(q.id)) map.set(q.id, q);
	});
	clip(fresh, MAX.questions).forEach((q) => {
		if (q && q.id && !answered.has(q.id)) map.set(q.id, q);
	});
	return Array.from(map.values()).slice(0, MAX.questions * 4);
}

function applyAnalysis(prior, analysis, stats, scout) {
	const askedIds = (prior.asked || []).map((q) => q.id);
	const open = mergeQuestions(prior.openQuestions, analysis.openQuestions, askedIds).map((q) => withOptions(scout, q));
	return {
		scout,
		runs: (prior.runs || 0) + 1,
		at: analysis.at,
		private: true,
		lessons: clip((analysis.lessons || []).concat(prior.lessons || []), MAX.lessons),
		knowledge: mergeKnowledge(prior.knowledge, analysis.knowledge),
		exceptions: clip((analysis.exceptions || []).concat(prior.exceptions || []), MAX.exceptions),
		odds: clip(analysis.odds || [], MAX.odds),
		openQuestions: open,
		asked: prior.asked || [],
		askedAt: analysis.askDue && (analysis.openQuestions || []).length ? analysis.at : prior.askedAt || '',
		lastStats: stats || {},
	};
}

function jarvisSlice(state) {
	const s = state || emptyState('tool');
	const scout = s.scout || 'tool';
	return {
		scout,
		runs: s.runs || 0,
		at: s.at || '',
		private: true,
		cadenceMs: ASK_EVERY_MS[scout] || 3 * DAY,
		lessons: clip(s.lessons, 6),
		openQuestions: clip(s.openQuestions, MAX.questions).map((q) => withOptions(scout, q)),
		odds: clip(s.odds, 5),
		exceptions: clip(s.exceptions, 5),
		knowledge: clip(s.knowledge, 8),
		asked: clip(s.asked, 8),
		waiting: (s.openQuestions || []).length,
	};
}

/** Private note for the scout / Carlos only — never append to public PR reports. */
function reportMarkdown(state) {
	const slice = jarvisSlice(state);
	const lines = [
		'## Learn (#4237, private)',
		'',
		'_For Carlos and the scouts only. Not for public posts or draft PR bodies._',
		'',
	];
	(slice.lessons || []).forEach((l) => lines.push('- ' + l));
	if ((slice.odds || []).length) {
		lines.push('', '### Odds', '');
		lines.push('| Finding | p | Claim |', '|---|---|---|');
		slice.odds.forEach((o) =>
			lines.push('| `' + text(o.id, 40) + '` | ' + o.p + ' | ' + text(o.claim, 120).replace(/\|/g, '/') + ' |')
		);
	}
	if ((slice.openQuestions || []).length) {
		lines.push('', '### Questions for Carlos', '');
		slice.openQuestions.forEach((q) => {
			const opts = (q.options || []).map((o) => o.label).join(' / ');
			lines.push('- **' + text(q.text, 200) + '** _(' + text(q.why, 100) + ')_' + (opts ? ' → ' + opts : ''));
		});
	} else {
		lines.push('', '_No new questions this run (or ask cadence not due)._');
	}
	return lines.join('\n') + '\n';
}

function readFile(scout) {
	try {
		return Object.assign(emptyState(scout), JSON.parse(fs.readFileSync(filePath(scout), 'utf8')));
	} catch (_) {
		return emptyState(scout);
	}
}

function writeFile(scout, state) {
	fs.mkdirSync(module.exports.DIR || DEFAULT_DIR, { recursive: true });
	fs.writeFileSync(filePath(scout), JSON.stringify(state, null, '\t') + '\n');
	return state;
}

/**
 * CLI cache only (private). Authoritative store is Firestore via learnDb / upsertState.
 */
function learnFile(scoutName, stats, nowMs) {
	const scout = normalizeScout(scoutName);
	const now = Number(nowMs) || Date.now();
	const prior = readFile(scout);
	const analysis = analyze(scout, stats, prior, now);
	const state = applyAnalysis(prior, analysis, stats, scout);
	writeFile(scout, state);
	return {
		slice: jarvisSlice(state),
		markdown: reportMarkdown(state),
		asked: analysis.openQuestions || [],
		state,
		private: true,
	};
}

/** Best-effort push of the local learn cache into Firestore so the Learn tab stays live. */
async function syncFile(scoutName, db) {
	const scout = normalizeScout(scoutName);
	const state = readFile(scout);
	if (!state.runs && !(state.openQuestions || []).length) return null;
	let store = db;
	if (!store) {
		try {
			const Module = require('module');
			const fnRequire = Module.createRequire(path.join(__dirname, 'index.js'));
			const { Firestore } = fnRequire('@google-cloud/firestore');
			const projectId = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || 'carlosm-interactive-cv';
			store = new Firestore({ projectId });
		} catch (_) {
			return null;
		}
	}
	try {
		return await upsertState(store, state);
	} catch (_) {
		return null;
	}
}

async function loadDb(db, scoutName) {
	const scout = normalizeScout(scoutName);
	if (!db) return emptyState(scout);
	const snap = await db.collection('jarvis_settings').doc(stateDoc(scout)).get();
	return snap.exists ? Object.assign(emptyState(scout), snap.data()) : emptyState(scout);
}

/** Write a full state doc (e.g. sync CLI/tool-scout-data into Firestore). */
async function upsertState(db, state) {
	if (!db || !state || !state.scout) return null;
	const scout = normalizeScout(state.scout);
	const row = Object.assign(emptyState(scout), state, { scout, private: true });
	await db.collection('jarvis_settings').doc(stateDoc(scout)).set(row, { merge: true });
	return row;
}

/**
 * Cloud path: update jarvis_settings/scout-learn-<scout> (authoritative).
 */
async function learnDb(db, scoutName, stats, nowMs) {
	const scout = normalizeScout(scoutName);
	const now = Number(nowMs) || Date.now();
	const prior = await loadDb(db, scout);
	const analysis = analyze(scout, stats, prior, now);
	const state = applyAnalysis(prior, analysis, stats, scout);
	await db.collection('jarvis_settings').doc(stateDoc(scout)).set(state);
	await db
		.collection('scout_learn_runs')
		.doc(scout + '-' + state.at.replace(/[:.]/g, '-'))
		.set({
			scout,
			at: state.at,
			private: true,
			lessons: analysis.lessons,
			odds: analysis.odds,
			questions: analysis.openQuestions,
			askDue: analysis.askDue,
		})
		.catch(() => null);
	return { slice: jarvisSlice(state), state, asked: analysis.openQuestions || [], private: true };
}

const SCOUT_SHORT = {
	tool: 'Tool',
	engagement: 'Engagement',
	'field-sweep': 'Field',
	trending: 'Trending',
	hound: 'Hound',
	'buffer-media': 'Buffer media',
	promoter: 'Promoter',
	'agency-prospect': 'Agency',
	'live-reports': 'Live Reports',
	'pages-weight': 'Pages weight',
	'url-run': 'URL run',
	'repo-clones': 'Repo clones',
	'marketing-health': 'Marketing',
	'email-prospect': 'Email prospect',
	posts: 'Posts',
	holidays: 'Holidays',
};

/**
 * Study board for the Learn tab (#4240): KPIs, bars, pie inputs, daily run series, short analysis.
 * Pure — built from scout slices, answered rows, and optional scout_learn_runs docs.
 */
function board(scouts, asked, runRows) {
	const list = Array.isArray(scouts) ? scouts : [];
	const answers = Array.isArray(asked) ? asked : [];
	const runs = Array.isArray(runRows) ? runRows : [];
	const byId = Object.fromEntries(list.map((s) => [s.scout, s]));
	const count = (s, key) => ((s && s[key]) || []).length;
	const runsByScout = SCOUTS.map((id) => ({
		label: SCOUT_SHORT[id] || id,
		value: (byId[id] && byId[id].runs) || 0,
		scout: id,
	})).filter((r) => r.value > 0);
	const lessonsByScout = SCOUTS.map((id) => ({
		label: SCOUT_SHORT[id] || id,
		value: count(byId[id], 'lessons'),
		scout: id,
	})).filter((r) => r.value > 0);
	const openByScout = SCOUTS.map((id) => ({
		label: SCOUT_SHORT[id] || id,
		value: count(byId[id], 'openQuestions'),
		scout: id,
	})).filter((r) => r.value > 0);
	const decisionMap = {};
	answers.forEach((a) => {
		const key = text(a.option || a.status || 'other', 40) || 'other';
		decisionMap[key] = (decisionMap[key] || 0) + 1;
	});
	const decisions = Object.keys(decisionMap)
		.map((label) => ({ label, value: decisionMap[label] }))
		.sort((a, b) => b.value - a.value);
	const odds = list
		.flatMap((s) =>
			(s.odds || []).map((o) => ({
				label: text(o.claim || o.id, 48),
				value: Math.round((Number(o.p) || 0) * 100),
				scout: s.scout,
			}))
		)
		.filter((o) => o.value > 0)
		.sort((a, b) => b.value - a.value)
		.slice(0, 8);
	const byDay = {};
	runs.forEach((r) => {
		const day = String(r.at || '').slice(0, 10);
		if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
		if (!byDay[day]) byDay[day] = { day, runs: 0, questions: 0 };
		byDay[day].runs += 1;
		byDay[day].questions += Array.isArray(r.questions) ? r.questions.length : 0;
	});
	const daily = Object.keys(byDay)
		.sort()
		.slice(-14)
		.map((d) => byDay[d]);
	const totals = {
		runs: list.reduce((n, s) => n + (Number(s.runs) || 0), 0),
		lessons: list.reduce((n, s) => n + count(s, 'lessons'), 0),
		knowledge: list.reduce((n, s) => n + count(s, 'knowledge'), 0),
		exceptions: list.reduce((n, s) => n + count(s, 'exceptions'), 0),
		open: list.reduce((n, s) => n + count(s, 'openQuestions'), 0),
		answered: answers.filter((a) => a && a.status !== 'later').length,
		scouts: list.length,
	};
	const study = [];
	if (totals.open)
		study.push(totals.open + ' open ask' + (totals.open === 1 ? '' : 's') + ' waiting on the Decide panel.');
	else study.push('No open asks — scouts will question again on their cadence.');
	if (totals.runs)
		study.push(
			totals.runs +
				' learn run' +
				(totals.runs === 1 ? '' : 's') +
				' across ' +
				totals.scouts +
				' scout' +
				(totals.scouts === 1 ? '' : 's') +
				'.'
		);
	if (totals.lessons)
		study.push(
			totals.lessons +
				' lesson' +
				(totals.lessons === 1 ? '' : 's') +
				' and ' +
				totals.knowledge +
				' knowledge row' +
				(totals.knowledge === 1 ? '' : 's') +
				' on file.'
		);
	if (totals.answered)
		study.push(totals.answered + ' decision' + (totals.answered === 1 ? '' : 's') + ' recorded as scout lessons.');
	if (odds[0]) study.push('Highest odds: ' + odds[0].value + '% — ' + odds[0].label);
	if (totals.exceptions)
		study.push(
			totals.exceptions +
				' standing exception' +
				(totals.exceptions === 1 ? '' : 's') +
				' (gates the scouts still honour).'
		);
	return {
		totals,
		runsByScout,
		lessonsByScout,
		openByScout,
		decisions,
		odds,
		daily,
		study: study.slice(0, 8),
	};
}

async function loadRunHistory(db) {
	if (!db) return [];
	try {
		const snap = await db.collection('scout_learn_runs').orderBy('at', 'desc').limit(60).get();
		return snap.docs.map((d) => d.data()).filter(Boolean);
	} catch (_) {
		return [];
	}
}

async function jarvisBundle(db, nowMs) {
	const now = Number(nowMs) || Date.now();
	const scouts = [];
	for (const scout of SCOUTS) {
		const state = await loadDb(db, scout);
		if (state.runs > 0 || (state.openQuestions || []).length) scouts.push(jarvisSlice(state));
	}
	const openQuestions = scouts
		.flatMap((s) => (s.openQuestions || []).map((q) => Object.assign({ scout: s.scout }, q)))
		.slice(0, 12);
	const asked = scouts.flatMap((s) => s.asked || []).slice(0, 12);
	const runRows = await loadRunHistory(db);
	return {
		ok: true,
		private: true,
		at: new Date(now).toISOString(),
		scouts,
		openQuestions,
		waiting: openQuestions.length,
		asked,
		cadence: ASK_EVERY_MS,
		board: board(scouts, asked, runRows),
	};
}

/** Jarvis external source for the Learn tab (live, short TTL). */
async function source(ctx) {
	const db = ctx && ctx.db;
	const now = (ctx && ctx.now) || Date.now();
	const bundle = await jarvisBundle(db, now);
	return Object.assign({ needs: [] }, bundle);
}

/** Push open learn questions into jarvis_ai_proposals so Jarvis proposals can show them. */
async function publishAiProposals(db, slice, nowMs) {
	if (!db || !slice) return 0;
	const now = Number(nowMs) || Date.now();
	const questions = clip(slice.openQuestions, MAX.questions);
	let n = 0;
	for (const q of questions) {
		const key = 'scout:' + text(q.id, 100);
		await db
			.collection('jarvis_ai_proposals')
			.doc(key.replace(/[^\w:.-]/g, '_'))
			.set({
				key,
				title: text(q.text, 120),
				why: text(q.why || 'scout learn', 200),
				scout: slice.scout || q.scout || '',
				at: new Date(now).toISOString(),
				until: new Date(now + 7 * DAY).toISOString(),
				source: 'scout-learn',
			});
		n += 1;
	}
	return n;
}

async function answer(db, { id, status, note, option }, by, nowMs) {
	const qid = text(id, 120);
	if (!qid) throw new Error('Which scout question?');
	const scoutHint = String(qid).split(':')[0];
	const scout = normalizeScout(scoutHint);
	const prior = await loadDb(db, scout);
	const found = (prior.openQuestions || []).find((q) => q.id === qid);
	if (option === 'later') {
		return { id: qid, status: 'later', text: found ? found.text : qid, deferred: true };
	}
	const openQuestions = (prior.openQuestions || []).filter((q) => q.id !== qid);
	const optLabel =
		option && found && Array.isArray(found.options)
			? (found.options.find((o) => o.id === option) || {}).label || option
			: '';
	const row = {
		id: qid,
		status:
			status === 'dismissed' || option === 'skip' || option === 'ignore' || option === 'dismiss' || option === 'drop'
				? 'dismissed'
				: 'answered',
		note: text(note || optLabel || option || '', 240),
		option: text(option, 40),
		text: found ? found.text : qid,
		at: new Date(Number(nowMs) || Date.now()).toISOString(),
		by: text(by, 120),
		scout,
	};
	const lessons =
		row.status === 'answered' && row.note
			? clip(
					[{ id: 'ans-' + qid, text: 'Carlos: ' + row.note, at: row.at, hits: 1 }]
						.concat(prior.lessons || [])
						.map((l) => (typeof l === 'string' ? l : l.text))
						.filter(Boolean),
					MAX.lessons
				)
			: prior.lessons;
	const state = Object.assign({}, prior, {
		openQuestions,
		asked: clip([row].concat(prior.asked || []), MAX.asked),
		lessons,
		at: row.at,
		private: true,
	});
	await db.collection('jarvis_settings').doc(stateDoc(scout)).set(state);
	return row;
}

module.exports = {
	SCOUTS,
	ASK_EVERY_MS,
	LEARN_BRANCHES,
	OPTIONS,
	DIR: DEFAULT_DIR,
	emptyState,
	normalizeScout,
	analyze,
	jarvisSlice,
	reportMarkdown,
	board,
	learnFile,
	learnDb,
	syncFile,
	loadDb,
	upsertState,
	loadRunHistory,
	jarvisBundle,
	source,
	publishAiProposals,
	answer,
	withOptions,
	filePath,
	mergeKnowledge,
	mergeQuestions,
};
