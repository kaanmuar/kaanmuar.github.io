/* The system review (#2409) opsWatchdog runs each morning, past the scheduled jobs: the workflows failing on main with
   the cause read from their logs and its fix, open security alerts, and PRs left open. Jarvis fixes what it can on its
   own (jarvis-actions.js); what is left needs Carlos, so each problem names the fix.
   run({ fetch, token, now }) -> { problems: [{ job, why }], rows: [{ label, value }] }. A source GitHub will not
   show the app (a missing permission) becomes a row that says so, never a problem. */
const liveReportsBatch = require('./live-reports-batch');
const pagesWeight = require('./pages-weight-scout');
const REPO = 'kaanmuar/kaanmuar.github.io';
const LIVE_INDEX = 'https://carlosandmunoz.com/assets/live-reports/index.json';
const DAY = 864e5;
const STALE_PR_DAYS = 7;
const MAX_LOGS = 5;
const LIVE_REPORTS_SINCE_LAG_DAYS = 2;
const LIVE_REPORTS_STATE_PATH = '/contents/scripts/auto-live-reports.state.json?ref=main';

const clip = (s, n) =>
	String(s || '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, n);
const stamp = /^\d{4}-\d\d-\d\dT[\d:.]+Z\s?/;

// The cause of a failed job, from its log text: what broke and the fix, in one line.
function causeOf(log) {
	const lines = String(log || '')
		.split('\n')
		.map((l) =>
			l
				.replace(stamp, '')
				.replace(/\x1b\[[0-9;]*m/g, '')
				.trimEnd()
		);
	const find = (re) => lines.find((l) => re.test(l));
	const refused = find(
		/access token is invalid|bad credentials|token (has )?expired|invalid[_ ]?token|(?:^|\n)(?:(?!\b401\b)[^\n])*\b401\b[^\n]*(token|credential|unauthori[sz]ed)/i
	);
	if (refused)
		return (
			'a token was refused (' +
			clip(refused, 140) +
			'): renew that secret in GitHub Settings > Secrets and variables > Actions'
		);
	const broken = lines.filter((l) => /^broken: \S+ -> \S+/.test(l));
	if (broken.length)
		return (
			broken.length +
			' links point to pages that do not exist (' +
			clip(broken[0].slice(8), 140) +
			'): build the missing pages, or drop the links, then run it again on main'
		);
	const memory = find(
		/memory limit|heap out of memory|ENOMEM|(?:^|[\n\r\u2028\u2029])(?:(?!killed).)*killed.*signal 9/i
	);
	if (memory) return 'ran out of memory (' + clip(memory, 120) + "): raise the job's memory or read less at once";
	const limited = find(/\b429\b|rate limit|quota exceeded/i);
	if (limited)
		return 'hit a rate limit (' + clip(limited, 120) + '): it should pass on the next run; if not, slow it down';
	// Oversized artifact (#4639): the warning or the build gate — before the deploy timeout that follows it.
	const oversized = find(
		/exceeds the allowed size of 1 GB|Pages artifact is [\d.]+ MB over|GitHub Pages caps uploads at 1 GiB/i
	);
	if (oversized)
		return (
			"the Pages artifact is over GitHub's 1 GiB cap (" +
			clip(oversized.replace(/^##\[(?:error|warning)\]/, ''), 120) +
			'): keep carousel/loop/story/document on the batch GitHub Release (scripts/social-release.js), not Pages; re-running will not help (#4639 / #4643)'
		);
	const stalled = find(/Timeout reached, aborting|Creating Pages deployment failed|Failed to create deployment/i);
	if (stalled)
		return (
			"the Pages deployment stalled on GitHub's side (" +
			clip(stalled.replace(/^##\[error\]/, ''), 100) +
			"), not in the commit: Jarvis starts Pages again on main's newest commit after the countdown"
		);
	const youtubeAngles = find(/YouTube description cannot contain < or >/i);
	if (youtubeAngles)
		return (
			'Buffer refused a YouTube description with < or > (' +
			clip(youtubeAngles, 100) +
			'): strip angle brackets from the caption before editPost; social-calendar sanitizes on --sync (#4639)'
		);
	const devvitRace = find(
		/isn't ready to be installed yet|previous version did not finish building remotely|give it a moment to finish/i
	);
	if (devvitRace)
		return (
			'Devvit install raced the remote build (' +
			clip(devvitRace, 100) +
			'): wait and retry `devvit install` (reddit-live.yml retries); re-running immediately often fails the same way (#4639)'
		);
	// Three separate finds — avoid held .*social (ReDoS) (#4444).
	const liveStuck =
		find(/The job has exceeded the maximum execution time/i) ||
		find(/Render cards, stories, and clips/i) ||
		find(/social=\d{2,}/);
	if (liveStuck && /Render cards|auto-live|Live reports|social=\d+|cards=\d+/i.test(String(log || '')))
		return (
			'Live Reports render timed out before commit (' +
			clip(liveStuck, 100) +
			'): dispatch auto-live-reports with cards_only=true (or --cards-only) so cards and state.since advance, keep SOCIAL_POSTS_PER_BATCH ≤ 12 (#4444)'
		);
	const timeout = find(/timed out|ETIMEDOUT|exceeded the maximum execution time/i);
	if (timeout) return 'timed out (' + clip(timeout, 120) + ')';
	const end = lines.findIndex((l) => /##\[error\]/.test(l));
	const before = lines.slice(0, end < 0 ? lines.length : end).filter((l) => l.trim() && !/^##\[/.test(l));
	return before.length ? 'failed: ' + clip(before[before.length - 1], 180) : 'failed with no readable cause in its log';
}

// Secret scanning alerts from the last week and critical Dependabot alerts are problems; the rest are counts.
function security({ secrets, dependabot, code }, now) {
	const problems = [];
	const rows = [];
	const sev = (list, field) =>
		list.reduce((acc, a) => {
			const s = field(a) || 'unknown';
			acc[s] = (acc[s] || 0) + 1;
			return acc;
		}, {});
	const tally = (counts) =>
		['critical', 'high', 'medium', 'low']
			.filter((s) => counts[s])
			.map((s) => counts[s] + ' ' + s)
			.join(', ') || 'none';
	if (Array.isArray(secrets)) {
		const fresh = secrets.filter((a) => now - Date.parse(a.created_at) < 7 * DAY);
		if (fresh.length)
			problems.push({
				job: 'Secret scanning',
				why:
					fresh.length +
					' new leaked secret' +
					(fresh.length === 1 ? '' : 's') +
					' (' +
					clip(fresh.map((a) => a.secret_type_display_name).join(', '), 80) +
					'): revoke and rotate it, then close the alert',
			});
		rows.push({ label: 'Secret scanning', value: secrets.length + ' open' });
	} else
		rows.push({
			label: 'Secret scanning',
			value: 'not readable by the GitHub App (needs Secret scanning alerts: read)',
		});
	if (Array.isArray(dependabot)) {
		const counts = sev(dependabot, (a) => a.security_advisory && a.security_advisory.severity);
		if (counts.critical)
			problems.push({
				job: 'Dependabot',
				why:
					counts.critical +
					' critical alert' +
					(counts.critical === 1 ? '' : 's') +
					': merge its Dependabot PR or bump the package',
			});
		rows.push({ label: 'Dependabot', value: tally(counts) });
	} else rows.push({ label: 'Dependabot', value: 'not readable by the GitHub App (needs Dependabot alerts: read)' });
	if (Array.isArray(code))
		rows.push({
			label: 'Code scanning',
			value: tally(sev(code, (a) => a.rule && (a.rule.security_severity_level || a.rule.severity))),
		});
	else
		rows.push({ label: 'Code scanning', value: 'not readable by the GitHub App (needs Code scanning alerts: read)' });
	return { problems, rows };
}

function stalePrs(prs, now) {
	const old = (prs || []).filter((p) => !p.draft && now - Date.parse(p.created_at) > STALE_PR_DAYS * DAY);
	const bots = old.filter((p) => /^dependabot\//.test((p.head && p.head.ref) || ''));
	const people = old.filter((p) => !bots.includes(p));
	const list = (l) =>
		l
			.slice(0, 8)
			.map((p) => '#' + p.number)
			.join(', ') + (l.length > 8 ? ' and ' + (l.length - 8) + ' more' : '');
	return {
		label: 'PRs open over ' + STALE_PR_DAYS + ' days',
		value: old.length
			? [
					people.length ? people.length + ' from chats (' + list(people) + ')' : '',
					bots.length ? bots.length + ' from Dependabot (' + list(bots) + ')' : '',
				]
					.filter(Boolean)
					.join('; ')
			: 'none',
	};
}

const socialPendingCount = (state) => {
	const pending = state && state.socialPending;
	if (pending == null) return 0;
	if (typeof pending === 'number') return pending;
	if (typeof pending === 'object' && typeof pending.count === 'number') return pending.count;
	return 0;
};

// Live Reports SLO on main state (#4458): stuck since cursor or social backlog between successful publishes (#4444).
function liveReportsSlo(state, now) {
	const problems = [];
	const since = state && state.since;
	const sinceMs = since ? Date.parse(since) : NaN;
	const lagMs = Number.isFinite(sinceMs) ? now - sinceMs : NaN;
	if (Number.isFinite(lagMs) && lagMs > LIVE_REPORTS_SINCE_LAG_DAYS * DAY) {
		const days = Math.floor(lagMs / DAY);
		problems.push({
			job: 'Live Reports',
			why:
				'state.since is ' +
				days +
				' days behind (' +
				clip(since, 24) +
				'): dispatch auto-live-reports with cards_only=true (or --cards-only) so cards and since advance (#4458, #4444)',
		});
	}
	const socialN = socialPendingCount(state);
	if (socialN > 0)
		problems.push({
			job: 'Live Reports',
			why:
				'social backlog socialPending=' +
				socialN +
				': re-dispatch auto-live-reports to drain social posts; if publish keeps timing out at Render cards/stories/clips, use cards_only first (#4458, #4444)',
		});
	const parts = [];
	if (Number.isFinite(sinceMs)) parts.push('since ' + clip(since, 24));
	if (state && state.socialPending != null) parts.push('socialPending ' + socialN);
	const row = {
		label: 'Live Reports state',
		value: parts.length ? parts.join(', ') : since ? clip(since, 24) : 'no since field',
	};
	return { problems, row };
}

async function run({ fetch, token, now, liveReportsState: stateOverride }) {
	if (!token) return { problems: [], rows: [{ label: 'System review', value: 'no GitHub token' }] };
	const headers = {
		Authorization: 'Bearer ' + token,
		Accept: 'application/vnd.github+json',
		'User-Agent': 'qa-lab-jarvis',
		'X-GitHub-Api-Version': '2022-11-28',
	};
	const get = async (path) => {
		const res = await fetch('https://api.github.com/repos/' + REPO + path, {
			headers,
			signal: AbortSignal.timeout(15000),
		});
		if (!res.ok) throw Object.assign(new Error('GitHub ' + path + ' answered ' + res.status), { status: res.status });
		return res.json();
	};
	const orNull = (p) =>
		p.catch((error) => {
			if (error.status === 403 || error.status === 404) return null;
			throw error;
		});
	const problems = [];
	const rows = [];

	const runs = await get('/actions/runs?branch=main&status=completed&per_page=100');
	const newest = new Map();
	// Dependabot's update runs (event "dynamic") each carry their own name, so no later run ever replaces a failed one;
	// its alert counts below stand for them. Live Reports (#4444): a 180m job timeout marks the run cancelled, not
	// failed — still keep that newest cancelled run so the stuck cursor surfaces.
	const liveReportsCancelled = (r) => r.conclusion === 'cancelled' && /live reports/i.test(String(r.name || ''));
	(runs.workflow_runs || []).forEach((r) => {
		if (r.event === 'dynamic') return;
		if (['cancelled', 'skipped'].includes(r.conclusion) && !liveReportsCancelled(r)) return;
		if (!newest.has(r.name)) newest.set(r.name, r);
	});
	const failing = Array.from(newest.values()).filter(
		(r) =>
			(['failure', 'timed_out'].includes(r.conclusion) || liveReportsCancelled(r)) &&
			now - Date.parse(r.updated_at) < 2 * DAY
	);
	for (const r of failing.slice(0, MAX_LOGS)) {
		let cause = 'failed';
		try {
			const jobs = (await get('/actions/runs/' + r.id + '/jobs?filter=latest')).jobs || [];
			const job =
				jobs.find((j) => j.conclusion === 'failure' || j.conclusion === 'timed_out') ||
				(liveReportsCancelled(r) &&
					jobs.find(
						(j) => j.conclusion === 'cancelled' && /^(publish|cards|social)$/i.test(String(j.name || '').trim())
					)) ||
				null;
			if (job) {
				const res = await fetch('https://api.github.com/repos/' + REPO + '/actions/jobs/' + job.id + '/logs', {
					headers,
					signal: AbortSignal.timeout(20000),
				});
				cause = res.ok ? causeOf(await res.text()) : 'failed (its log answered ' + res.status + ')';
				const step = (job.steps || []).find(
					(s) => s.conclusion === 'failure' || s.conclusion === 'cancelled' || s.conclusion === 'timed_out'
				);
				if (step) cause = 'step "' + clip(step.name, 60) + '": ' + cause;
			}
		} catch (error) {
			cause = 'failed (its log could not be read: ' + clip(error.message, 80) + ')';
		}
		problems.push({ job: r.name, why: clip(cause, 320) + ' ' + r.html_url });
	}
	rows.push({ label: 'Workflows on main', value: newest.size + ' seen, ' + failing.length + ' failing' });

	const [secrets, dependabot, code, prs] = await Promise.all([
		orNull(get('/secret-scanning/alerts?state=open&per_page=100')),
		orNull(get('/dependabot/alerts?state=open&per_page=100')),
		orNull(get('/code-scanning/alerts?state=open&per_page=100')),
		get('/pulls?state=open&per_page=100').catch(() => null),
	]);
	const sec = security({ secrets, dependabot, code }, now);
	problems.push(...sec.problems);
	rows.push(...sec.rows);
	if (prs) rows.push(stalePrs(prs, now));

	let state = stateOverride;
	if (state == null) {
		const file = await orNull(get(LIVE_REPORTS_STATE_PATH));
		if (!file)
			rows.push({
				label: 'Live Reports state',
				value: 'not readable on main (missing, forbidden, or needs Contents: read)',
			});
		else {
			try {
				state = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
			} catch {
				rows.push({ label: 'Live Reports state', value: 'on main but not valid JSON' });
			}
		}
	}
	if (state) {
		const slo = liveReportsSlo(state, now);
		problems.push(...slo.problems);
		rows.push(slo.row);
	}

	// Public index age (#4723): catch a quiet site even when state.since still looks fresh.
	try {
		const res = await fetch(LIVE_INDEX, {
			headers: { Accept: 'application/json', 'User-Agent': 'qa-lab-jarvis' },
			signal: AbortSignal.timeout(10000),
		});
		if (res.ok) {
			const index = await res.json();
			const age = liveReportsBatch.indexAgeHours(index, now);
			rows.push({
				label: 'Live Reports index',
				value:
					(Number(index.count) || 0) +
					' sites, generated ' +
					(index.generatedAt || '?') +
					' (' +
					Math.round(age) +
					'h ago)',
			});
			if (age > liveReportsBatch.INDEX_STALE_HOURS) {
				problems.push({
					job: 'Live Reports',
					why:
						'public index is ' +
						Math.round(age) +
						'h old at count ' +
						(index.count || '?') +
						': run ensureLiveReportsBatch / liveReportsScout (or dispatch auto-live-reports) so the daily batch lands (#4723)',
				});
			}
		} else {
			rows.push({ label: 'Live Reports index', value: 'answered ' + res.status });
		}
	} catch (error) {
		rows.push({ label: 'Live Reports index', value: 'unread: ' + clip(error.message, 80) });
	}

	// Pages weight (#4740): warn before the 1 GiB cap, from the report each deploy publishes.
	try {
		const verdict = pagesWeight.diagnose({ report: await pagesWeight.readReport(fetch), now });
		rows.push({ label: 'Pages weight', value: clip(verdict.why, 160) });
		if (['warn', 'over', 'stale'].includes(verdict.level))
			problems.push({ job: 'Pages weight', why: clip(verdict.why, 320) });
	} catch (error) {
		rows.push({ label: 'Pages weight', value: 'unread: ' + clip(error.message, 80) });
	}

	return { problems, rows };
}

module.exports = {
	causeOf,
	security,
	stalePrs,
	liveReportsSlo,
	socialPendingCount,
	run,
	STALE_PR_DAYS,
	LIVE_REPORTS_SINCE_LAG_DAYS,
	LIVE_INDEX,
};
