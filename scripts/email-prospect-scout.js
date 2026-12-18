#!/usr/bin/env node
'use strict';
/*
 * Email-prospect scout (#5391): turns Carlos's personal Gmail (Chrome cookie session) into
 * agency/nearshore prospect candidates — companies that should care about improving their own
 * site and their clients' sites.
 *
 *   node scripts/email-prospect-scout.js ingest     refresh cookie jar + Gmail SPA bootstrap
 *   node scripts/email-prospect-scout.js labels     extract user labels from cached bootstrap
 *   node scripts/email-prospect-scout.js score      apply ICP filters → FINDINGS.json
 *   node scripts/email-prospect-scout.js run        ingest + labels + score + report markdown
 *   node scripts/email-prospect-scout.js status     print last FINDINGS summary
 *   node scripts/email-prospect-scout.js monitor    Instantly EP5391 → Jarvis Learn + Console
 *
 * Harvest is human-gated (nothing emailed from this CLI). Wave sends go through Instantly;
 * monitor polls those campaigns and syncs scout-learn-email-prospect. Cache:
 * ~/.cache/qalab-email-prospect-scout/ (gitignored).
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const CACHE = path.join(os.homedir(), '.cache/qalab-email-prospect-scout');
const COOKIE_TXT = path.join(os.homedir(), '.cache/qalab-gmail-cookies.txt');
const UA =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const EXCLUDE_LABEL =
	/^(Notes|\[Imap\]|Deleted|Junk|Spam|Trash|Drafts|Sent|Inbox|Starred|Important|Personal|Receipts|Work|Empleos|Facebook|Google Alerts|Boxbe|Correo electrónico|Elementos |Track:|Logs Smart|fake_|Movistar|McAfee|NASA|ZipRecruiter|medios|personales|conferencia|LinkedIn|✔)/i;

const LABEL_DOMAIN = {
	Advantech: ['advantech.com'],
	Bancolombia: ['bancolombia.com'],
	Cerberus: ['cerberusftp.com'],
	chinavasion: ['chinavasion.com'],
	'123EDI': ['123edi.com'],
	GeniusSports: ['geniussports.com'],
	Globant: ['globant.com'],
	'Prodigious / Razorfish': ['prodigious.com', 'razorfish.com'],
	'Rockstar Coders': ['rockstarcoders.com', 'engineeraccess.com'],
	Zagalabs: ['zaga.co'],
	'Smart Training': [],
	maatG: [],
};

const TIER_A = new Set(['Prodigious / Razorfish', 'Zagalabs', 'Rockstar Coders']);
const TIER_C = new Set([
	'Advantech',
	'Bancolombia',
	'Cerberus',
	'chinavasion',
	'123EDI',
	'GeniusSports',
	'Globant',
	'Smart Training',
	'maatG',
]);

function ensureCache() {
	fs.mkdirSync(CACHE, { recursive: true });
}

function refreshCookies() {
	const script = `
import browser_cookie3
out = ${JSON.stringify(COOKIE_TXT)}
seen=set(); cookies=[]
for domain in ['.google.com','mail.google.com','contacts.google.com','accounts.google.com','.google.com.co']:
    try:
        cj=browser_cookie3.chrome(domain_name=domain)
    except Exception:
        continue
    for c in cj:
        key=(c.domain,c.name,c.path)
        if key in seen: continue
        seen.add(key); cookies.append(c)
lines=['# Netscape HTTP Cookie File']
for c in cookies:
    domain=c.domain
    flag='TRUE' if domain.startswith('.') else 'FALSE'
    secure='TRUE' if c.secure else 'FALSE'
    expires=int(c.expires or 0)
    lines.append(f"{domain}\\t{flag}\\t{c.path or '/'}\\t{secure}\\t{expires}\\t{c.name}\\t{c.value}")
open(out,'w').write('\\n'.join(lines)+'\\n')
print(len(cookies))
`;
	const r = spawnSync('python3', ['-c', script], { encoding: 'utf8' });
	if (r.status !== 0) throw new Error(r.stderr || r.stdout || 'cookie refresh failed');
	return Number(r.stdout.trim()) || 0;
}

function curl(url, outFile) {
	const r = spawnSync(
		'curl',
		['-sL', '-o', outFile, '-w', '%{http_code}', '-b', COOKIE_TXT, '-c', COOKIE_TXT, '-H', `User-Agent: ${UA}`, url],
		{ encoding: 'utf8' }
	);
	return { code: r.stdout.trim(), file: outFile };
}

function ingest() {
	ensureCache();
	const n = refreshCookies();
	const home = path.join(CACHE, 'gmail-home.html');
	const atom = path.join(CACHE, 'gmail-atom.xml');
	const c1 = curl('https://mail.google.com/mail/u/0/#inbox', home);
	const c2 = curl('https://mail.google.com/mail/u/0/feed/atom', atom);
	const meta = { cookies: n, gmail: c1.code, atom: c2.code, at: new Date().toISOString() };
	fs.writeFileSync(path.join(CACHE, 'ingest-meta.json'), JSON.stringify(meta, null, 2));
	return meta;
}

function labelsFromHtml(raw) {
	const labs = [];
	const seen = new Set();
	const re = /\[\[\\?"(\^x_\d+)\\?"\s*,\s*\\?"([^\\"]+)\\?"/g;
	let m;
	while ((m = re.exec(raw))) {
		const name = m[2];
		if (seen.has(name)) continue;
		seen.add(name);
		labs.push({ id: m[1], name });
	}
	return labs;
}

function labels() {
	ensureCache();
	const home = path.join(CACHE, 'gmail-home.html');
	if (!fs.existsSync(home)) ingest();
	const raw = fs.readFileSync(home, 'utf8');
	const all = labelsFromHtml(raw);
	const prospect = all.filter((L) => !EXCLUDE_LABEL.test(L.name.split('/')[0].trim()));
	const out = { all, prospect, at: new Date().toISOString() };
	fs.writeFileSync(path.join(CACHE, 'user_labels.json'), JSON.stringify(out, null, 2));
	return out;
}

function score() {
	ensureCache();
	// Prefer hand-built FINDINGS from bulk harvest + Tier A/B packs when present.
	const bulkFindings = path.join(CACHE, 'bulk', 'FINDINGS.json');
	const rootFindings = path.join(CACHE, 'FINDINGS.json');
	for (const p of [bulkFindings, rootFindings]) {
		if (fs.existsSync(p)) {
			try {
				const existing = JSON.parse(fs.readFileSync(p, 'utf8'));
				if (existing && existing.tierA && existing.email_budget) {
					console.log('using existing FINDINGS from', p);
					return existing;
				}
			} catch (_) {}
		}
	}
	const { prospect } = labels();
	const tierA = [];
	const tierC = [];
	const other = [];
	for (const L of prospect) {
		const domains = LABEL_DOMAIN[L.name] || [];
		const row = {
			label: L.name,
			domains,
			in_outreach_csvs: false,
			sequence: 'C',
			sender_hint: 'carlos@qalabreview.com',
			signature: 'Carlos Muñoz · QA-lab URL Review',
		};
		if (TIER_A.has(L.name)) {
			row.score = L.name.startsWith('Prodigious') ? 9 : L.name === 'Zagalabs' ? 8 : 7;
			row.tier = 'A';
			tierA.push(row);
		} else if (TIER_C.has(L.name)) {
			row.score = 1;
			row.tier = 'C';
			tierC.push(row);
		} else {
			row.tier = '?';
			other.push(row);
		}
	}
	const findings = {
		source: 'personal_gmail_chrome_cookies',
		ticket: 5391,
		at: new Date().toISOString(),
		sender: 'qalabreview.com',
		signature: 'Carlos Muñoz · QA-lab URL Review',
		exclude: ['solvd.com'],
		filters: {
			keep: 'agency/nearshore shipping client sites; warm label; active ~2y; site+clients',
			drop: 'banks/jobs/hardware/EDI; own brands; cold-sell to QA vendors; Solvd',
		},
		email_budget: {
			wave1_first_touches: tierA.length,
			full_sequence_C_if_no_reply: tierA.length * 4,
			note: 'Sequence C = C1–C4; stop on reply. Human gate before Instantly.',
		},
		tierA,
		tierC,
		other,
	};
	fs.writeFileSync(path.join(CACHE, 'FINDINGS.json'), JSON.stringify(findings, null, 2));
	const md = [
		'# Email-prospect scout',
		'',
		`At: ${findings.at}`,
		'',
		`Wave-1 first touches: **${findings.email_budget.wave1_first_touches}**`,
		`Full sequence C (no replies): **${findings.email_budget.full_sequence_C_if_no_reply}**`,
		'',
		'Sender: carlos@qalabreview.com / Carlos Muñoz · QA-lab URL Review',
		'',
		'## Tier A',
		...tierA.map((r) => `- ${r.label} (${(r.domains || []).join(', ') || 'domain TBD'}) score ${r.score}`),
		'',
		'## Tier C (park)',
		...tierC.map((r) => `- ${r.label}`),
		'',
	].join('\n');
	fs.writeFileSync(path.join(CACHE, 'FINDINGS.md'), md);
	return findings;
}

function status() {
	const p = path.join(CACHE, 'FINDINGS.json');
	if (!fs.existsSync(p)) {
		console.log('no FINDINGS yet; run: node scripts/email-prospect-scout.js run');
		return null;
	}
	const f = JSON.parse(fs.readFileSync(p, 'utf8'));
	console.log(
		JSON.stringify(
			{
				at: f.at,
				wave1: f.email_budget && f.email_budget.wave1_first_touches,
				full_C: f.email_budget && f.email_budget.full_sequence_C_if_no_reply,
				tierA: (f.tierA || []).map((r) => r.label),
			},
			null,
			2
		)
	);
	return f;
}

function run() {
	const meta = ingest();
	const findings = score();
	console.log(
		JSON.stringify({ ingest: meta, wave1: findings.email_budget.wave1_first_touches, tierA: findings.tierA }, null, 2)
	);
	return findings;
}

function monitor() {
	const script = path.join(__dirname, 'email-prospect-scout', 'monitor.js');
	const r = spawnSync(process.execPath, [script].concat(process.argv.slice(3)), {
		stdio: 'inherit',
		env: process.env,
	});
	if (r.status) process.exit(r.status);
}

const cmd = process.argv[2] || 'status';
const map = { ingest, labels, score, run, status, monitor };
if (!map[cmd]) {
	console.error('Usage: node scripts/email-prospect-scout.js <ingest|labels|score|run|status|monitor>');
	process.exit(1);
}
map[cmd]();
