#!/usr/bin/env node
'use strict';
/* Inverse-funnel hound pack (#4581): many specialized scouts hunt global intent (sell more / get seen /
   GEO ghosting / deliverability / a11y / perf / agency CI) and queue human-gated leads + problem seeds.

     node scripts/hound-scouts.js pack                 list hounds + missions
     node scripts/hound-scouts.js seeds                print problem-seed canon
     node scripts/hound-scouts.js heat --text "…"      score one sample
     node scripts/hound-scouts.js hunt [--hounds id,…] [--limit N] [--dry-run]
                                                       hunt HN / Reddit / DEV / RSS (+ LinkedIn query queue)
     node scripts/hound-scouts.js run [--date D] [--hounds …] [--limit N]
                                                       hunt + report + scout-learn (+ optional AI reply drafts)
     node scripts/hound-scouts.js draft <url>          draft a problem-first reply (Workers AI; Carlos sends)

   Human gate: nothing is posted, emailed, or connected automatically. Reports wait for Carlos / Jarvis.
   Memory: scripts/hound-scouts/seen.json (gitignored; Actions keeps it on hound-scouts-data). */
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(__dirname, 'hound-scouts');
const PACK = path.join(DIR, 'pack.json');
const CANON = path.join(DIR, 'canon.json');
const LEX = path.join(DIR, 'lexicons.json');
const FOREIGN = path.join(DIR, 'foreign-seeds.json');
const SEEN = path.join(DIR, 'seen.json');
const REPORTS = path.join(DIR, 'reports');
const QUEUE = path.join(ROOT, 'assets', 'social', 'hound-queue.json');

const UA = 'Mozilla/5.0 (compatible; QA-lab-hound-scouts/1.0; +https://carlosandmunoz.com)';

const CFG = (() => {
	try {
		return JSON.parse(fs.readFileSync(path.join(os.homedir(), '.cursor/preflight/config.json'), 'utf8'));
	} catch {
		return {};
	}
})();
const AI_URL = process.env.PREFLIGHT_URL || CFG.url || 'https://preflight.carlosandmunoz.com';

function loadJson(file, fallback) {
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'));
	} catch {
		return fallback === undefined ? {} : fallback;
	}
}

function writeJson(file, data) {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, JSON.stringify(data, null, '\t') + '\n');
}

function clip(v, n) {
	return String(v == null ? '' : v)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, n);
}

function day(d) {
	return (d || new Date()).toISOString().slice(0, 10);
}

function argVal(argv, name, fallback) {
	const i = argv.indexOf(name);
	return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
}

function listArg(argv, name, fallback) {
	const raw = argVal(argv, name, '');
	if (!raw) return fallback;
	return raw
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
}

function hasFlag(argv, name) {
	return argv.includes(name);
}

function hashKey(parts) {
	return crypto.createHash('sha1').update(parts.filter(Boolean).join('|')).digest('hex').slice(0, 20);
}

function packOf() {
	return loadJson(PACK, { hounds: [], heat: {} });
}

function canonOf() {
	return loadJson(CANON, { seeds: [], offers: [], linkedin_booleans: [], reddit_subs: [] });
}

function lexOf() {
	return loadJson(LEX, { profession: {}, distress: {}, help: {}, queries: {}, rss: [], authorityBoost: [] });
}

function foreignSeedsOf() {
	return loadJson(FOREIGN, { seeds: [] });
}

function seenOf() {
	return loadJson(SEEN, { keys: {}, at: '' });
}

function saveSeen(seen) {
	seen.at = new Date().toISOString();
	writeJson(SEEN, seen);
}

/** Intent heat 0–100 (Gemini-advised weights #4581). */
function intentHeat(sample, pack, lex, nowMs) {
	const heat = (pack && pack.heat) || {};
	const text = clip(
		(sample && (sample.text || sample.title || '')) + ' ' + (sample && sample.author_title),
		4000
	).toLowerCase();
	const title = clip(sample && sample.author_title, 200).toLowerCase();
	const langs = Object.keys((lex && lex.distress) || { en: [] });

	let profession = 0;
	const wanted = new Set((sample && sample.professions) || []);
	Object.entries((lex && lex.profession) || {}).forEach(([id, words]) => {
		const hit = (words || []).some(
			(w) => text.includes(String(w).toLowerCase()) || title.includes(String(w).toLowerCase())
		);
		if (!hit) return;
		profession = Math.max(profession, wanted.size && !wanted.has(id) ? 0.45 : 0.95);
	});
	if (!profession && wanted.size) profession = 0.2;

	let distress = 0;
	const quotes = [];
	langs.forEach((lang) => {
		((lex.distress && lex.distress[lang]) || []).forEach((phrase) => {
			const p = String(phrase).toLowerCase();
			if (p && text.includes(p)) {
				distress = Math.min(1, distress + 0.18);
				if (quotes.length < 4) quotes.push(phrase);
			}
		});
	});

	let help = 0;
	langs.forEach((lang) => {
		((lex.help && lex.help[lang]) || []).forEach((phrase) => {
			if (text.includes(String(phrase).toLowerCase())) help = Math.min(1, help + 0.22);
		});
	});

	const created = Date.parse((sample && (sample.createdAt || sample.at)) || '') || nowMs || Date.now();
	const hours = Math.max(0, ((nowMs || Date.now()) - created) / 3600000);
	const windowH = Number(heat.recencyWindowHours) || 72;
	const recency = Math.max(0, 1 - hours / windowH);

	let authority = 0.25;
	((lex && lex.authorityBoost) || []).forEach((w) => {
		if (title.includes(String(w).toLowerCase()) || text.includes(String(w).toLowerCase()))
			authority = Math.min(1, authority + 0.2);
	});
	const score = sample && Number(sample.score);
	if (Number.isFinite(score) && score > 20) authority = Math.min(1, authority + 0.15);
	if (Number.isFinite(score) && score > 100) authority = Math.min(1, authority + 0.1);

	const wP = Number(heat.profession) || 0.3;
	const wD = Number(heat.distress) || 0.25;
	const wH = Number(heat.help) || 0.2;
	const wR = Number(heat.recency) || 0.15;
	const wA = Number(heat.authority) || 0.1;
	const value = 100 * (wP * profession + wD * distress + wH * help + wR * recency + wA * authority);
	const intent_heat_score = Math.round(Math.max(0, Math.min(100, value)));
	return {
		intent_heat_score,
		intent_heat: intent_heat_score,
		components: { profession, distress, help, recency, authority },
		distress_quotes: quotes,
	};
}

function seedForHound(hound, canon) {
	const ids = (hound && hound.seedIds) || [];
	const seeds = (canon && canon.seeds) || [];
	const hit = seeds.find((s) => ids.includes(s.id)) || seeds[0];
	return hit || { id: '', hook: '', sku: (hound && hound.sku && hound.sku[0]) || 'soft_preview' };
}

function skuFor(hound, seed, tags) {
	if (seed && seed.sku) return seed.sku;
	const list = (hound && hound.sku) || [];
	if (tags && tags.includes('geo')) return list.find((s) => s.startsWith('geo')) || list[0];
	return list[0] || 'soft_preview';
}

async function fetchText(url) {
	try {
		const res = await fetch(url, {
			headers: { 'user-agent': UA, accept: 'application/json, text/html, application/rss+xml, */*' },
			redirect: 'follow',
			signal: AbortSignal.timeout(12000),
		});
		if (!res.ok) return null;
		const type = res.headers.get('content-type') || '';
		const body = await res.text();
		return { url: res.url, type, body: body.slice(0, 800000) };
	} catch {
		return null;
	}
}

async function huntHn(query, sinceMs) {
	const url =
		'https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=20&query=' +
		encodeURIComponent(query) +
		'&numericFilters=' +
		encodeURIComponent('created_at_i>' + Math.floor(sinceMs / 1000));
	const page = await fetchText(url);
	if (!page) return [];
	let data;
	try {
		data = JSON.parse(page.body);
	} catch {
		return [];
	}
	return (data.hits || []).map((h) => ({
		platform: 'hn',
		url: h.url || 'https://news.ycombinator.com/item?id=' + h.objectID,
		thread_url: 'https://news.ycombinator.com/item?id=' + h.objectID,
		author_handle: clip(h.author, 60),
		author_title: '',
		title: clip(h.title, 240),
		text: clip((h.title || '') + ' ' + (h.story_text || h.comment_text || ''), 1200),
		createdAt: h.created_at || new Date((h.created_at_i || 0) * 1000).toISOString(),
		score: Number(h.points) || 0,
		lang: 'en',
	}));
}

async function huntDevto(query) {
	const url =
		'https://dev.to/api/articles?per_page=15&tag=' + encodeURIComponent(String(query).split(/\s+/)[0] || 'seo');
	const page = await fetchText(url);
	if (!page) return [];
	let data;
	try {
		data = JSON.parse(page.body);
	} catch {
		return [];
	}
	const q = String(query).toLowerCase();
	return (Array.isArray(data) ? data : [])
		.filter((a) => {
			const blob = ((a.title || '') + ' ' + (a.description || '')).toLowerCase();
			return !q || q.split(/\s+/).some((w) => w.length > 3 && blob.includes(w));
		})
		.map((a) => ({
			platform: 'devto',
			url: a.url,
			thread_url: a.url,
			author_handle: clip(a.user && a.user.username, 60),
			author_title: clip(a.user && a.user.name, 120),
			title: clip(a.title, 240),
			text: clip((a.title || '') + ' ' + (a.description || ''), 1200),
			createdAt: a.published_at || a.created_at || '',
			score: Number(a.positive_reactions_count) || 0,
			lang: 'en',
		}));
}

/** Reddit: OAuth search when credentials exist; otherwise skip quietly (no scrape fight). */
async function huntReddit(query, subs, limit) {
	const clientId = process.env.REDDIT_CLIENT_ID || '';
	const clientSecret = process.env.REDDIT_CLIENT_SECRET || '';
	const refresh = process.env.REDDIT_REFRESH_TOKEN || '';
	if (!clientId || !clientSecret) return { items: [], note: 'reddit: no OAuth (set REDDIT_CLIENT_ID/SECRET); skipped' };

	let token = process.env.REDDIT_ACCESS_TOKEN || '';
	if (!token && refresh) {
		const body = new URLSearchParams({
			grant_type: 'refresh_token',
			refresh_token: refresh,
		});
		const res = await fetch('https://www.reddit.com/api/v1/access_token', {
			method: 'POST',
			headers: {
				authorization: 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64'),
				'content-type': 'application/x-www-form-urlencoded',
				'user-agent': UA,
			},
			body,
			signal: AbortSignal.timeout(10000),
		}).catch(() => null);
		if (res && res.ok) {
			const j = await res.json();
			token = j.access_token || '';
		}
	}
	if (!token) return { items: [], note: 'reddit: OAuth configured but no access token' };

	const q = clip(query, 180);
	const sub = (subs || []).slice(0, 6).join('+') || 'marketing+SEO+webdev';
	const url =
		'https://oauth.reddit.com/r/' +
		encodeURIComponent(sub) +
		'/search?q=' +
		encodeURIComponent(q) +
		'&restrict_sr=1&sort=new&t=week&limit=' +
		Math.min(25, limit || 15);
	const res = await fetch(url, {
		headers: { authorization: 'Bearer ' + token, 'user-agent': UA },
		signal: AbortSignal.timeout(12000),
	}).catch(() => null);
	if (!res || !res.ok) return { items: [], note: 'reddit: search failed (' + (res && res.status) + ')' };
	const data = await res.json().catch(() => ({}));
	const children = (((data || {}).data || {}).children || []).map((c) => c.data || {});
	return {
		items: children.map((p) => ({
			platform: 'reddit',
			url: p.url && /^https?:/.test(p.url) ? p.url : 'https://www.reddit.com' + (p.permalink || ''),
			thread_url: 'https://www.reddit.com' + (p.permalink || ''),
			author_handle: clip(p.author, 60),
			author_title: '',
			title: clip(p.title, 240),
			text: clip((p.title || '') + ' ' + (p.selftext || ''), 1200),
			createdAt: p.created_utc ? new Date(p.created_utc * 1000).toISOString() : '',
			score: Number(p.score) || 0,
			lang: 'en',
			subreddit: clip(p.subreddit, 40),
		})),
		note: '',
	};
}

function parseRssItems(xml, baseUrl) {
	const items = [];
	const blocks = String(xml || '')
		.split(/<item[\s>]/i)
		.slice(1);
	const entries = blocks.length
		? blocks
		: String(xml || '')
				.split(/<entry[\s>]/i)
				.slice(1);
	entries.slice(0, 20).forEach((block) => {
		const title = clip((block.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1], 240).replace(
			/<!\[CDATA\[|\]\]>/g,
			''
		);
		const link =
			clip((block.match(/<link[^>]*href=["']([^"']+)["']/i) || [])[1], 400) ||
			clip((block.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1], 400).replace(/<!\[CDATA\[|\]\]>/g, '');
		const date =
			clip((block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) || [])[1], 80) ||
			clip((block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i) || [])[1], 80);
		const summary = clip((block.match(/<description[^>]*>([\s\S]*?)<\/description>/i) || [])[1], 800).replace(
			/<[^>]+>/g,
			' '
		);
		if (!title) return;
		let url = link;
		try {
			url = new URL(link || '', baseUrl).href;
		} catch {
			/* keep */
		}
		items.push({
			platform: 'rss',
			url,
			thread_url: url,
			author_handle: '',
			author_title: '',
			title,
			text: clip(title + ' ' + summary, 1200),
			createdAt: Date.parse(date) ? new Date(Date.parse(date)).toISOString() : '',
			score: 0,
			lang: '',
		});
	});
	return items;
}

async function huntRss(feed) {
	const page = await fetchText(feed.url);
	if (!page) return [];
	return parseRssItems(page.body, feed.url).map((it) => Object.assign(it, { source_id: feed.id }));
}

async function completeAi({ system, prompt, json, max }) {
	const token = process.env.PREFLIGHT_TOKEN || CFG.token;
	if (!token) return null;
	for (let tries = 1; ; tries += 1) {
		const res = await fetch(AI_URL + '/complete', {
			method: 'POST',
			headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
			body: JSON.stringify({ system, prompt, json: !!json, max_tokens: max || 600 }),
			signal: AbortSignal.timeout(90000),
		}).catch(() => ({ ok: false, status: 0 }));
		if (res.ok) {
			const out = await res.json();
			return json ? out.json || {} : String(out.text || '');
		}
		if (res.status === 429 || tries >= 2) return null;
		await new Promise((r) => setTimeout(r, tries * 3000));
	}
}

async function draftReply(hit, hound, seed) {
	const system =
		'You write short public replies for QA practitioners. Problem-first, never pitch a product hard. ' +
		'No fearmongering lawsuits. Invite a soft diagnostic only if the author asked for help. Max 500 chars.';
	const prompt =
		'Hound: ' +
		(hound && hound.id) +
		'\nMission: ' +
		(hound && hound.mission) +
		'\nRelated seed: ' +
		(seed && seed.hook) +
		'\nPlatform: ' +
		(hit && hit.platform) +
		'\nPost: ' +
		clip(hit && hit.text, 800) +
		'\nReturn JSON { reply_en, reply_native, lang }';
	const out = await completeAi({ system, prompt, json: true, max: 400 });
	if (out && out.reply_en) {
		return {
			drafted_reply_en: clip(out.reply_en, 500),
			drafted_reply_native: clip(out.reply_native || out.reply_en, 500),
			detected_lang: clip(out.lang || hit.lang || 'en', 8),
		};
	}
	const soft =
		'Worth checking whether the surface machines see (crawl, share unfurl, headers, speed) matches what you intend — happy to compare notes on what usually breaks first.';
	return { drafted_reply_en: soft, drafted_reply_native: soft, detected_lang: hit.lang || 'en' };
}

function linkedinQueue(canon, hounds) {
	const wantsLi = hounds.some((h) => (h.platforms || []).includes('linkedin'));
	if (!wantsLi) return [];
	return (canon.linkedin_booleans || []).map((q, i) => ({
		scout_id: 'hound-linkedin-intent',
		platform: 'linkedin',
		kind: 'boolean_search',
		query: q,
		note: 'Mac agent / Premium search — human-gated connects only',
		order: i + 1,
	}));
}

function scoreRawItems(raw, hound, pack, lex, canon, now) {
	const seed = seedForHound(hound, canon);
	const scored = [];
	for (const item of raw) {
		const heat = intentHeat(Object.assign({}, item, { professions: hound.professions }), pack, lex, now);
		const tags = [];
		if (heat.distress_quotes.length) tags.push('distress');
		const low = (item.text || '').toLowerCase();
		if (low.includes('chatgpt') || low.includes('perplexity') || low.includes('ai overview')) tags.push('geo');
		if (low.includes('spam') || low.includes('deliverability')) tags.push('deliverability');
		if (item.foreign) tags.push('foreign-seed');
		scored.push({
			scout_id: hound.id,
			platform: item.platform,
			thread_url: item.thread_url || item.url,
			url: item.url,
			author_handle: item.author_handle || '',
			author_title: item.author_title || '',
			detected_lang: item.lang || '',
			domain_extracted: '',
			title: item.title || '',
			text: item.text || '',
			distress_quotes: heat.distress_quotes,
			signal_tags: tags,
			intent_heat_score: heat.intent_heat_score,
			components: heat.components,
			suggested_seed_id: seed.id,
			suggested_sku: skuFor(hound, seed, tags),
			score: item.score || 0,
			subreddit: item.subreddit || '',
			createdAt: item.createdAt || '',
			timestamp_utc: new Date(now).toISOString(),
		});
	}
	scored.sort((a, b) => b.intent_heat_score - a.intent_heat_score || b.score - a.score);
	return scored;
}

async function huntHound(hound, ctx) {
	const { pack, canon, lex, sinceMs, limit, now, notes, foreign } = ctx;
	const queries = ((lex.queries && lex.queries[hound.id]) || []).slice(0, 4);
	const platforms = new Set(hound.platforms || []);
	const raw = [];

	(foreign || [])
		.filter((s) => s && s.hound === hound.id)
		.forEach((s) => {
			raw.push({
				platform: s.platform || 'reddit',
				url: s.url,
				thread_url: s.url,
				author_handle: s.author_handle || '',
				author_title: s.author_title || '',
				title: s.title || '',
				text: s.text || s.title || '',
				createdAt: s.createdAt || new Date(now).toISOString(),
				score: 50,
				lang: s.lang || 'en',
				foreign: true,
			});
		});

	if (platforms.has('hn')) {
		for (const q of queries) raw.push(...(await huntHn(q, sinceMs)));
	}
	if (platforms.has('devto')) {
		for (const q of queries.slice(0, 2)) raw.push(...(await huntDevto(q)));
	}
	if (platforms.has('reddit')) {
		for (const q of queries.slice(0, 2)) {
			const r = await huntReddit(q, canon.reddit_subs, limit);
			if (r.note) notes.push(r.note);
			raw.push(...(r.items || []));
		}
	}
	if (platforms.has('rss')) {
		const feeds = (lex.rss || []).filter((f) => (f.hounds || []).includes(hound.id));
		for (const feed of feeds.slice(0, 3)) raw.push(...(await huntRss(feed)));
	}

	return scoreRawItems(raw, hound, pack, lex, canon, now).slice(0, limit);
}

async function hunt(opts) {
	const pack = packOf();
	const canon = canonOf();
	const lex = lexOf();
	const now = opts.now || Date.now();
	const sinceMs = now - 7 * 86400000;
	const limit = Math.max(3, Number(opts.limit) || 36);
	const want = new Set(opts.hounds || []);
	const hounds = (pack.hounds || []).filter((h) => !want.size || want.has(h.id));
	const notes = [];
	const hits = [];
	const foreign = (foreignSeedsOf().seeds || []).slice();

	for (const hound of hounds) {
		if ((hound.platforms || []).length === 1 && hound.platforms[0] === 'linkedin') continue;
		const part = await huntHound(hound, { pack, canon, lex, sinceMs, limit, now, notes, foreign });
		hits.push(...part);
	}

	const li = linkedinQueue(
		canon,
		hounds.filter((h) => (h.platforms || []).includes('linkedin') || !want.size || want.has(h.id))
	);
	hits.sort((a, b) => b.intent_heat_score - a.intent_heat_score);
	return { hits, linkedin: li, notes: [...new Set(notes)], hounds: hounds.map((h) => h.id) };
}

function filterNew(hits, seen, minHeat) {
	const out = [];
	for (const hit of hits) {
		if ((hit.intent_heat_score || 0) < minHeat) continue;
		const help = hit.components && hit.components.help;
		const distress = (hit.distress_quotes && hit.distress_quotes.length) || (hit.components && hit.components.distress);
		// Profession alone is not intent — require distress dialect and/or help-seeking.
		if (!(distress || help)) continue;
		const key = hashKey([hit.scout_id, hit.platform, hit.thread_url || hit.url, hit.title]);
		if (seen.keys[key]) continue;
		out.push(Object.assign({ key }, hit));
	}
	return out;
}

function reportMarkdown(date, result, queued, drafts) {
	const lines = [];
	lines.push('# Hound scouts ' + date);
	lines.push('');
	lines.push('Inverse funnel pack (#4581). Human gate: nothing sent automatically.');
	lines.push('');
	lines.push('## Run');
	lines.push('');
	lines.push('- Hounds: ' + (result.hounds || []).join(', '));
	lines.push('- Raw hits: ' + (result.hits || []).length);
	lines.push('- Queued (new ≥ heat floor): ' + queued.length);
	lines.push('- Reply drafts: ' + (drafts || 0));
	if ((result.notes || []).length) {
		lines.push('- Notes: ' + result.notes.join('; '));
	}
	lines.push('');
	lines.push('## Top intent');
	lines.push('');
	queued.slice(0, 25).forEach((h, i) => {
		lines.push(
			i +
				1 +
				'. **' +
				h.intent_heat_score +
				'** `' +
				h.scout_id +
				'` · ' +
				h.platform +
				' · ' +
				clip(h.title || h.text, 120)
		);
		lines.push('   - ' + (h.thread_url || h.url));
		lines.push('   - sku `' + h.suggested_sku + '` seed `' + h.suggested_seed_id + '`');
		if (h.drafted_reply_en) lines.push('   - draft: ' + clip(h.drafted_reply_en, 200));
		lines.push('');
	});
	if ((result.linkedin || []).length) {
		lines.push('## LinkedIn boolean queue (Mac agent)');
		lines.push('');
		result.linkedin.forEach((q) => {
			lines.push(q.order + '. `' + q.query + '`');
		});
		lines.push('');
	}
	lines.push('## Funnel KPIs (measure later)');
	lines.push('');
	(canonOf().kpis || []).forEach((k) => lines.push('- ' + k));
	lines.push('');
	return lines.join('\n');
}

async function run(opts) {
	const pack = packOf();
	const date = opts.date || day();
	const minHeat = Number((pack.heat && pack.heat.queueMin) || 45);
	const seen = seenOf();
	const result = await hunt(opts);
	const lim = Number(opts.limit) || 120;
	let queued = filterNew(result.hits, seen, minHeat).slice(0, lim);
	// Never a zero-queue day when anything was hunted (#5389): drop the heat floor and take the best new hits.
	if (!queued.length && result.hits.length) {
		queued = filterNew(result.hits, seen, 0).slice(0, Math.max(lim, 10));
	}

	let drafts = 0;
	if (!opts.dryRun && !opts.skipDrafts) {
		const byId = new Map((pack.hounds || []).map((h) => [h.id, h]));
		const canon = canonOf();
		for (const hit of queued.slice(0, 12)) {
			const hound = byId.get(hit.scout_id) || { id: hit.scout_id, mission: '', sku: [hit.suggested_sku] };
			const seed = (canon.seeds || []).find((s) => s.id === hit.suggested_seed_id) || seedForHound(hound, canon);
			const d = await draftReply(hit, hound, seed);
			Object.assign(hit, d);
			drafts += 1;
		}
	}

	queued.forEach((h) => {
		seen.keys[h.key] = { at: new Date().toISOString(), scout: h.scout_id, heat: h.intent_heat_score };
	});
	// Cap memory
	const keys = Object.keys(seen.keys);
	if (keys.length > 4000) {
		keys
			.sort((a, b) => String(seen.keys[a].at).localeCompare(String(seen.keys[b].at)))
			.slice(0, keys.length - 3500)
			.forEach((k) => delete seen.keys[k]);
	}
	if (!opts.dryRun) saveSeen(seen);

	const md = reportMarkdown(date, result, queued, drafts);
	fs.mkdirSync(REPORTS, { recursive: true });
	const reportPath = path.join(REPORTS, date + '.md');
	if (!opts.dryRun) fs.writeFileSync(reportPath, md);

	const Leads = require('./hound-scouts/leads');
	queued.forEach((h) => {
		h.cluster_id = h.cluster_id || Leads.clusterOf(h);
	});
	const leadRows = opts.dryRun ? [] : Leads.upsertFromHits(queued, { by: 'hound-scouts' });
	const byKey = new Map(leadRows.map((l) => [l.key, l]));

	const queueDoc = {
		at: new Date().toISOString(),
		date,
		ticket: 4599,
		humanGate: true,
		noAutoSend: true,
		count: queued.length,
		linkedin: result.linkedin || [],
		items: queued.map((h) => {
			const lead = byKey.get(h.key);
			return {
				key: h.key,
				lead_id: lead ? lead.lead_id : h.lead_id || null,
				scout_id: h.scout_id,
				platform: h.platform,
				thread_url: h.thread_url,
				author_handle: h.author_handle,
				intent_heat_score: h.intent_heat_score,
				suggested_sku: h.suggested_sku,
				suggested_seed_id: h.suggested_seed_id,
				cluster_id: h.cluster_id || (lead && lead.cluster_id) || null,
				title: h.title,
				drafted_reply_en: h.drafted_reply_en || '',
				distress_quotes: h.distress_quotes || [],
				signal_tags: h.signal_tags || [],
				soft_preview_url: lead ? lead.soft_preview_url : null,
				sla_due_at: lead ? lead.sla_due_at : null,
				state: lead ? lead.state : 'queued',
			};
		}),
		notes: result.notes || [],
	};
	if (!opts.dryRun) writeJson(QUEUE, queueDoc);

	let learned = null;
	try {
		const Learn = require('../functions/scout-learn');
		learned = Learn.learnFile(
			'hound',
			{
				hits: (result.hits || []).length,
				queued: queued.length,
				drafts,
				hounds: (result.hounds || []).length,
				linkedin: (result.linkedin || []).length,
				notes: (result.notes || []).length,
				topHeat: queued[0] ? queued[0].intent_heat_score : 0,
			},
			opts.now || Date.now()
		);
		// Firestore sync only in CI / when explicitly asked — local gRPC auth throws unhandled after await.
		if (process.env.CI === 'true' || process.env.HOUND_SYNC_FIRESTORE === '1') {
			await Learn.syncFile('hound').catch(() => null);
		}
	} catch (err) {
		notesSafe(result, 'learn: ' + clip(err && err.message, 120));
	}

	if (process.env.GITHUB_OUTPUT) {
		fs.appendFileSync(
			process.env.GITHUB_OUTPUT,
			[
				'date=' + date,
				'findings=' + (queued.length > 0 || (result.linkedin || []).length > 0 ? 'true' : 'false'),
				'queued=' + queued.length,
				'hits=' + (result.hits || []).length,
				'',
			].join('\n')
		);
	}

	return { date, result, queued, drafts, reportPath, queueDoc, learned };
}

function notesSafe(result, note) {
	result.notes = result.notes || [];
	result.notes.push(note);
}

async function main(argv) {
	const args = argv.slice(2);
	const cmd = args[0] || 'pack';
	if (cmd === 'pack') {
		const pack = packOf();
		console.log('Hound pack v' + (pack.version || 1) + ' — ' + (pack.hounds || []).length + ' dogs\n');
		(pack.hounds || []).forEach((h) => {
			console.log('- ' + h.id + '  [' + (h.platforms || []).join(',') + ']  ' + h.mission);
		});
		return;
	}
	if (cmd === 'seeds') {
		const canon = canonOf();
		console.log(JSON.stringify(canon.seeds || [], null, 2));
		return;
	}
	if (cmd === 'heat') {
		const text = argVal(args, '--text', args[1] || '');
		const out = intentHeat({ text, author_title: argVal(args, '--title', 'Founder') }, packOf(), lexOf(), Date.now());
		console.log(JSON.stringify(out, null, 2));
		return;
	}
	if (cmd === 'hunt' || cmd === 'run') {
		const opts = {
			date: argVal(args, '--date', day()),
			hounds: listArg(args, '--hounds', null),
			limit: Number(argVal(args, '--limit', '60')) || 60,
			dryRun: hasFlag(args, '--dry-run'),
			skipDrafts: hasFlag(args, '--skip-drafts') || cmd === 'hunt',
		};
		if (cmd === 'hunt') {
			const result = await hunt(opts);
			const minHeat = Number((packOf().heat && packOf().heat.queueMin) || 45);
			let queued = filterNew(result.hits, seenOf(), minHeat).slice(0, opts.limit);
			if (!queued.length && result.hits.length)
				queued = filterNew(result.hits, seenOf(), 0).slice(0, Math.max(opts.limit || 10, 10));
			console.log(
				JSON.stringify(
					{
						hounds: result.hounds,
						hits: result.hits.length,
						queued: queued.length,
						notes: result.notes,
						linkedin: result.linkedin.length,
						top: queued.slice(0, 10),
					},
					null,
					2
				)
			);
			return;
		}
		const out = await run(opts);
		console.log(
			'Hound run ' +
				out.date +
				': hits=' +
				out.result.hits.length +
				' queued=' +
				out.queued.length +
				' drafts=' +
				out.drafts +
				' → ' +
				out.reportPath
		);
		return;
	}
	if (cmd === 'draft') {
		const url = args[1];
		if (!url) throw new Error('Usage: draft <url>');
		const page = await fetchText(url);
		const text = clip(page && page.body ? page.body.replace(/<[^>]+>/g, ' ') : url, 1000);
		const hound = (packOf().hounds || [])[0];
		const seed = seedForHound(hound, canonOf());
		const d = await draftReply({ platform: 'web', text, lang: 'en' }, hound, seed);
		console.log(JSON.stringify(d, null, 2));
		return;
	}
	throw new Error('Unknown command: ' + cmd);
}

module.exports = {
	intentHeat,
	hunt,
	run,
	filterNew,
	seedForHound,
	linkedinQueue,
	packOf,
	canonOf,
	lexOf,
	foreignSeedsOf,
	parseRssItems,
	scoreRawItems,
};

if (require.main === module) {
	main(process.argv).catch((err) => {
		console.error(err.message || err);
		process.exit(err.fatal ? 2 : 1);
	});
}
