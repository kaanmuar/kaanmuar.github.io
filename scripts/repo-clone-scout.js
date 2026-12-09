#!/usr/bin/env node
/**
 * Blindar clone / mimic radar (#4903).
 *
 * Watches our public GitHub surface for forks and lookalike repos. Clean-room:
 * uses `gh api` only — does not vendor TrapR, CodeScuttle (GPL), or repo-shield.
 *
 *   node scripts/repo-clone-scout.js              # write report + learn
 *   node scripts/repo-clone-scout.js --dry-run    # print ranking, write nothing
 *   node scripts/repo-clone-scout.js --date 2026-12-08
 *
 * Reports land under scripts/repo-clone-scout/reports/<date>.md (gitignored
 * except when a human commits one). Scout-learn uses the `tool` scout channel
 * with a `clones` stats slice so Jarvis Learn stays live without a new scout id.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(__dirname, 'repo-clone-scout', 'reports');
const OUR_REPO = 'kaanmuar/kaanmuar.github.io';
const OUR_OWNER = 'kaanmuar';

/** Distinctive public fingerprints — high precision, low coincidence. */
const FINGERPRINTS = [
	{ id: 'repo-name', q: 'kaanmuar.github.io in:name', kind: 'name' },
	{ id: 'brand-qalab', q: 'qalabreview in:name,description,readme', kind: 'name' },
	{ id: 'brand-site', q: 'carlosandmunoz.com qa-review in:file', kind: 'code' },
	{ id: 'product-url-review', q: '"functions/url-review-core" OR "url-review-failures.js"', kind: 'code' },
	{ id: 'product-scout-learn', q: '"scout-learn-engagement" OR "jarvis_settings/scout-learn"', kind: 'code' },
	{ id: 'product-qa-lab-mcp', q: '"packages/qa-lab-mcp" language:JavaScript', kind: 'code' },
	{ id: 'blindar-canary', q: 'BLINDAR-CANARY-qalab-σ4903-cplus', kind: 'code' },
];

const OWN = new Set([OUR_REPO.toLowerCase(), 'kaanmuar/kaanmuar.github.io'.toLowerCase()]);

/** Score / reason gate for auto-issue (#4957). Fork-only shells stay human-gated. */
const ALERT_SCORE = 70;

function parseArgs(argv) {
	const out = {
		dryRun: false,
		date: new Date().toISOString().slice(0, 10),
		json: false,
		alert: false,
	};
	for (let i = 2; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--dry-run') out.dryRun = true;
		else if (a === '--json') out.json = true;
		else if (a === '--alert') out.alert = true;
		else if (a === '--date') out.date = String(argv[++i] || out.date);
		else if (a === '--help' || a === '-h') out.help = true;
	}
	return out;
}

function ghJson(args) {
	const r = spawnSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
	if (r.status !== 0) {
		const err = (r.stderr || r.stdout || '').trim() || `gh api failed (${r.status})`;
		throw new Error(err);
	}
	const text = (r.stdout || '').trim();
	if (!text) return null;
	return JSON.parse(text);
}

function listForks(repo) {
	const once = ghJson([`repos/${repo}/forks?per_page=100`]);
	return (Array.isArray(once) ? once : []).map(normalizeRepo).filter(Boolean);
}

function normalizeRepo(r) {
	if (!r || typeof r !== 'object') return null;
	return {
		full_name: r.full_name || '',
		html_url: r.html_url || '',
		description: r.description || '',
		fork: !!r.fork,
		forks_count: r.forks_count || 0,
		stargazers_count: r.stargazers_count || 0,
		pushed_at: r.pushed_at || '',
		created_at: r.created_at || '',
		owner: (r.owner && r.owner.login) || '',
		private: !!r.private,
		archived: !!r.archived,
	};
}

function searchCode(query) {
	try {
		const data = ghJson([
			`-X`,
			`GET`,
			`search/code?q=${encodeURIComponent(query)}&per_page=20`,
			'-H',
			'Accept: application/vnd.github.text-match+json',
		]);
		const items = (data && data.items) || [];
		return items.map((it) => ({
			repo: (it.repository && it.repository.full_name) || '',
			path: it.path || '',
			html_url: it.html_url || '',
			score: it.score || 0,
		}));
	} catch (e) {
		return { error: String(e.message || e), items: [] };
	}
}

function searchRepos(query) {
	try {
		const data = ghJson([`-X`, `GET`, `search/repositories?q=${encodeURIComponent(query)}&per_page=20`]);
		return ((data && data.items) || []).map(normalizeRepo).filter(Boolean);
	} catch (e) {
		return [];
	}
}

function scoreHit(hit, reason) {
	let score = 10;
	if (reason === 'fork') score += 40;
	if (reason === 'fingerprint') score += 25;
	if (hit.stargazers_count > 0) score += Math.min(10, hit.stargazers_count);
	if (hit.pushed_at) {
		const ageDays = (Date.now() - Date.parse(hit.pushed_at)) / 86400000;
		if (ageDays < 30) score += 15;
		else if (ageDays < 180) score += 5;
	}
	if (
		(hit.description || '').toLowerCase().includes('qa') ||
		(hit.description || '').toLowerCase().includes('url review')
	) {
		score += 10;
	}
	return score;
}

function isOurs(fullName) {
	const n = String(fullName || '').toLowerCase();
	if (!n) return true;
	if (OWN.has(n)) return true;
	if (n.startsWith(OUR_OWNER.toLowerCase() + '/')) return true;
	return false;
}

function collect(opts) {
	const forks = listForks(OUR_REPO).filter(Boolean);
	const byRepo = new Map();

	const add = (repo, reason, detail) => {
		if (!repo || !repo.full_name || isOurs(repo.full_name)) return;
		const key = repo.full_name.toLowerCase();
		const prev = byRepo.get(key) || {
			repo,
			reasons: [],
			details: [],
			score: 0,
		};
		if (!prev.reasons.includes(reason)) prev.reasons.push(reason);
		if (detail) prev.details.push(detail);
		prev.score = Math.max(prev.score, scoreHit(repo, reason));
		byRepo.set(key, prev);
	};

	for (const f of forks) add(f, 'fork', 'Listed as fork of ' + OUR_REPO);

	const fingerprintHits = [];
	for (const fp of FINGERPRINTS) {
		if (fp.kind === 'name') {
			for (const r of searchRepos(fp.q)) {
				add(r, 'fingerprint', fp.id + ': ' + fp.q);
				fingerprintHits.push({ id: fp.id, repo: r.full_name });
			}
		} else {
			const res = searchCode(fp.q);
			if (res && res.error) {
				fingerprintHits.push({ id: fp.id, error: res.error });
				continue;
			}
			const items = Array.isArray(res) ? res : res.items || [];
			for (const it of items) {
				if (!it.repo || isOurs(it.repo)) continue;
				add(
					{
						full_name: it.repo,
						html_url: 'https://github.com/' + it.repo,
						description: '',
						pushed_at: '',
						stargazers_count: 0,
					},
					'fingerprint',
					fp.id + ' → ' + it.path
				);
				fingerprintHits.push({ id: fp.id, repo: it.repo, path: it.path });
			}
		}
	}

	const ranked = [...byRepo.values()].sort((a, b) => b.score - a.score);
	return { forks, ranked, fingerprintHits, at: opts.date };
}

function reportMarkdown(data) {
	const lines = [
		`# Repo clone scout — ${data.at}`,
		'',
		`Source repo: \`${OUR_REPO}\` (Blindar #4903). Clean-room GitHub API watch; not legal advice.`,
		'',
		`## Forks of ${OUR_REPO}: ${data.forks.length}`,
		'',
	];
	if (!data.forks.length) lines.push('_None returned._', '');
	else {
		lines.push('| Fork | Stars | Pushed |', '| --- | ---: | --- |');
		for (const f of data.forks) {
			lines.push(`| [${f.full_name}](${f.html_url}) | ${f.stargazers_count} | ${f.pushed_at.slice(0, 10)} |`);
		}
		lines.push('');
	}

	lines.push('## Ranked lookalikes / fingerprint hits', '');
	if (!data.ranked.length) lines.push('_No external hits above threshold._', '');
	else {
		lines.push('| Score | Repo | Reasons | Detail |', '| ---: | --- | --- | --- |');
		for (const h of data.ranked.slice(0, 40)) {
			lines.push(
				`| ${h.score} | [${h.repo.full_name}](${h.repo.html_url || 'https://github.com/' + h.repo.full_name}) | ${h.reasons.join(', ')} | ${(h.details[0] || '').replace(/\|/g, '/')} |`
			);
		}
		lines.push('');
	}

	lines.push('## Fingerprint probes', '');
	for (const fp of FINGERPRINTS) lines.push(`- \`${fp.id}\`: \`${fp.q}\``);
	lines.push('');
	lines.push(
		'Human gate: review hits, ticket commercial clones, ignore personal forks of the CV shell when empty of engine code.',
		''
	);
	return lines.join('\n');
}

async function learn(stats) {
	try {
		const Learn = require('../functions/scout-learn');
		const learned = Learn.learnFile(
			'tool',
			{
				clones: stats.ranked,
				forkCount: stats.forks.length,
				hitCount: stats.ranked.length,
				alertCount: (stats.alerts && stats.alerts.length) || 0,
				blindar: true,
			},
			Date.now()
		);
		await Learn.syncFile('tool').catch(() => null);
		return learned;
	} catch (_) {
		return null;
	}
}

/**
 * Hits that warrant an auto-issue (#4957).
 * - Canary fingerprint always alerts.
 * - Other product fingerprints at ALERT_SCORE+ alert.
 * - Pure personal forks (fork reason only, no fingerprint) stay silent for humans.
 */
function alertCandidates(data) {
	const ranked = (data && data.ranked) || [];
	const fpHits = (data && data.fingerprintHits) || [];
	const canaryRepos = new Set(
		fpHits.filter((h) => h && h.id === 'blindar-canary' && h.repo).map((h) => String(h.repo).toLowerCase())
	);
	const productRepos = new Set(
		fpHits
			.filter((h) => h && h.id && h.id !== 'blindar-canary' && h.id !== 'repo-name' && h.repo)
			.map((h) => String(h.repo).toLowerCase())
	);
	return ranked.filter((h) => {
		const name = (h.repo && h.repo.full_name) || '';
		if (!name || isOurs(name)) return false;
		const key = name.toLowerCase();
		if (canaryRepos.has(key)) return true;
		const reasons = h.reasons || [];
		if (reasons.includes('fingerprint') && productRepos.has(key) && h.score >= ALERT_SCORE) return true;
		if (h.score >= 90 && reasons.includes('fingerprint')) return true;
		return false;
	});
}

function alertIssueBody(hit, date) {
	const name = hit.repo.full_name;
	const url = hit.repo.html_url || 'https://github.com/' + name;
	const reasons = (hit.reasons || []).join(', ');
	const detail = (hit.details || []).slice(0, 5).join('; ');
	return [
		`Blindar clone scout auto-alert for \`${name}\` (${date}).`,
		'',
		`- Repo: ${url}`,
		`- Score: ${hit.score}`,
		`- Reasons: ${reasons}`,
		`- Detail: ${detail || '_n/a_'}`,
		'',
		'Parent: #4903 / #4957. Human gate: confirm commercial clone vs empty CV fork, then ticket or close.',
		'',
		'_Opened by `scripts/repo-clone-scout.js --alert`. Not legal advice._',
	].join('\n');
}

function findOpenAlertIssue(repoName) {
	const q = `repo:${OUR_REPO} is:issue is:open in:title Blindar clone alert ${repoName}`;
	try {
		const data = ghJson([`-X`, `GET`, `search/issues?q=${encodeURIComponent(q)}&per_page=5`]);
		const items = (data && data.items) || [];
		const needle = repoName.toLowerCase();
		return (
			items.find((it) =>
				String(it.title || '')
					.toLowerCase()
					.includes(needle)
			) || null
		);
	} catch (_) {
		return null;
	}
}

function openAlertIssue(hit, date) {
	const name = hit.repo.full_name;
	const existing = findOpenAlertIssue(name);
	if (existing) {
		return { created: false, number: existing.number, url: existing.html_url, repo: name };
	}
	const payload = JSON.stringify({
		title: `Blindar clone alert: ${name}`,
		body: alertIssueBody(hit, date),
		labels: ['kind:request', 'area:ops'],
	});
	const r = spawnSync('gh', ['api', '-X', 'POST', `repos/${OUR_REPO}/issues`, '--input', '-'], {
		encoding: 'utf8',
		maxBuffer: 8 * 1024 * 1024,
		input: payload,
	});
	if (r.status !== 0) {
		const err = (r.stderr || r.stdout || '').trim() || `gh api failed (${r.status})`;
		throw new Error(err);
	}
	const created = JSON.parse((r.stdout || '').trim() || '{}');
	return {
		created: true,
		number: created && created.number,
		url: created && created.html_url,
		repo: name,
	};
}

function notifyAlerts(data, opts) {
	const alerts = alertCandidates(data);
	data.alerts = alerts;
	if (!opts.alert || opts.dryRun || !alerts.length) {
		return { alerts, opened: [] };
	}
	const opened = [];
	for (const hit of alerts) {
		try {
			opened.push(openAlertIssue(hit, data.at));
		} catch (e) {
			opened.push({
				created: false,
				error: String(e.message || e),
				repo: hit.repo.full_name,
			});
		}
	}
	return { alerts, opened };
}

async function main(argv) {
	const opts = parseArgs(argv);
	if (opts.help) {
		process.stdout.write(
			'Usage: node scripts/repo-clone-scout.js [--dry-run] [--date YYYY-MM-DD] [--json] [--alert]\n'
		);
		return 0;
	}

	const data = collect(opts);
	const notify = notifyAlerts(data, opts);
	const md = reportMarkdown(data);

	if (opts.json) {
		process.stdout.write(
			JSON.stringify(
				{
					forks: data.forks.length,
					hits: data.ranked.length,
					alerts: notify.alerts.length,
					opened: notify.opened,
					ranked: data.ranked,
				},
				null,
				2
			) + '\n'
		);
	} else {
		process.stdout.write(md + '\n');
		if (notify.alerts.length) {
			process.stdout.write(`## Alerts (${notify.alerts.length})\n\n`);
			for (const h of notify.alerts) {
				process.stdout.write(`- score ${h.score}: ${h.repo.full_name} (${(h.reasons || []).join(', ')})\n`);
			}
			process.stdout.write('\n');
		}
		if (notify.opened.length) {
			process.stdout.write('## Issues\n\n');
			for (const o of notify.opened) {
				if (o.error) process.stdout.write(`- ${o.repo}: error ${o.error}\n`);
				else if (o.created) process.stdout.write(`- opened #${o.number}: ${o.url}\n`);
				else process.stdout.write(`- existing #${o.number}: ${o.url}\n`);
			}
			process.stdout.write('\n');
		}
	}

	if (!opts.dryRun) {
		fs.mkdirSync(OUT_DIR, { recursive: true });
		const out = path.join(OUT_DIR, data.at + '.md');
		fs.writeFileSync(out, md);
		await learn(data);
	}
	return 0;
}

module.exports = {
	OUR_REPO,
	FINGERPRINTS,
	ALERT_SCORE,
	parseArgs,
	normalizeRepo,
	scoreHit,
	isOurs,
	reportMarkdown,
	collect,
	alertCandidates,
	alertIssueBody,
	notifyAlerts,
};

if (require.main === module) {
	main(process.argv).then(
		(code) => process.exit(code || 0),
		(err) => {
			console.error(err && err.stack ? err.stack : err);
			process.exit(1);
		}
	);
}
