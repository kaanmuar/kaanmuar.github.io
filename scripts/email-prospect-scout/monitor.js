#!/usr/bin/env node
'use strict';
/*
 * Email-prospect Instantly monitor (#5391).
 * Polls EP5391 Sequence C campaigns, writes MONITOR.json, learns into Jarvis
 * (scout-learn-email-prospect + jarvis_log), and prints a one-line delta.
 *
 *   node scripts/email-prospect-scout/monitor.js
 *   node scripts/email-prospect-scout/monitor.js --quiet
 *   node scripts/email-prospect-scout.js monitor
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { execFileSync, execSync } = require('child_process');

const CACHE = path.join(os.homedir(), '.cache/qalab-email-prospect-scout');
const OUT = path.join(CACHE, 'bulk');
const MONITOR = path.join(OUT, 'MONITOR.json');
const FINAL = path.join(OUT, 'FINAL-REPORT.json');
const API = 'https://api.instantly.ai/api/v2';
const PROJECT = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || 'carlosm-interactive-cv';
const FN = path.join(__dirname, '..', '..', 'functions');
const UA = 'qa-lab-outreach/ep5391-monitor';

const DEFAULT_CAMPAIGNS = [
	{ id: '1f495aac-639f-411d-82f2-e4b48b818944', name: 'EP5391 C-en Americas' },
	{ id: '61734ed9-8b7f-45ce-8dbd-24fc6c2b12f4', name: 'EP5391 C-es Americas' },
];

function quiet() {
	return process.argv.includes('--quiet');
}

function instantlyKey() {
	if (process.env.INSTANTLY_API_KEY) return process.env.INSTANTLY_API_KEY.trim();
	return execFileSync('security', ['find-generic-password', '-a', 'qalab', '-s', 'instantly-api-key', '-w'], {
		encoding: 'utf8',
	}).trim();
}

function api(method, pathname, body) {
	const payload = body == null ? null : JSON.stringify(body);
	const args = [
		'-sS',
		'-X',
		method,
		API + pathname,
		'-H',
		'Authorization: Bearer ' + instantlyKey(),
		'-H',
		'User-Agent: ' + UA,
		'-H',
		'Accept: application/json',
	];
	if (payload) {
		args.push('-H', 'Content-Type: application/json', '-d', payload);
	}
	const raw = execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
	return raw ? JSON.parse(raw) : null;
}

function campaignIds() {
	if (!fs.existsSync(FINAL)) return DEFAULT_CAMPAIGNS;
	try {
		const rep = JSON.parse(fs.readFileSync(FINAL, 'utf8'));
		const list = (rep.wave1_sent && rep.wave1_sent.campaigns_active) || [];
		if (!list.length) return DEFAULT_CAMPAIGNS;
		return list.map((c) => ({ id: c.id, name: c.name, status: c.status }));
	} catch (_) {
		return DEFAULT_CAMPAIGNS;
	}
}

function sum(leads, key) {
	return leads.reduce((n, L) => n + (Number(L[key]) || 0), 0);
}

function snapshot() {
	const campaigns = campaignIds();
	const leads = [];
	const campaignRows = [];
	for (const c of campaigns) {
		let detail = { id: c.id, name: c.name, status: c.status };
		try {
			const live = api('GET', '/campaigns/' + c.id);
			detail = Object.assign(detail, {
				name: live.name || c.name,
				status: live.status,
				timestamp_created: live.timestamp_created,
			});
		} catch (err) {
			detail.error = String((err && err.message) || err).slice(0, 120);
		}
		let items = [];
		try {
			const listed = api('POST', '/leads/list', { campaign: c.id, limit: 100 });
			items = listed.items || listed.data || [];
		} catch (err) {
			detail.leadsError = String((err && err.message) || err).slice(0, 120);
		}
		for (const L of items) {
			leads.push({
				id: L.id,
				email: L.email,
				status: L.status,
				opens: Number(L.email_open_count) || 0,
				replies: Number(L.email_reply_count) || 0,
				clicks: Number(L.email_click_count) || 0,
				domain: L.company_domain || '',
				campaign: c.id,
				campaignName: detail.name,
				updated: L.timestamp_updated || '',
			});
		}
		campaignRows.push(
			Object.assign(detail, {
				leads: items.length,
				opens: sum(items, 'email_open_count'),
				replies: sum(items, 'email_reply_count'),
				clicks: sum(items, 'email_click_count'),
			})
		);
	}
	const at = new Date().toISOString();
	return {
		ticket: 5391,
		at,
		sequence: 'C',
		campaigns: campaignRows,
		leads,
		totals: {
			campaigns: campaignRows.length,
			active: campaignRows.filter((c) => Number(c.status) === 1).length,
			leads: leads.length,
			opens: sum(leads, 'opens'),
			replies: sum(leads, 'replies'),
			clicks: sum(leads, 'clicks'),
		},
	};
}

function readPrior() {
	if (!fs.existsSync(MONITOR)) return null;
	try {
		return JSON.parse(fs.readFileSync(MONITOR, 'utf8'));
	} catch (_) {
		return null;
	}
}

function fingerprint(snap) {
	const t = snap.totals || {};
	return [t.active, t.leads, t.opens, t.replies, t.clicks].join('|');
}

function deltas(prior, snap) {
	if (!prior || !prior.totals) return ['first monitor pass'];
	const out = [];
	const a = prior.totals;
	const b = snap.totals;
	const keys = ['opens', 'replies', 'clicks', 'leads', 'active'];
	for (const k of keys) {
		const d = (Number(b[k]) || 0) - (Number(a[k]) || 0);
		if (d) out.push((d > 0 ? '+' : '') + d + ' ' + k);
	}
	const byEmail = Object.fromEntries((prior.leads || []).map((L) => [L.email, L]));
	for (const L of snap.leads || []) {
		const p = byEmail[L.email];
		if (!p) {
			out.push('new ' + L.email);
			continue;
		}
		if ((L.replies || 0) > (p.replies || 0)) out.push('reply ' + L.email);
		else if ((L.opens || 0) > (p.opens || 0)) out.push('open ' + L.email);
		else if ((L.clicks || 0) > (p.clicks || 0)) out.push('click ' + L.email);
		else if (L.status !== p.status) out.push('status ' + L.email + '→' + L.status);
	}
	return out;
}

function db() {
	const candidates = [
		path.join(FN, 'index.js'),
		path.join(os.homedir(), 'Documents/GitHub/kaanmuar.github.io/functions/index.js'),
	];
	let lastErr;
	for (const entry of candidates) {
		if (!fs.existsSync(entry)) continue;
		try {
			const fnRequire = Module.createRequire(entry);
			const { Firestore } = fnRequire('@google-cloud/firestore');
			const { OAuth2Client } = fnRequire('google-auth-library');
			const token = () => execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim();
			const authClient = new OAuth2Client({ quotaProjectId: PROJECT });
			authClient.setCredentials({ access_token: token() });
			return new Firestore({ projectId: PROJECT, authClient });
		} catch (err) {
			lastErr = err;
		}
	}
	throw lastErr || new Error('No @google-cloud/firestore install (link functions/node_modules)');
}

async function notifyJarvis(snap, deltaList, changed) {
	const Learn = require('../../functions/scout-learn');
	const jarvisLog = require('../../functions/jarvis-log');
	const t = snap.totals;
	const stats = {
		campaigns: t.campaigns,
		active: t.active,
		leads: t.leads,
		opens: t.opens,
		replies: t.replies,
		clicks: t.clicks,
		changed: !!changed,
		deltas: deltaList.slice(0, 8),
		ok: t.active > 0 && t.leads > 0,
	};
	const now = Date.now();
	const learned = Learn.learnFile('email-prospect', stats, now);
	fs.mkdirSync(OUT, { recursive: true });
	fs.writeFileSync(
		MONITOR,
		JSON.stringify(Object.assign({}, snap, { deltas: deltaList, learnedAt: new Date(now).toISOString() }), null, 2) +
			'\n'
	);

	let store = null;
	try {
		store = db();
	} catch (err) {
		if (!quiet()) console.error('Firestore unavailable:', err && err.message);
	}
	if (store) {
		await Learn.syncFile('email-prospect', store).catch(() => null);
		if (learned.slice) {
			await Learn.publishAiProposals(store, learned.slice, now).catch(() => null);
		}
		await store
			.collection('jarvis_settings')
			.doc('email-prospect-ep5391')
			.set(
				{
					at: snap.at,
					ticket: 5391,
					totals: t,
					campaigns: snap.campaigns,
					deltas: deltaList,
					private: true,
				},
				{ merge: true }
			)
			.catch(() => null);
		const line =
			'EP5391 email-prospect: ' +
			t.active +
			'/' +
			t.campaigns +
			' active · ' +
			t.leads +
			' leads · opens ' +
			t.opens +
			' · replies ' +
			t.replies +
			(deltaList.length ? ' · ' + deltaList.slice(0, 3).join(', ') : '');
		await jarvisLog.log(store, {
			source: 'mac',
			level: changed || !fs.existsSync(MONITOR) ? 'info' : 'info',
			text: line,
			ref: 'email-prospect/#5391',
			url: 'https://github.com/kaanmuar/kaanmuar.github.io/issues/5391',
		});
	}
	return { stats, learned, asked: (learned.asked || []).map((q) => q.id) };
}

async function main() {
	fs.mkdirSync(OUT, { recursive: true });
	const prior = readPrior();
	const snap = snapshot();
	const deltaList = deltas(prior, snap);
	const changed =
		!prior || fingerprint(prior) !== fingerprint(snap) || deltaList.some((d) => d !== 'first monitor pass');
	const result = await notifyJarvis(snap, deltaList, changed);
	const out = {
		scout: 'email-prospect',
		at: snap.at,
		totals: snap.totals,
		deltas: deltaList,
		changed,
		asked: result.asked,
		monitor: MONITOR,
	};
	console.log(JSON.stringify(out, null, 2));
	return 0;
}

main()
	.then((code) => process.exit(code || 0))
	.catch((err) => {
		console.error(err && err.stack ? err.stack : err);
		process.exit(1);
	});
