#!/usr/bin/env node
'use strict';
/*
 * Cookie-session harvest for #5391 → ~/.cache/qalab-email-prospect-scout/bulk/
 * Tries People + Gmail REST (often 400 without OAuth), then Atom + basic HTML + Contacts.
 * Outreach identity (for later send): qalabreview.com / Carlos Muñoz · QA-lab URL Review
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const https = require('https');
const http = require('http');
const { URL } = require('url');

const OUT = path.join(os.homedir(), '.cache/qalab-email-prospect-scout/bulk');
const COOKIE_PY = `
import browser_cookie3, json, sys
out = {}
for domain in ['.google.com', 'mail.google.com', 'contacts.google.com', 'people.googleapis.com', 'gmail.googleapis.com', 'takeout.google.com']:
    try:
        cj = browser_cookie3.chrome(domain_name=domain)
        for c in cj:
            out[c.name] = c.value
    except Exception as e:
        sys.stderr.write(str(e)+'\\n')
print(json.dumps(out))
`;

const FREE = /@(gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|icloud|me|mac|aol|protonmail|proton|pm\.me)\./i;
const NOISE =
	/(google\.com|googleapis|gstatic|github\.com|sentry\.|linkedin|facebook|twitter|amazon\.|apple\.com|microsoft|slack\.com|zoom\.us|notion\.|figma\.|stripe\.|paypal|dropbox|beehiiv|mailchimp|sendgrid|amazonaws|cloudflare|unsubscribe|noreply|no-reply|googlegroups|w3\.org|schema\.org|example\.com)/i;

function ensureOut() {
	fs.mkdirSync(OUT, { recursive: true });
}

function loadCookies() {
	const r = spawnSync('python3', ['-c', COOKIE_PY], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
	if (r.status !== 0) throw new Error(r.stderr || 'cookie extract failed');
	const jar = JSON.parse(r.stdout);
	const cookieHeader = Object.entries(jar)
		.map(([k, v]) => `${k}=${v}`)
		.join('; ');
	return { jar, cookieHeader };
}

function sapisidhash(sapisid, origin = 'https://mail.google.com') {
	const ts = Math.floor(Date.now() / 1000);
	const dig = crypto.createHash('sha1').update(`${ts} ${sapisid} ${origin}`).digest('hex');
	return `SAPISIDHASH ${ts}_${dig}`;
}

function fetchUrl(url, { cookieHeader, headers = {}, method = 'GET', body = null } = {}) {
	return new Promise((resolve, reject) => {
		const u = new URL(url);
		const lib = u.protocol === 'http:' ? http : https;
		const req = lib.request(
			{
				hostname: u.hostname,
				path: u.pathname + u.search,
				method,
				headers: {
					Cookie: cookieHeader,
					'User-Agent':
						'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
					Accept: '*/*',
					...headers,
				},
			},
			(res) => {
				const chunks = [];
				res.on('data', (c) => chunks.push(c));
				res.on('end', () => {
					const buf = Buffer.concat(chunks);
					resolve({ status: res.statusCode, headers: res.headers, body: buf });
				});
			}
		);
		req.on('error', reject);
		if (body) req.write(body);
		req.end();
	});
}

function addEmails(text, emails, domains) {
	if (!text) return;
	const found = String(text).match(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g) || [];
	for (let e of found) {
		e = e.toLowerCase().replace(/\.$/, '');
		if (e.includes('...') || e.length > 80) continue;
		emails.set(e, (emails.get(e) || 0) + 1);
		if (FREE.test(e)) continue;
		const d = e.split('@')[1];
		if (!d || NOISE.test(d)) continue;
		domains.set(d, (domains.get(d) || 0) + 1);
	}
}

async function tryPeople(jar, cookieHeader, emails, domains, meta) {
	const sapisid = jar.SAPISID || jar.__Secure_1PSID || jar.HSID;
	const auth = sapisid ? sapisidhash(jar.SAPISID || jar.__Secure_3PSID || '', 'https://contacts.google.com') : '';
	const url =
		'https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses,organizations&pageSize=1000';
	const res = await fetchUrl(url, {
		cookieHeader,
		headers: {
			Authorization: auth,
			Origin: 'https://contacts.google.com',
			Referer: 'https://contacts.google.com/',
			'X-Goog-AuthUser': '0',
		},
	});
	fs.writeFileSync(path.join(OUT, 'people-raw.bin'), res.body);
	meta.people_status = res.status;
	try {
		const j = JSON.parse(res.body.toString('utf8'));
		if (j.error) {
			meta.people_error = j.error.message || j.error;
			return;
		}
		const conns = j.connections || [];
		meta.people_count = conns.length;
		for (const p of conns) {
			for (const em of p.emailAddresses || []) addEmails(em.value, emails, domains);
		}
		fs.writeFileSync(path.join(OUT, 'people-all.json'), JSON.stringify(j, null, 2));
	} catch (e) {
		meta.people_parse = String(e.message || e);
	}
}

async function tryGmail(jar, cookieHeader, emails, domains, meta) {
	const auth = sapisidhash(jar.SAPISID || '', 'https://mail.google.com');
	const queries = ['in:anywhere', 'in:sent', 'in:inbox', 'newer_than:2y'];
	const allIds = new Set();
	meta.gmail = [];
	for (const q of queries) {
		const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=500&q=${encodeURIComponent(q)}`;
		const res = await fetchUrl(url, {
			cookieHeader,
			headers: {
				Authorization: auth,
				Origin: 'https://mail.google.com',
				Referer: 'https://mail.google.com/',
				'X-Goog-AuthUser': '0',
			},
		});
		const text = res.body.toString('utf8');
		meta.gmail.push({ q, status: res.status, bytes: res.body.length });
		fs.writeFileSync(path.join(OUT, `gmail-${q.replace(/[^a-z0-9]+/gi, '_')}.json`), text.slice(0, 500000));
		try {
			const j = JSON.parse(text);
			for (const m of j.messages || []) allIds.add(m.id);
			if (j.error) meta.gmail_last_error = j.error.message;
		} catch (_) {}
	}
	meta.gmail_ids = allIds.size;
	fs.writeFileSync(path.join(OUT, 'gmail-msg-ids.json'), JSON.stringify([...allIds], null, 2));
}

async function harvestAtom(cookieHeader, emails, domains, meta) {
	const labels = [
		'',
		'in%3Asent',
		'in%3Ainbox',
		'in%3Aanywhere',
		'newer_than%3A1y',
		'newer_than%3A2y',
		'newer_than%3A5y',
		'has%3Aattachment',
		'is%3Astarred',
		'category%3Aprimary',
		'category%3Aupdates',
		'label%3AAdvantech',
		'label%3AGlobant',
		'label%3AGeniusSports',
		'label%3Ajobs',
		'label%3Awork',
		'label%3Aclients',
		'label%3Arecruiters',
	];
	// also pull guessed labels from prior cache
	try {
		const ul = JSON.parse(
			fs.readFileSync(path.join(os.homedir(), '.cache/qalab-email-prospect-scout/user_labels.json'), 'utf8')
		);
		for (const L of ul.labels || ul || []) {
			const name = typeof L === 'string' ? L : L.name;
			if (name) labels.push('label%3A' + encodeURIComponent(name).replace(/%/g, '%25'));
		}
	} catch (_) {}
	meta.atom = { feeds: 0, ok: 0 };
	const seen = new Set();
	for (const q of labels) {
		for (let start = 1; start <= 401; start += 50) {
			const pathQ = q ? `/mail/feed/atom/${q}?n=50&start=${start}` : `/mail/feed/atom?n=50&start=${start}`;
			const url = `https://mail.google.com${pathQ}`;
			const key = url;
			if (seen.has(key)) continue;
			seen.add(key);
			meta.atom.feeds++;
			const res = await fetchUrl(url, {
				cookieHeader,
				headers: { Accept: 'application/atom+xml,text/xml,*/*' },
			});
			const text = res.body.toString('utf8');
			if (res.status !== 200 || !text.includes('<feed')) break;
			meta.atom.ok++;
			addEmails(text, emails, domains);
			const entries = (text.match(/<entry>/g) || []).length;
			fs.writeFileSync(path.join(OUT, `atom-${meta.atom.ok}.xml`), text);
			if (entries < 50) break;
		}
	}
}

async function harvestBasicHtml(cookieHeader, emails, domains, meta) {
	meta.basic = { pages: 0 };
	// Gmail basic HTML search — paginate by starting message
	const searches = ['', 'in:sent', 'in:anywhere', 'newer_than:2y', 'newer_than:5y'];
	for (const q of searches) {
		let s = '';
		for (let page = 0; page < 40; page++) {
			const qs = q ? `?s=q&q=${encodeURIComponent(q)}${s}` : s ? `?${s.replace(/^\?/, '')}` : '';
			const url = `https://mail.google.com/mail/u/0/h/${qs}`;
			const res = await fetchUrl(url, {
				cookieHeader,
				headers: { Accept: 'text/html' },
			});
			const text = res.body.toString('utf8');
			meta.basic.pages++;
			if (res.status !== 200 || (text.includes('Sign in') && text.includes('accounts.google'))) break;
			addEmails(text, emails, domains);
			fs.writeFileSync(
				path.join(OUT, `basic-${q.replace(/[^a-z0-9]+/gi, '_') || 'inbox'}-p${page}.html`),
				text.slice(0, 2_000_000)
			);
			const next = text.match(/href="([^"]*\bst=[^"]+)"/i) || text.match(/\?[^"]*st=\d+/);
			const older = text.match(/href="(\?[^"]*s=a[^"]*)"/i);
			if (older) {
				s = older[1];
				continue;
			}
			break;
		}
	}
}

async function harvestContacts(cookieHeader, emails, domains, meta) {
	const urls = [
		'https://contacts.google.com/',
		'https://contacts.google.com/u/0/preview/all',
		'https://mail.google.com/mail/u/0/#contacts',
		'https://www.google.com/contacts/u/0/?cplus=0#contacts/group/27/My%20Contacts',
	];
	meta.contacts = [];
	for (const url of urls) {
		const res = await fetchUrl(url, { cookieHeader, headers: { Accept: 'text/html' } });
		const text = res.body.toString('utf8');
		meta.contacts.push({ url, status: res.status, bytes: text.length });
		addEmails(text, emails, domains);
		const base = url.replace(/[^a-z0-9]+/gi, '_').slice(0, 40);
		fs.writeFileSync(path.join(OUT, `contacts-${base}.html`), text.slice(0, 2_000_000));
	}
	// export CSV endpoint (often needs OAuth; try anyway)
	const csvUrl = 'https://contacts.google.com/u/0/export/v1?account_id=0&format=CSV';
	const csv = await fetchUrl(csvUrl, { cookieHeader });
	fs.writeFileSync(path.join(OUT, 'contacts-export.bin'), csv.body);
	meta.contacts_csv_status = csv.status;
	addEmails(csv.body.toString('utf8'), emails, domains);
}

async function tryTakeoutMailPage(cookieHeader, meta) {
	const res = await fetchUrl('https://takeout.google.com/settings/takeout/downloads', {
		cookieHeader,
		headers: { Accept: 'text/html' },
	});
	fs.writeFileSync(path.join(OUT, 'takeout-downloads.html'), res.body);
	meta.takeout_downloads_status = res.status;
	const mail = await fetchUrl('https://takeout.google.com/?pli=1#create', {
		cookieHeader,
		headers: { Accept: 'text/html' },
	});
	fs.writeFileSync(path.join(OUT, 'takeout-create.html'), mail.body);
	meta.takeout_create_status = mail.status;
}

async function main() {
	ensureOut();
	const { jar, cookieHeader } = loadCookies();
	fs.writeFileSync(path.join(OUT, 'cookie-names.json'), JSON.stringify(Object.keys(jar).sort(), null, 2));
	const emails = new Map();
	const domains = new Map();
	const meta = {
		at: new Date().toISOString(),
		sender: 'qalabreview.com',
		signature: 'Carlos Muñoz · QA-lab URL Review',
		cookie_names: Object.keys(jar).length,
		has_SAPISID: Boolean(jar.SAPISID),
	};

	await tryPeople(jar, cookieHeader, emails, domains, meta);
	await tryGmail(jar, cookieHeader, emails, domains, meta);
	await harvestAtom(cookieHeader, emails, domains, meta);
	await harvestBasicHtml(cookieHeader, emails, domains, meta);
	await harvestContacts(cookieHeader, emails, domains, meta);
	await tryTakeoutMailPage(cookieHeader, meta);

	const domainRows = [...domains.entries()].sort((a, b) => b[1] - a[1]).map(([domain, n]) => ({ domain, n }));
	const emailRows = [...emails.entries()].sort((a, b) => b[1] - a[1]).map(([email, n]) => ({ email, n }));

	const funnel = {
		at: meta.at,
		unique_emails: emailRows.length,
		corp_domains: domainRows.length,
		people_count: meta.people_count || 0,
		gmail_ids: meta.gmail_ids || 0,
		atom_ok: meta.atom?.ok || 0,
		basic_pages: meta.basic?.pages || 0,
		sender: meta.sender,
		signature: meta.signature,
		note:
			meta.gmail_last_error || meta.people_error
				? 'REST People/Gmail may reject cookie auth; Atom/basic/contacts used. Multi-thousand domains need Mail Takeout mbox.'
				: 'harvest complete',
		api_errors: {
			people: meta.people_error || null,
			gmail: meta.gmail_last_error || null,
			people_status: meta.people_status,
		},
	};

	fs.writeFileSync(path.join(OUT, 'emails_all.json'), JSON.stringify(emailRows, null, 2));
	fs.writeFileSync(path.join(OUT, 'domains_corp.json'), JSON.stringify(domainRows, null, 2));
	fs.writeFileSync(path.join(OUT, 'FUNNEL.json'), JSON.stringify(funnel, null, 2));
	fs.writeFileSync(path.join(OUT, 'harvest-meta.json'), JSON.stringify(meta, null, 2));
	console.log(JSON.stringify(funnel, null, 2));
	console.log('TOP_DOMAINS', JSON.stringify(domainRows.slice(0, 25)));
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
