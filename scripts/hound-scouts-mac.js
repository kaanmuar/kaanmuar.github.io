#!/usr/bin/env node
'use strict';
/* Mac hound hunts (#4581): use the engagement-browser Chrome sessions (Reddit token_v2 + LinkedIn li_at)
   to run distress/boolean searches that GH Actions cannot. Human gate unchanged — merges into
   assets/social/hound-queue.json and appends the day's report. Nothing is posted or connected.

     node scripts/hound-scouts-mac.js [--reddit] [--linkedin] [--limit N] [--date YYYY-MM-DD]
     node scripts/hound-scouts-mac.js --clear-linkedin-hold   drop a stale 12h hold so hunts can run

   Requires: engagement-browser vault/sessions signed in (agent.js login / restore-sessions). */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const STATE = path.join(os.homedir(), 'Library/Application Support/QALab/engagement-browser');
const CONFIG = path.join(STATE, 'config.json');
const PROFILE = path.join(STATE, 'chrome');
const PROFILES = path.join(STATE, 'profiles');
const Hound = require('./hound-scouts');
const { NETWORKS, pause } = require('./engagement-browser/networks');
const P = require('./engagement-browser/pool');
const Vault = require('./engagement-browser/session-vault');

function clip(v, n) {
	return String(v == null ? '' : v)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, n);
}

function readConfig() {
	try {
		return JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
	} catch {
		return {};
	}
}

function writeConfig(c) {
	fs.writeFileSync(CONFIG, JSON.stringify(c, null, '\t') + '\n');
}

function clearLinkedInHold() {
	const c = readConfig();
	if (c.blocked && c.blocked.linkedin) {
		delete c.blocked.linkedin;
		writeConfig(c);
		console.log('Cleared LinkedIn hold.');
	} else console.log('No LinkedIn hold.');
}

function profileOf(k) {
	const own = path.join(PROFILES, k);
	return fs.existsSync(own) ? own : PROFILE;
}

async function withNetwork(k, fn) {
	const { chromium } = require('playwright');
	const userDataDir = profileOf(k);
	const ctx = await chromium.launchPersistentContext(userDataDir, {
		headless: false,
		channel: 'chrome',
		args: ['--disable-blink-features=AutomationControlled'],
		viewport: { width: 1280, height: 900 },
	});
	try {
		const fromVault = Vault.cookiesFor(STATE, k);
		if (fromVault.length) await ctx.addCookies(fromVault);
		const page = ctx.pages()[0] || (await ctx.newPage());
		const net = NETWORKS[k];
		await page.goto(net.home, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => null);
		await pause(1500, 2500);
		const who = await net.signedIn(page).catch(() => '');
		if (!who) throw new Error(net.name + ' is signed out — run: node scripts/engagement-browser/agent.js login ' + k);
		console.log(net.name + ': ' + who);
		return await fn(page, net);
	} finally {
		await ctx.close().catch(() => null);
	}
}

function toHit(post, houndId, pack, lex, canon, now, queryHint) {
	const hound = (pack.hounds || []).find((h) => h.id === houndId) || {
		id: houndId,
		professions: [],
		sku: ['soft_preview'],
	};
	const item = {
		platform: post.network || post.platform,
		url: post.url,
		thread_url: post.url,
		author_handle: (post.author && (post.author.handle || post.author.name)) || '',
		author_title: (post.author && post.author.name) || '',
		title: post.title || clip(post.text, 120),
		// Reddit search cards often ship empty selftext — fold the hunt query in so distress/help lexicons still fire.
		text: clip((post.title || '') + ' ' + (post.text || '') + ' ' + (queryHint || ''), 1200),
		createdAt: post.createdAt || new Date(now).toISOString(),
		score: (post.metrics && post.metrics.likes) || 0,
		lang: post.lang || 'en',
		professions: hound.professions,
	};
	const RedditScore = require('./hound-scouts/reddit-score');
	const scored = Hound.scoreRawItems([item], hound, pack, lex, canon, now)[0];
	if (!scored) return null;
	// Reddit cards rarely carry profession titles; a hunt query that already matched + distress/help
	// should clear the queue floor without waiting for LinkedIn-grade bio text.
	if (queryHint) {
		const c = scored.components || {};
		if (
			(c.distress || c.help || (scored.distress_quotes && scored.distress_quotes.length)) &&
			scored.intent_heat_score < 50
		) {
			scored.intent_heat_score = Math.min(55, scored.intent_heat_score + 12);
			scored.signal_tags = (scored.signal_tags || []).concat(['query-boost']);
		}
	}
	// Author-role boost when the hunter folded recent activity into post.text / author_title (#4599).
	const activity = [post.author_title, post.authorActivity, item.author_title, item.text].filter(Boolean).join(' ');
	// post.authorRecent: [{ title, createdAt }] when the hunter captured dated profile history (#4743); absent = no change.
	return RedditScore.applyAuthorBoost(scored, activity, hound, post.authorRecent, now);
}

async function huntReddit(limit, now) {
	const pack = Hound.packOf();
	const canon = Hound.canonOf();
	const lex = Hound.lexOf();
	// Pack-driven: every hound that lists reddit (incl. migration-switch) — no hardcoded id list (#4599).
	const queries = [];
	(pack.hounds || [])
		.filter((h) => (h.platforms || []).includes('reddit'))
		.forEach((h) => {
			((lex.queries && lex.queries[h.id]) || []).slice(0, 2).forEach((q) => queries.push({ id: h.id, q }));
		});
	const hits = [];
	// One Chrome per query: Reddit's search page sometimes kills the Playwright context mid-run.
	for (const { id, q } of queries.slice(0, Math.min(8, queries.length))) {
		console.log('Reddit search:', q);
		try {
			const posts = await withNetwork('reddit', async (page, net) => {
				const got = await net.read(page, q);
				await pause(1500, 3000);
				return got;
			});
			console.log('  →', (posts || []).length, 'posts');
			for (const p of posts || []) {
				const hit = toHit(p, id, pack, lex, canon, now, q);
				if (hit) hits.push(hit);
			}
		} catch (e) {
			console.log('  fail:', e.message || e);
		}
		if (hits.length >= limit * 3) break;
	}
	return hits;
}

async function huntLinkedIn(limit, now) {
	const pack = Hound.packOf();
	const canon = Hound.canonOf();
	const lex = Hound.lexOf();
	const booleans = (canon.linkedin_booleans || []).slice(0, 10);
	const hits = [];
	await withNetwork('linkedin', async (page, net) => {
		for (const q of booleans) {
			// Voyager keywords: strip heavy boolean noise LinkedIn rejects
			const soft = q
				.replace(/[()]/g, ' ')
				.replace(/\bOR\b/gi, ' ')
				.replace(/\bAND\b/gi, ' ')
				.replace(/"/g, '')
				.replace(/\s+/g, ' ')
				.trim()
				.slice(0, 120);
			console.log('LinkedIn search:', soft.slice(0, 80) + '…');
			const posts = await net.read(page, soft).catch((e) => {
				console.log('  fail:', e.message);
				return [];
			});
			console.log('  →', (posts || []).length, 'posts');
			for (const p of posts || []) {
				const hit = toHit(p, 'hound-linkedin-intent', pack, lex, canon, now, soft);
				if (hit) {
					hit.signal_tags = (hit.signal_tags || []).concat(['linkedin-boolean']);
					hit.boolean_query = q;
					hits.push(hit);
				}
			}
			await pause(3000, 6000);
			if (hits.length >= limit * 3) break;
		}
	});
	return hits;
}

function mergeQueue(date, newHits, linkedinMeta) {
	const pack = Hound.packOf();
	const minHeat = Number((pack.heat && pack.heat.queueMin) || 45);
	const seenPath = path.join(__dirname, 'hound-scouts', 'seen.json');
	const seen = (() => {
		try {
			return JSON.parse(fs.readFileSync(seenPath, 'utf8'));
		} catch {
			return { keys: {} };
		}
	})();
	const queued = Hound.filterNew(newHits, seen, minHeat).slice(0, 40);
	queued.forEach((h) => {
		seen.keys[h.key] = { at: new Date().toISOString(), scout: h.scout_id, heat: h.intent_heat_score, mac: true };
	});
	fs.mkdirSync(path.dirname(seenPath), { recursive: true });
	fs.writeFileSync(seenPath, JSON.stringify(seen, null, '\t') + '\n');

	const queuePath = path.join(ROOT, 'assets', 'social', 'hound-queue.json');
	let prev = {};
	try {
		prev = JSON.parse(fs.readFileSync(queuePath, 'utf8'));
	} catch {
		/* empty */
	}
	const Leads = require('./hound-scouts/leads');
	queued.forEach((h) => {
		h.cluster_id = h.cluster_id || Leads.clusterOf(h);
	});
	const leadRows = Leads.upsertFromHits(queued, { by: 'hound-mac' });
	const byKey = new Map(leadRows.map((l) => [l.key, l]));
	const items = (prev.items || []).concat(
		queued.map((h) => {
			const lead = byKey.get(h.key);
			return {
				key: h.key,
				lead_id: lead ? lead.lead_id : null,
				scout_id: h.scout_id,
				platform: h.platform,
				thread_url: h.thread_url,
				author_handle: h.author_handle,
				intent_heat_score: h.intent_heat_score,
				suggested_sku: h.suggested_sku,
				suggested_seed_id: h.suggested_seed_id,
				cluster_id: h.cluster_id || (lead && lead.cluster_id) || null,
				title: h.title,
				drafted_reply_en: '',
				distress_quotes: h.distress_quotes || [],
				signal_tags: h.signal_tags || [],
				soft_preview_url: lead ? lead.soft_preview_url : null,
				sla_due_at: lead ? lead.sla_due_at : null,
				state: lead ? lead.state : 'queued',
				mac: true,
			};
		})
	);
	const doc = {
		at: new Date().toISOString(),
		date,
		ticket: 4581,
		humanGate: true,
		noAutoSend: true,
		count: items.length,
		linkedin: linkedinMeta || prev.linkedin || [],
		items,
		notes: [].concat(prev.notes || [], ['mac-hunt:' + queued.length + ' new']),
	};
	fs.writeFileSync(queuePath, JSON.stringify(doc, null, '\t') + '\n');

	const reportPath = path.join(__dirname, 'hound-scouts', 'reports', date + '.md');
	fs.mkdirSync(path.dirname(reportPath), { recursive: true });
	const lines = [
		'',
		'## Mac hunt',
		'',
		'- New queued: ' + queued.length,
		...queued
			.slice(0, 20)
			.map(
				(h, i) =>
					i +
					1 +
					'. **' +
					h.intent_heat_score +
					'** `' +
					h.scout_id +
					'` · ' +
					h.platform +
					' · ' +
					clip(h.title, 100) +
					'\n   - ' +
					(h.thread_url || '')
			),
		'',
	];
	fs.appendFileSync(reportPath, lines.join('\n'));
	return { queued, items: items.length };
}

async function main(argv) {
	const args = argv.slice(2);
	if (args.includes('--clear-linkedin-hold')) {
		clearLinkedInHold();
		return;
	}
	const doReddit = args.includes('--reddit') || (!args.includes('--linkedin') && !args.includes('--reddit'));
	const doLi = args.includes('--linkedin') || (!args.includes('--linkedin') && !args.includes('--reddit'));
	const limIdx = args.indexOf('--limit');
	const limit = (limIdx >= 0 && Number(args[limIdx + 1])) || 45;
	const dateIdx = args.indexOf('--date');
	const date = (dateIdx >= 0 && args[dateIdx + 1]) || new Date().toISOString().slice(0, 10);
	const now = Date.now();
	const hits = [];
	if (doReddit) {
		console.log('— Reddit Mac hunt —');
		hits.push(...(await huntReddit(limit, now)));
	}
	if (doLi) {
		clearLinkedInHold();
		console.log('— LinkedIn Mac hunt —');
		hits.push(...(await huntLinkedIn(limit, now)));
	}
	const out = mergeQueue(date, hits, Hound.linkedinQueue(Hound.canonOf(), Hound.packOf().hounds));
	console.log('Mac hunt done: raw=' + hits.length + ' newly queued=' + out.queued.length + ' queue total=' + out.items);
}

if (require.main === module) {
	main(process.argv).catch((err) => {
		console.error(err.message || err);
		process.exit(1);
	});
}

module.exports = { huntReddit, huntLinkedIn, clearLinkedInHold, mergeQueue };
