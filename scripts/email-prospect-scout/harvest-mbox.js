#!/usr/bin/env node
'use strict';
/*
 * Parse a Google Takeout Mail export (mbox or .zip containing mbox) into unique
 * company domains for the email-prospect scout (#5391).
 *
 *   node scripts/email-prospect-scout/harvest-mbox.js <takeout.zip|mail.mbox|dir>
 *
 * Writes ~/.cache/qalab-email-prospect-scout/bulk/mbox-domains.json + FUNNEL-mbox.json
 * Does not send mail. Outreach sender: qalabreview.com / Carlos Muñoz · QA-lab URL Review
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const zlib = require('zlib');

const OUT = path.join(os.homedir(), '.cache/qalab-email-prospect-scout/bulk');
const FREE = /@(gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|icloud|me|mac|aol|protonmail|proton|pm\.me)\./i;
const NOISE =
	/(google\.com|googleapis|gstatic|github\.com|sentry\.|linkedin|facebook|twitter|amazon|apple\.com|microsoft|slack|zoom|notion|figma|stripe|paypal|dropbox|beehiiv|mailchimp|sendgrid|amazonaws|cloudflare|unsubscribe|noreply|no-reply|googlegroups)/i;

function ensureOut() {
	fs.mkdirSync(OUT, { recursive: true });
}

function extractZip(zip, dest) {
	fs.mkdirSync(dest, { recursive: true });
	const r = spawnSync('unzip', ['-o', '-q', zip, '-d', dest], { encoding: 'utf8' });
	if (r.status !== 0) throw new Error(r.stderr || 'unzip failed');
}

function findMboxes(root) {
	const out = [];
	const walk = (d) => {
		for (const name of fs.readdirSync(d)) {
			const p = path.join(d, name);
			const st = fs.statSync(p);
			if (st.isDirectory()) walk(p);
			else if (/\.mbox$/i.test(name) || name === 'All mail Including Spam and Trash' || name.endsWith('.mbox.gz'))
				out.push(p);
		}
	};
	walk(root);
	return out;
}

function* linesOf(file) {
	const gz = /\.gz$/i.test(file);
	const fd = fs.openSync(file, 'r');
	let stream = fs.createReadStream(null, { fd, encoding: 'utf8' });
	if (gz) {
		// for simplicity gunzip to temp via spawn for .gz
	}
	let buf = '';
	// sync read in chunks
	const size = fs.fstatSync(fd).size;
	const chunk = Buffer.alloc(1024 * 1024);
	let pos = 0;
	while (pos < size) {
		const n = fs.readSync(fd, chunk, 0, chunk.length, pos);
		pos += n;
		buf += chunk.slice(0, n).toString('utf8');
		let idx;
		while ((idx = buf.indexOf('\n')) >= 0) {
			yield buf.slice(0, idx);
			buf = buf.slice(idx + 1);
		}
	}
	if (buf) yield buf;
	fs.closeSync(fd);
}

function harvestMbox(file, domains, emails, stats) {
	let inHeader = false;
	for (const line of linesOf(file)) {
		if (line.startsWith('From ')) {
			stats.messages++;
			inHeader = true;
			continue;
		}
		if (inHeader && line.trim() === '') {
			inHeader = false;
			continue;
		}
		if (!inHeader) continue;
		if (!/^(From|To|Cc|Bcc|Reply-To|Delivered-To|Sender|X-Original-From):/i.test(line)) continue;
		const found = line.match(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g) || [];
		for (let e of found) {
			e = e.toLowerCase();
			emails.set(e, (emails.get(e) || 0) + 1);
			if (FREE.test(e) || e.includes('...')) continue;
			const d = e.split('@')[1];
			if (!d || NOISE.test(d)) continue;
			domains.set(d, (domains.get(d) || 0) + 1);
		}
	}
}

function main() {
	const input = process.argv[2];
	if (!input) {
		console.error('Usage: node harvest-mbox.js <takeout.zip|dir|file.mbox>');
		process.exit(1);
	}
	ensureOut();
	let root = path.resolve(input);
	const tmp = path.join(OUT, 'mbox-extract');
	if (/\.zip$/i.test(root)) {
		if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
		console.log('unzip', root);
		extractZip(root, tmp);
		root = tmp;
	}
	const mboxes = fs.statSync(root).isFile() ? [root] : findMboxes(root);
	console.log(
		'mboxes',
		mboxes.length,
		mboxes.map((p) => path.basename(p))
	);
	const domains = new Map();
	const emails = new Map();
	const stats = { messages: 0 };
	for (const m of mboxes) {
		console.log('scan', m);
		harvestMbox(m, domains, emails, stats);
	}
	const domainRows = [...domains.entries()].sort((a, b) => b[1] - a[1]).map(([domain, n]) => ({ domain, n }));
	const funnel = {
		at: new Date().toISOString(),
		messages: stats.messages,
		unique_emails: emails.size,
		corp_domains: domainRows.length,
		sender: 'qalabreview.com',
		signature: 'Carlos Muñoz · QA-lab URL Review',
	};
	fs.writeFileSync(path.join(OUT, 'mbox-domains.json'), JSON.stringify(domainRows, null, 2));
	fs.writeFileSync(path.join(OUT, 'FUNNEL-mbox.json'), JSON.stringify(funnel, null, 2));
	console.log(JSON.stringify(funnel, null, 2));
	console.log('top', domainRows.slice(0, 20));
}

main();
