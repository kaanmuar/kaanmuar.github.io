'use strict';
/* Pages weight scout (#4740): reads the weight report each Pages deploy publishes (assets/pages-weight.json,
   written by scripts/build-pages.js) and the newest Pages run on main. It warns well before GitHub's 1 GiB
   upload cap, names the heaviest group and the offload that fixes it (the batch GitHub Release, like clips
   and social bulk in #4643), opens one deduplicated issue when Pages needs work, and learns privately via
   scout-learn. Oversized is never a deploy stall: re-running Pages cannot shrink the artifact. */

const Learn = require('./scout-learn');

const REPO = 'kaanmuar/kaanmuar.github.io';
const REPORT_URL = 'https://carlosandmunoz.com/assets/pages-weight.json';
const MB = 1048576;
const CAP = 1024 * MB;
const GATE = 980 * MB;
const WARN = 850 * MB;
const DAY = 864e5;
const STALE_DAYS = 3;
// Under this many days to the gate at the current growth, warn even below WARN.
const RUNWAY_DAYS = 14;
const ISSUE_PREFIX = 'Pages weight:';
const LABELS = ['bug', 'area:ops'];

const mb = (b) => (Number(b) / MB).toFixed(1) + ' MB';

// What moves a group off Pages. Social render kinds and video ride the batch Release (#4643).
function fixFor(group) {
	const g = String(group || '');
	const kind = /^media\/social-posts\/\*\/([^/]+)$/.exec(g);
	if (kind && kind[1] === 'feed')
		return 'feed JPGs back the social hub, so slim them (smaller JPG quality) or move older batches to their Release and point the hub at it';
	if (kind)
		return (
			'add ' +
			kind[1] +
			' to MEDIA_SKIP in scripts/build-pages.js, upload it with scripts/social-release.js on the batch Release, point the queues at CLIP_BASE, then gitignore it and git rm --cached the tracked copies (#4643)'
		);
	if (/clips|video|\.mp4|\.webm|\.mov/i.test(g))
		return 'video belongs on the batch Release (CLIP_BASE), never on Pages (#4643)';
	return 'move ' + g + ' to a GitHub Release, or drop it from wanted() in scripts/build-pages.js if no page links it';
}

function playbook(report, verdict) {
	const groups = (report && report.groups) || [];
	const largest = (report && report.largest) || [];
	return [
		'## Pages weight',
		verdict.why,
		'',
		'## Heaviest groups',
		...groups
			.slice(0, 6)
			.map((g) => '- `' + g.group + '` ' + mb(g.bytes) + ' (' + g.files + ' files): ' + fixFor(g.group)),
		'',
		'## Largest files',
		...largest.slice(0, 5).map((f) => '- `' + f.file + '` ' + mb(f.bytes)),
		'',
		'## How to fix',
		'1. Take the heaviest group above that Pages does not need to serve, and move it to the batch GitHub Release (scripts/social-release.js, CLIP_BASE), as clips and social bulk already do (#4643).',
		'2. Add it to MEDIA_SKIP / wanted() in scripts/build-pages.js, gitignore it, and `git ls-files <glob> | xargs git rm --cached`.',
		'3. Check the build log line `_site: N files, X MB` on the PR; the warning is ' +
			mb(WARN) +
			', the gate ' +
			mb(GATE) +
			', the cap 1 GiB.',
		'4. Do not re-run Pages for size: the artifact stays the same size until the commit changes.',
		'',
		'Report: ' + REPORT_URL + ' · Pages weight scout (#4740)',
	].join('\n');
}

/**
 * The verdict for one report. level: ok | stale | missing | warn | over.
 * @param {{ report?: object, pagesRun?: object, prior?: object, now: number }} input
 */
function diagnose({ report, pagesRun, prior, now }) {
	const problems = [];
	if (pagesRun && ['failure', 'timed_out'].includes(pagesRun.conclusion))
		problems.push(
			'the newest Pages run on main failed (' +
				(pagesRun.html_url || '#' + pagesRun.id) +
				'); opsWatchdog reads its cause — if it says over 1 GiB, apply the fix below'
		);
	if (!report || !Number.isFinite(Number(report.bytes))) {
		return {
			ok: false,
			level: 'missing',
			why: 'No Pages weight report on the live site (assets/pages-weight.json); the next Pages deploy writes it',
			problems,
			facts: {},
		};
	}
	const bytes = Number(report.bytes);
	const gate = Number(report.gateBytes) || GATE;
	const warn = Number(report.warnBytes) || WARN;
	const top = (report.groups || [])[0] || null;
	const facts = {
		bytes,
		files: Number(report.files) || 0,
		at: report.at || '',
		pct: Math.round((bytes / CAP) * 100),
		headroom: gate - bytes,
		top: top ? top.group : '',
		topBytes: top ? top.bytes : 0,
	};
	const priorBytes = prior && Number(prior.bytes);
	const priorAt = prior && Date.parse(prior.at || '');
	const reportAt = Date.parse(report.at || '');
	if (priorBytes && priorAt && reportAt && reportAt - priorAt > DAY / 2) {
		facts.perDay = Math.round((bytes - priorBytes) / ((reportAt - priorAt) / DAY));
		if (facts.perDay > 0) facts.daysToGate = Math.max(0, Math.floor(facts.headroom / facts.perDay));
	}
	const ageDays = reportAt ? (now - reportAt) / DAY : Infinity;

	let level = 'ok';
	if (bytes > gate) level = 'over';
	else if (bytes > warn || (Number.isFinite(facts.daysToGate) && facts.daysToGate < RUNWAY_DAYS)) level = 'warn';
	else if (ageDays > STALE_DAYS) level = 'stale';

	const size = mb(bytes) + ' of 1 GiB (' + facts.pct + '%)';
	const heaviest = top ? '; heaviest ' + top.group + ' ' + mb(top.bytes) : '';
	const growth = Number.isFinite(facts.perDay)
		? '; ' +
			(facts.perDay >= 0 ? '+' : '') +
			mb(facts.perDay) +
			'/day' +
			(Number.isFinite(facts.daysToGate) ? ', ~' + facts.daysToGate + ' days to the gate' : '')
		: '';
	let why = 'Pages ' + size + heaviest + growth;
	if (level === 'over') {
		why += ' — over the ' + mb(gate) + ' gate, so Pages will not deploy: ' + fixFor(facts.top);
		problems.push(why);
	} else if (level === 'warn') {
		why += ' — past the warning or running out of room: ' + fixFor(facts.top);
		problems.push(why);
	} else if (level === 'stale') {
		why += ' — report is ' + Math.floor(ageDays) + ' days old, so Pages has not deployed since';
		problems.push(why);
	}
	return { ok: level === 'ok', level, why, problems, facts };
}

async function readReport(fetchImpl) {
	const res = await fetchImpl(REPORT_URL, {
		headers: { Accept: 'application/json', 'User-Agent': 'qa-lab-pages-weight-scout' },
		signal: AbortSignal.timeout(15000),
	});
	if (!res.ok) throw new Error(REPORT_URL + ' answered ' + res.status);
	return res.json();
}

async function newestPagesRun(githubGet) {
	const runs = await githubGet(
		'/repos/' + REPO + '/actions/workflows/pages.yml/runs?branch=main&status=completed&per_page=1'
	);
	return ((runs && runs.workflow_runs) || [])[0] || null;
}

async function openIssue(githubGet) {
	const list = await githubGet('/repos/' + REPO + '/issues?state=open&labels=area:ops&per_page=100');
	return (list || []).find((i) => !i.pull_request && String(i.title || '').startsWith(ISSUE_PREFIX)) || null;
}

/**
 * @param {{ fetchImpl: Function, githubGet: Function, fileIssue?: Function, db?: object, now?: number, dry?: boolean, report?: object }} opts
 */
async function run({ fetchImpl, githubGet, fileIssue, db, now = Date.now(), dry = false, report: given } = {}) {
	if (!githubGet) throw new Error('pages-weight-scout needs githubGet');
	let report = given || null;
	let reportError = '';
	if (!report) {
		try {
			report = await readReport(fetchImpl);
		} catch (error) {
			reportError = String(error.message || error);
		}
	}
	const pagesRun = await newestPagesRun(githubGet).catch(() => null);
	let prior = null;
	if (db) {
		try {
			const snap = await db.collection('jarvis_settings').doc('scout-learn-pages-weight').get();
			prior = snap.exists ? (snap.data() || {}).lastStats || null : null;
		} catch (error) {
			prior = null;
		}
	}
	const verdict = diagnose({ report, pagesRun, prior, now });
	if (reportError) verdict.problems.push('report fetch failed: ' + reportError);

	let acted = null;
	if (['warn', 'over'].includes(verdict.level)) {
		const existing = await openIssue(githubGet).catch(() => null);
		if (existing) acted = 'issue #' + existing.number + ' open';
		else if (dry) acted = 'dry:issue';
		else if (typeof fileIssue === 'function') {
			const title =
				ISSUE_PREFIX +
				' ' +
				mb(verdict.facts.bytes) +
				' of 1 GiB — offload ' +
				(verdict.facts.top || 'the heaviest group');
			const made = await fileIssue({ title, body: playbook(report, verdict), labels: LABELS });
			acted = 'filed issue' + (made && made.number ? ' #' + made.number : '');
		}
	}

	const stats = Object.assign({}, verdict.facts, {
		level: verdict.level,
		ok: verdict.ok,
		why: verdict.why,
		acted,
		at: verdict.facts.at || new Date(now).toISOString(),
	});
	if (db) {
		try {
			const learned = await Learn.learnDb(db, 'pages-weight', stats, now);
			await Learn.publishAiProposals(db, learned && learned.slice, now).catch(() => null);
		} catch (error) {
			console.error('Pages weight scout learn failed:', error);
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
	REPORT_URL,
	CAP,
	GATE,
	WARN,
	ISSUE_PREFIX,
	fixFor,
	playbook,
	diagnose,
	readReport,
	run,
};
