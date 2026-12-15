#!/usr/bin/env node
/* Outreach prospects for the nightly sweep (#1280): Firestore url_review_sweep/outreach { hosts: [{ host, cc, sector }] }.
     node scripts/sweep-outreach.js add prospects.csv [--dry]   # CSV with host (or url), cc and segment/sector columns
     node scripts/sweep-outreach.js status                      # how many are queued, reviewed, and tonight's share
     node scripts/sweep-outreach.js refill --dir <outreach> [--n 400] [--dry]
       # Balanced ICP refill from prospects/seeds + universities-seed (university/tvet/agency), weighted to LATAM/EU
       # like outreach-weekly SLOTS — not a company dump (#5293).
   The sweep reviews the list in order before the country lap, up to OUTREACH_PER_DAY a night, and keeps a cursor,
   so hosts are only ever appended; a host already on the list is skipped. Only hosts, countries and sectors are
   stored, never a name or an email. Uses the signed-in gcloud account, or GOOGLE_APPLICATION_CREDENTIALS in the
   outreach Action (#1980). */
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { execSync } = require('child_process');
const sweep = require('../functions/url-review-sweep');

const PROJECT = process.env.GCLOUD_PROJECT || 'carlosm-interactive-cv';
const FN = path.join(__dirname, '..', 'functions');
// Same country mix as scripts/outreach-weekly.js — Colombia-heavy LATAM + rotating Anglophone/EU.
const SLOTS = ['co', 'co', 'co', 'mx', 'pe', 'cl', 'ar', 'br', 'es'];
const ROTATE = ['pt', 'us', 'gb', 'ie', 'au', 'ec'];
const SEGMENTS = ['agency', 'tvet', 'university'];
const DEFAULT_REFILL = 400;

function parseCsv(text) {
	const rows = [];
	let row = [];
	let cell = '';
	let quoted = false;
	for (let i = 0; i < text.length; i += 1) {
		const ch = text[i];
		if (quoted) {
			if (ch === '"' && text[i + 1] === '"') {
				cell += '"';
				i += 1;
			} else if (ch === '"') quoted = false;
			else cell += ch;
		} else if (ch === '"') quoted = true;
		else if (ch === ',') {
			row.push(cell);
			cell = '';
		} else if (ch === '\n' || ch === '\r') {
			if (ch === '\r' && text[i + 1] === '\n') i += 1;
			row.push(cell);
			rows.push(row);
			row = [];
			cell = '';
		} else cell += ch;
	}
	if (cell || row.length) {
		row.push(cell);
		rows.push(row);
	}
	return rows.filter((r) => r.some((c) => c.trim()));
}

// A CSV row as { host, cc, sector }, or a reason it was left out.
function prospectOf(row) {
	const raw = String(row.host || row.url || '')
		.trim()
		.toLowerCase();
	const host = sweep.hostOf(/^https?:\/\//.test(raw) ? raw.replace(/^http:/, 'https:') : 'https://' + raw);
	const cc = String(row.cc || '')
		.trim()
		.toLowerCase();
	if (!host || !host.includes('.')) return { skip: 'no host' };
	if (sweep.BLOCKED.test(host) || sweep.RESERVED.test(host)) return { skip: 'blocked' };
	if (!/^[a-z]{2}$/.test(cc)) return { skip: 'no two-letter cc' };
	return {
		host,
		cc,
		sector: String(row.sector || row.segment || '')
			.trim()
			.toLowerCase()
			.slice(0, 40),
	};
}

function readProspects(file) {
	const [head, ...rows] = parseCsv(fs.readFileSync(file, 'utf8'));
	const keys = head.map((k) => k.trim().toLowerCase());
	return rows.map((cells) => prospectOf(Object.fromEntries(keys.map((k, i) => [k, cells[i] || '']))));
}

function db() {
	const fnRequire = Module.createRequire(path.join(FN, 'index.js'));
	const { Firestore } = fnRequire('@google-cloud/firestore');
	if (process.env.GOOGLE_APPLICATION_CREDENTIALS) return new Firestore({ projectId: PROJECT });
	const { OAuth2Client } = fnRequire('google-auth-library');
	const fresh = () => ({
		access_token: execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim(),
		expiry_date: Date.now() + 45 * 60000,
	});
	const authClient = new OAuth2Client({ quotaProjectId: PROJECT });
	authClient.refreshHandler = async () => fresh();
	authClient.setCredentials(fresh());
	return new Firestore({ projectId: PROJECT, authClient });
}

function arg(argv, name) {
	const i = argv.indexOf(name);
	return i >= 0 ? argv[i + 1] : '';
}

function bare(host) {
	return String(host || '')
		.trim()
		.toLowerCase()
		.replace(/^https?:\/\//, '')
		.replace(/^www\./, '')
		.replace(/\/.*$/, '');
}

function loadSeedRows(dir, rel, segment) {
	const file = path.join(dir, rel);
	if (!fs.existsSync(file)) return [];
	const [head, ...rows] = parseCsv(fs.readFileSync(file, 'utf8'));
	const keys = head.map((k) => k.trim().toLowerCase());
	return rows
		.map((cells) => Object.fromEntries(keys.map((k, i) => [k, cells[i] || ''])))
		.map((r) => {
			const host = bare(r.host || r.url);
			const cc = String(r.cc || '')
				.trim()
				.toLowerCase();
			const sector = String(r.segment || r.sector || segment || '')
				.trim()
				.toLowerCase()
				.slice(0, 40);
			if (!host || !host.includes('.') || !/^[a-z]{2}$/.test(cc)) return null;
			if (sweep.BLOCKED.test(host) || sweep.RESERVED.test(host)) return null;
			return { host, cc, sector: sector || segment };
		})
		.filter(Boolean);
}

/** Round-robin country slots → unused seed hosts, agency/tvet first then universities. */
function buildRefill(dir, known, n) {
	const day = Math.floor(Date.now() / 86400000);
	const countries = [...SLOTS, ROTATE[day % ROTATE.length]];
	const pools = {
		agency: loadSeedRows(dir, 'prospects/seeds/agency.csv', 'agency'),
		tvet: loadSeedRows(dir, 'prospects/seeds/tvet.csv', 'tvet'),
		university: loadSeedRows(dir, 'prospects/universities-seed.csv', 'university'),
	};
	const bySegCc = {};
	for (const seg of SEGMENTS) {
		bySegCc[seg] = {};
		for (const row of pools[seg]) {
			if (known.has(row.host)) continue;
			(bySegCc[seg][row.cc] = bySegCc[seg][row.cc] || []).push(row);
		}
	}
	const picked = [];
	const used = new Set(known);
	const take = (seg, cc) => {
		const q = bySegCc[seg][cc];
		while (q && q.length) {
			const row = q.shift();
			if (used.has(row.host)) continue;
			used.add(row.host);
			return row;
		}
		return null;
	};
	for (let i = 0; i < n; i += 1) {
		const cc = countries[i % countries.length];
		let row = take('agency', cc) || take('tvet', cc) || take('university', cc);
		if (!row) {
			for (const seg of SEGMENTS) {
				for (const alt of countries) {
					row = take(seg, alt);
					if (row) break;
				}
				if (row) break;
			}
		}
		if (!row) break;
		picked.push(row);
	}
	return picked;
}

function writeRefillCsv(dir, rows) {
	const day = new Date().toISOString().slice(0, 10);
	const rel = path.join('prospects', 'refill-' + day + '-balanced-sweep.csv');
	const file = path.join(dir, rel);
	const body =
		'host,cc,segment\n' +
		rows
			.map((r) =>
				[r.host, r.cc, r.sector].map((c) => (/[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c)).join(',')
			)
			.join('\n') +
		'\n';
	fs.writeFileSync(file, body);
	return file;
}

function tally(map, key) {
	map[key] = (map[key] || 0) + 1;
}

function summarize(rows) {
	const bySeg = {};
	const byCc = {};
	rows.forEach((r) => {
		tally(bySeg, r.sector || r.segment || '');
		tally(byCc, r.cc);
	});
	const fmt = (m) =>
		Object.keys(m)
			.sort((a, b) => m[b] - m[a] || a.localeCompare(b))
			.map((k) => m[k] + ' ' + (k || '∅'))
			.join(', ');
	return { bySeg: fmt(bySeg), byCc: fmt(byCc) };
}

async function addFile(file, dry, opts = {}) {
	const read = readProspects(file);
	const skipped = read.filter((p) => p.skip);
	const store = db();
	const ref = store.collection('url_review_sweep').doc('outreach');
	const stateRef = store.collection('url_review_sweep').doc('state');
	const added = await store.runTransaction(async (tx) => {
		const laneRef = store.collection('url_review_sweep').doc('lane');
		const [listSnap, stateSnap, laneSnap] = await Promise.all([tx.get(ref), tx.get(stateRef), tx.get(laneRef)]);
		const hosts = (listSnap.data() || {}).hosts || [];
		const known = new Set(hosts.map((h) => h.host));
		const fresh = read.filter((p) => !p.skip && !known.has(p.host) && known.add(p.host));
		if (!dry && fresh.length) {
			let next = hosts.concat(fresh);
			// Put the new batch at the head of "waiting" so tonight's sweep hits ICP mix before older dumps.
			if (opts.front) {
				const at = Math.min(
					Number(sweep.outreachView(stateSnap.data(), laneSnap.data()).outreachAt) || 0,
					hosts.length
				);
				next = hosts.slice(0, at).concat(fresh, hosts.slice(at));
			}
			tx.set(ref, { hosts: next, updated: new Date().toISOString() });
		}
		return fresh;
	});
	console.log(
		(dry ? 'Would add ' : 'Added ') +
			added.length +
			' hosts; ' +
			skipped.length +
			' rows left out' +
			(skipped.length ? ' (' + [...new Set(skipped.map((s) => s.skip))].join(', ') + ')' : '') +
			(opts.front && added.length && !dry ? ' (front of waiting queue)' : '')
	);
	if (added.length) {
		const s = summarize(added);
		console.log('segments: ' + s.bySeg);
		console.log('countries: ' + s.byCc);
	}
	return added;
}

async function main() {
	const argv = process.argv.slice(2);
	const [cmd, file] = argv;
	if (cmd === 'add' && file) {
		await addFile(file, argv.includes('--dry'));
		return;
	}
	if (cmd === 'refill') {
		const dir = path.resolve(arg(argv, '--dir') || '');
		if (!dir || !fs.existsSync(path.join(dir, 'prospects'))) {
			console.error('refill needs --dir <outreach folder> with a prospects/ subfolder');
			process.exit(2);
		}
		const n = Math.max(1, Math.min(2000, Number(arg(argv, '--n')) || DEFAULT_REFILL));
		const dry = argv.includes('--dry');
		const store = db();
		const hosts = ((await store.collection('url_review_sweep').doc('outreach').get()).data() || {}).hosts || [];
		const known = new Set(hosts.map((h) => h.host));
		const picked = buildRefill(dir, known, n);
		if (!picked.length) {
			console.log('No unused seed hosts left for the preferred country mix.');
			return;
		}
		const out = writeRefillCsv(dir, picked);
		console.log('Wrote ' + picked.length + ' hosts to ' + out);
		const plan = summarize(picked);
		console.log('plan segments: ' + plan.bySeg);
		console.log('plan countries: ' + plan.byCc);
		await addFile(out, dry, { front: true });
		return;
	}
	if (cmd === 'status') {
		const store = db();
		const [list, state, lane] = await Promise.all(
			['outreach', 'state', 'lane'].map((id) => store.collection('url_review_sweep').doc(id).get())
		);
		const hosts = (list.data() || {}).hosts || [];
		const s = sweep.outreachView(state.data(), lane.data());
		const day = new Date().toISOString().slice(0, 10);
		const at = Math.min(Number(s.outreachAt) || 0, hosts.length);
		const waiting = hosts.slice(at);
		console.log(
			hosts.length +
				' on the list, ' +
				at +
				' taken by the outreach lane, ' +
				waiting.length +
				' waiting; ' +
				(((s.days || {})[day] || {}).outreach || 0) +
				' of ' +
				sweep.OUTREACH_PER_DAY +
				' reviewed today (' +
				day +
				')'
		);
		if (waiting.length) {
			const mix = summarize(waiting.map((h) => ({ sector: h.sector, cc: h.cc })));
			console.log('waiting segments: ' + mix.bySeg);
			console.log('waiting countries: ' + (mix.byCc.split(', ').slice(0, 12).join(', ') || mix.byCc));
		}
		return;
	}
	console.error(
		'usage: node scripts/sweep-outreach.js add <file.csv> [--dry] | status | refill --dir <outreach> [--n 400] [--dry]'
	);
	process.exit(2);
}

if (require.main === module)
	main().catch((error) => {
		console.error(error.message || error);
		process.exit(1);
	});

module.exports = { parseCsv, prospectOf, db, buildRefill, summarize, bare };
