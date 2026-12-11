'use strict';
/* URL-run health scout (#5044): every few hours, probe a stable canary host the way a soft
   preview starts (plain read, then Chrome if 401/403/429), optionally run a 1-page soft preview,
   and look for a recent bot-protection / 403 spike in failure rows. Opens one deduplicated GitHub
   issue when the pipeline looks held. Learns privately via scout-learn. */

const Learn = require('./scout-learn');

const REPO = 'kaanmuar/kaanmuar.github.io';
const PARENT = 5044;
const ISSUE_PREFIX = 'URL run scout:';
const LABELS = ['bug', 'area:be'];
const DEFAULT_CANARY = 'https://example.com/';
const GUARDED = new Set([401, 403, 429]);
const SPIKE_WINDOW_MS = 6 * 3600000;
const SPIKE_MIN = 3;

const clean = (value, n) =>
	String(value || '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, n || 200);

function guardedStatus(status) {
	return GUARDED.has(Number(status) || 0);
}

function classifyProbe(plain, browser) {
	const status = Number(plain && plain.status) || 0;
	const challenge = !!(plain && plain.challenge);
	if (plain && plain.error) {
		return {
			ok: false,
			level: 'probe-error',
			why: 'Canary plain read failed: ' + clean(plain.error, 120),
			status,
			challenge,
		};
	}
	if (status >= 200 && status < 400 && (plain.html || plain.contentType)) {
		return {
			ok: true,
			level: 'ok',
			why: 'Canary plain read answered ' + status,
			status,
			challenge: false,
		};
	}
	if (!guardedStatus(status) && !challenge) {
		return {
			ok: false,
			level: 'status',
			why: 'Canary answered status ' + status + ' (not a bot wall)',
			status,
			challenge,
		};
	}
	if (!browser) {
		return {
			ok: false,
			level: 'bot-protection',
			why: 'Canary plain read looks guarded (status ' + status + '); Chrome was not tried',
			status,
			challenge,
		};
	}
	if (!browser.ok) {
		return {
			ok: false,
			level: 'browser',
			why: 'Canary plain read guarded, and Chrome failed (' + clean(browser.error || 'no answer', 100) + ')',
			status,
			challenge,
		};
	}
	const doc = Number(browser.docStatus || browser.status) || 0;
	if (doc >= 400 || browser.challenge) {
		return {
			ok: false,
			level: 'bot-protection',
			why: 'Canary still guarded in Chrome (status ' + doc + ')',
			status: doc || status,
			challenge: true,
		};
	}
	return {
		ok: true,
		level: 'browser-read',
		why: 'Canary plain read guarded, but Chrome read it (status ' + doc + ')',
		status: doc,
		challenge: false,
	};
}

function classifySoft(soft) {
	if (!soft) return null;
	if (soft.skipped) {
		return { ok: true, level: 'soft-skipped', why: 'Soft preview skipped (' + clean(soft.skipped, 80) + ')' };
	}
	if (soft.error) {
		const status = Number(soft.status) || 0;
		const msg = clean(soft.error, 140);
		const level =
			guardedStatus(status) || /403|bot|challenge|cloudflare|captcha/i.test(msg)
				? 'soft-403'
				: status >= 500
					? 'soft-5xx'
					: 'soft-error';
		return { ok: false, level, why: 'Soft preview failed: ' + msg, status };
	}
	if (!soft.report || !soft.report.host) {
		return { ok: false, level: 'soft-empty', why: 'Soft preview returned no report host' };
	}
	if (soft.record && soft.record.status === 'failed') {
		return {
			ok: false,
			level: 'soft-failed',
			why: 'Soft preview record failed' + (soft.record.error ? ': ' + clean(soft.record.error, 100) : ''),
		};
	}
	return {
		ok: true,
		level: 'soft-ok',
		why: 'Soft preview ok for ' + soft.report.host,
		reportId: soft.report.id || '',
	};
}

function classifyFailures(rows, now) {
	const recent = (rows || []).filter((row) => {
		const at = Date.parse(row.at || row.createdAt || row.probedAt || '') || 0;
		return at && now - at <= SPIKE_WINDOW_MS;
	});
	const bot = recent.filter((row) => {
		const cause = String(row.cause || row.diagnosis || '');
		const status = Number(row.status || (row.probe && row.probe.plain && row.probe.plain.status)) || 0;
		return cause === 'bot-protection' || guardedStatus(status) || /403|bot-protection/i.test(cause);
	});
	if (bot.length >= SPIKE_MIN) {
		return {
			ok: false,
			level: 'spike',
			why: bot.length + ' bot-protection/403 failures in the last ' + SPIKE_WINDOW_MS / 3600000 + 'h',
			count: bot.length,
			sample: bot.slice(0, 3).map((r) => clean(r.url || r.host || r.id, 80)),
		};
	}
	return {
		ok: true,
		level: 'failures-ok',
		why: 'No bot-protection spike (' + bot.length + '/' + recent.length + ' recent)',
		count: bot.length,
	};
}

function diagnose({ probe, soft, failures, canary, now }) {
	const parts = [];
	const problems = [];
	const probeV = classifyProbe(probe && probe.plain, probe && probe.browser);
	parts.push(probeV);
	if (!probeV.ok) problems.push(probeV.why);

	const softV = classifySoft(soft);
	if (softV) {
		parts.push(softV);
		if (!softV.ok) problems.push(softV.why);
	}

	const failV = classifyFailures(failures, now || Date.now());
	parts.push(failV);
	if (!failV.ok) problems.push(failV.why);

	const hard = parts.find((p) => !p.ok && (p.level === 'bot-protection' || p.level === 'soft-403' || p.level === 'spike'));
	const anyBad = parts.find((p) => !p.ok);
	const level = hard ? hard.level : anyBad ? anyBad.level : 'ok';
	const ok = !hard && !anyBad;
	const why = ok
		? 'Canary URL run healthy (' + clean(canary, 60) + ')'
		: problems.join('; ') || 'URL run scout unhealthy';

	return {
		ok,
		level,
		why,
		problems,
		facts: {
			canary: clean(canary, 120),
			probeStatus: probeV.status || 0,
			probeLevel: probeV.level,
			softLevel: softV ? softV.level : 'soft-skipped',
			softReportId: softV && softV.reportId ? softV.reportId : '',
			failureSpike: failV.count || 0,
			at: new Date(now || Date.now()).toISOString(),
		},
	};
}

function playbook(verdict) {
	return [
		'## URL run scout (#5044)',
		verdict.why,
		'',
		'## Facts',
		'- Canary: `' + (verdict.facts.canary || '') + '`',
		'- Probe: ' + verdict.facts.probeLevel + ' (status ' + verdict.facts.probeStatus + ')',
		'- Soft preview: ' + verdict.facts.softLevel + (verdict.facts.softReportId ? ' · report `' + verdict.facts.softReportId + '`' : ''),
		'- Failure spike (6h bot/403): ' + verdict.facts.failureSpike,
		'',
		'## What to check',
		'1. Soft preview / reviewRun answering 403 or Turnstile/MCP misconfig.',
		'2. Egress IP blocked by the canary or by Cloudflare on our side.',
		'3. `url_review_failures` rows with cause `bot-protection` / status 403.',
		'4. Parent ticket #' + PARENT + '; close this issue when a canary soft preview succeeds again.',
		'',
		'Problems:',
		...(verdict.problems || []).map((p) => '- ' + p),
	].join('\n');
}

async function openIssue(githubGet) {
	if (!githubGet) return null;
	const q =
		'/search/issues?q=' +
		encodeURIComponent('repo:' + REPO + ' is:issue is:open in:title "' + ISSUE_PREFIX + '"');
	const found = await githubGet(q);
	const hit = found && found.items && found.items[0];
	return hit ? { number: hit.number, html_url: hit.html_url } : null;
}

async function loadRecentFailures(db, now) {
	if (!db) return [];
	const since = new Date(now - SPIKE_WINDOW_MS).toISOString();
	try {
		const snap = await db
			.collection('url_review_failures')
			.where('at', '>=', since)
			.orderBy('at', 'desc')
			.limit(40)
			.get();
		return snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
	} catch (error) {
		try {
			const snap = await db.collection('url_review_failures').orderBy('at', 'desc').limit(40).get();
			return snap.docs
				.map((doc) => Object.assign({ id: doc.id }, doc.data()))
				.filter((row) => {
					const at = Date.parse(row.at || '') || 0;
					return at && now - at <= SPIKE_WINDOW_MS;
				});
		} catch (err) {
			return [];
		}
	}
}

/**
 * @param {{
 *   probeRead: (url: string, opts?: object) => Promise<object>,
 *   browseProbe?: (url: string) => Promise<object>,
 *   softPreview?: (url: string) => Promise<object>,
 *   fetchImpl?: typeof fetch,
 *   reviewPreviewUrl?: string,
 *   mcpKey?: string,
 *   db?: object,
 *   githubGet?: Function,
 *   fileIssue?: Function,
 *   canary?: string,
 *   now?: number,
 *   dry?: boolean,
 * }} deps
 */
async function run(deps) {
	const now = deps.now || Date.now();
	const canary = String(deps.canary || process.env.URL_RUN_SCOUT_CANARY || DEFAULT_CANARY).trim() || DEFAULT_CANARY;
	const dry = !!deps.dry;
	if (typeof deps.probeRead !== 'function') throw new Error('url-run-scout needs probeRead');

	const plain = await deps.probeRead(canary).catch((error) => ({ error: String(error.message || error) }));
	let browser = null;
	const needsBrowser =
		!!plain.challenge || guardedStatus(plain.status) || (plain.status >= 400 && plain.status < 500);
	if (needsBrowser && typeof deps.browseProbe === 'function') {
		browser = await deps.browseProbe(canary).catch((error) => ({ ok: false, error: String(error.message || error) }));
	}

	let soft = { skipped: 'not-configured' };
	if (typeof deps.softPreview === 'function') {
		soft = await deps.softPreview(canary).catch((error) => ({
			error: String(error.message || error),
			status: Number(error && error.status) || 0,
		}));
	} else if (deps.reviewPreviewUrl && deps.fetchImpl) {
		try {
			const headers = {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				'User-Agent': 'qa-lab-url-run-scout',
			};
			if (deps.mcpKey) headers['x-qa-lab-mcp-key'] = deps.mcpKey;
			const res = await deps.fetchImpl(deps.reviewPreviewUrl, {
				method: 'POST',
				headers,
				body: JSON.stringify({
					url: canary.replace(/^https?:\/\//i, ''),
					openedAt: now - 5000,
					runId: 'scout' + String(now).slice(-10),
				}),
				signal: AbortSignal.timeout(120000),
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) soft = { error: body.error || 'HTTP ' + res.status, status: res.status };
			else soft = { report: body.report || body, record: body };
		} catch (error) {
			soft = { error: String(error.message || error) };
		}
	}

	const failures = await loadRecentFailures(deps.db, now);
	const verdict = diagnose({
		probe: { plain, browser },
		soft,
		failures,
		canary,
		now,
	});

	let acted = null;
	if (!verdict.ok) {
		const existing = deps.githubGet ? await openIssue(deps.githubGet).catch(() => null) : null;
		if (existing) acted = 'issue #' + existing.number + ' open';
		else if (dry) acted = 'dry:issue';
		else if (typeof deps.fileIssue === 'function') {
			const title = ISSUE_PREFIX + ' ' + verdict.level + ' — ' + clean(verdict.why, 72);
			const made = await deps.fileIssue({
				title,
				body: playbook(verdict) + '\n\nParent: #' + PARENT,
				labels: LABELS,
			});
			acted = 'filed issue' + (made && made.number ? ' #' + made.number : '');
		}
	}

	const stats = Object.assign({}, verdict.facts, {
		level: verdict.level,
		ok: verdict.ok,
		why: verdict.why,
		acted,
	});
	if (deps.db) {
		try {
			const learned = await Learn.learnDb(deps.db, 'url-run', stats, now);
			await Learn.publishAiProposals(deps.db, learned && learned.slice, now).catch(() => null);
		} catch (error) {
			console.error('URL run scout learn failed:', error);
		}
	}

	return {
		ok: verdict.ok,
		level: verdict.level,
		why: verdict.why,
		problems: verdict.problems,
		facts: verdict.facts,
		acted,
		stats,
		summary: verdict.level + ' — ' + verdict.why + (acted ? ' (' + acted + ')' : ''),
	};
}

module.exports = {
	DEFAULT_CANARY,
	ISSUE_PREFIX,
	PARENT,
	GUARDED,
	SPIKE_MIN,
	SPIKE_WINDOW_MS,
	guardedStatus,
	classifyProbe,
	classifySoft,
	classifyFailures,
	diagnose,
	playbook,
	openIssue,
	run,
};
