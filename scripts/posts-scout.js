#!/usr/bin/env node
/* Daily 2D/3D posts scout (#5404). DRAFT ONLY. It never posts and never calls a network.

   Each run inventories every topic we publish, every wired social network, and the day's
   trending tags, then writes review drafts (posts, cards, flyers, stories, covers, carousels)
   to assets/social/posts-scout.json. Carlos reviews them in Jarvis Scouts. Nothing here sets
   approved or noPost:false, so no draft can go out on its own.

     node scripts/posts-scout.js [--dry-run] [--out f.json] [--date YYYY-MM-DD] [--trends f.json] */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const E = require('../functions/engagement.js');
const Tags = require('./social-tags.js');
const Hub = require('../functions/social-hub-admin.js');

const ROOT = path.resolve(__dirname, '..');
const QUEUE_FILE = path.join(ROOT, 'assets/social/posts-scout.json');
// Carlos's personal Google Drive, through the rclone remote `gdrive` (#5466).
const MEDIA_ROOT = process.env.POSTS_SCOUT_MEDIA || 'gdrive:QA Lab Media/posts-scout';
const TRENDING_FILE = Tags.TRENDING_FILE;
const MAX_AGE_DAYS = 3;
const MAX_QUEUE = 240;
const STALE_MS = 36 * 3600000;
const LANGS = Hub.LANGS || ['en', 'es', 'pt', 'de', 'fr', 'it'];
const NETWORKS = (Hub.CHANNELS || []).map((row) => row[0]);

const PRODUCT = [
	{ id: 'URL Review', topic: 'URL Review', related: ['Testing', 'SEO', 'Accessibility', 'Performance', 'Security'] },
	{ id: 'Live Reports', topic: 'Live Reports', related: ['Testing', 'URL Review'] },
	{ id: 'Tips', topic: 'Tips', related: ['Testing', 'SEO', 'GEO'] },
	{ id: 'Design', topic: 'Design', related: ['Accessibility', 'Performance'] },
	{ id: 'QA-lab', topic: 'QA-lab', related: ['Testing', 'URL Review'] },
];

const HOOKS = {
	Testing: 'A test that only passes on the third retry is still a bug.',
	SEO: 'The sitemap is still the last thing anyone checks.',
	GEO: 'Chatbots read the site now. Does yours answer them?',
	Accessibility: 'If it only works with a mouse, it only half works.',
	Performance: 'A fast page feels like good manners.',
	Analytics: 'A number you cannot explain is not a metric yet.',
	Security: 'Response headers are the cheapest check on the list.',
	Privacy: 'The cookie banner is how a site treats a visitor.',
	Trends: 'The useful question is what this does to your site tomorrow.',
	Procurement: 'A tender pack that skips the live site still buys a guess.',
	'URL Review': 'Drop a URL. The report names what to fix first.',
	'Live Reports': 'A real site, a real report, a card you can share.',
	Tips: 'One fix, one card, one network at a time.',
	Design: 'The card has to read at a glance on a phone.',
	'QA-lab': 'QA-lab is the review, the clip and the post in one loop.',
};

const CTA = {
	en: 'Drop a URL and we will review it.',
	es: 'Pega una URL y la revisamos.',
	pt: 'Cole uma URL e a gente revisa.',
	de: 'URL einfügen, wir prüfen sie.',
	fr: 'Collez une URL, nous la relisons.',
	it: 'Incolla un URL e lo rivediamo.',
};

const FORMAT_BY_NETWORK = {
	linkedin: ['post', 'card', 'flyer', 'carousel', 'cover'],
	x: ['post', 'card'],
	bluesky: ['post', 'card'],
	mastodon: ['post', 'card'],
	threads: ['post', 'card'],
	instagram: ['card', 'story', 'flyer', 'carousel'],
	'instagram-story': ['story'],
	facebook: ['post', 'card', 'flyer', 'story'],
	youtube: ['cover', 'card'],
	tiktok: ['cover', 'card'],
	telegram: ['post', 'card'],
	reddit: ['post', 'card'],
};

const SIZE = {
	post: { w: 1200, h: 627 },
	card: { w: 1080, h: 1080 },
	flyer: { w: 1080, h: 1350 },
	story: { w: 1080, h: 1920 },
	cover: { w: 1080, h: 1920 },
	carousel: { w: 1080, h: 1080 },
};

const hash = (s) => Array.from(String(s)).reduce((h, c) => Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0, 2166136261);
const dayIndex = (date) => Math.floor(Date.parse(String(date) + 'T00:00:00Z') / 86400000) || 0;
const xml = (s) =>
	String(s || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');

function catalog() {
	const field = Object.keys(E.TOPICS || {}).map((topic) => ({
		id: topic,
		topic,
		related: PRODUCT.filter((p) => p.related.includes(topic)).map((p) => p.topic),
	}));
	return field.concat(PRODUCT);
}

function parseTrends(input) {
	const raw = typeof input === 'string' ? input.split(',') : Array.isArray(input) ? input : (input && input.tags) || [];
	const seen = new Set();
	return raw
		.map((row, i) => {
			const item = typeof row === 'string' ? { tag: row } : row || {};
			const tag = String(item.tag || '')
				.replace(/^#/, '')
				.replace(/[^\w]/g, '')
				.slice(0, 40);
			return {
				tag,
				topic: item.topic || '',
				score: Number(item.score) > 0 ? Number(item.score) : Math.max(0.1, 1 - i / 100),
			};
		})
		.filter((row) => row.tag && !seen.has(row.tag.toLowerCase()) && seen.add(row.tag.toLowerCase()));
}

function trendFor(topic, trends) {
	const list = Array.isArray(trends) ? trends : [];
	const hit = list.find(
		(t) => t.topic && (t.topic === topic || (catalog().find((c) => c.topic === topic) || {}).related?.includes(t.topic))
	);
	return hit || list[0] || null;
}

function formatsFor(network) {
	return FORMAT_BY_NETWORK[network] || ['post', 'card'];
}

function pick(list, n) {
	return list[Math.abs(n) % list.length];
}

function tagsFor(network, topic, trend) {
	const limit = Tags.LIMITS[network] || (network === 'instagram' || network === 'instagram-story' ? 5 : 3);
	const related = (
		Tags.RELATED[topic] ||
		Tags.RELATED[topic === 'Accessibility' ? 'A11y' : topic === 'Performance' ? 'Perf' : ''] ||
		[]
	).slice();
	const out = [Tags.BRAND];
	if (trend && trend.tag) out.push('#' + trend.tag);
	related.forEach((tag) => {
		if (out.length < limit) out.push('#' + String(tag).replace(/^#/, ''));
	});
	return out.slice(0, limit);
}

function caption(row) {
	const hook = HOOKS[row.topic] || HOOKS.Tips;
	const trend = row.trend ? ' Today that sits next to #' + row.trend + '.' : '';
	const related = row.related && row.related.length ? ' Related: ' + row.related.slice(0, 3).join(', ') + '.' : '';
	const tags = (row.tags || []).join(' ');
	return (row.topic + '. ' + hook + trend + related + ' ' + (CTA[row.lang] || CTA.en) + (tags ? ' ' + tags : ''))
		.replace(/\s+/g, ' ')
		.trim();
}

function cardSvg(row) {
	const size = SIZE[row.format] || SIZE.card;
	const depth = row.dim === '3d';
	const title = xml(row.topic);
	const hook = xml((HOOKS[row.topic] || HOOKS.Tips).slice(0, 72));
	const meta = xml([row.network, row.format, row.dim, row.lang].join(' · '));
	const shift = depth ? 18 : 0;
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" width="${size.w}" height="${size.h}" viewBox="0 0 ${size.w} ${size.h}" role="img" aria-label="${title}">` +
		`<rect width="100%" height="100%" fill="#0b1220"/>` +
		(depth
			? `<polygon points="${40 + shift},${size.h - 80} ${size.w - 40 + shift},${size.h - 80} ${size.w - 70},${size.h - 40} ${70},${size.h - 40}" fill="#12203a"/>`
			: '') +
		`<rect x="${48 + shift}" y="${48 + shift}" width="${size.w - 96}" height="${size.h - 96}" rx="28" fill="#13233f" stroke="#7dd3fc" stroke-width="4"/>` +
		`<text x="${88 + shift}" y="${140 + shift}" fill="#7dd3fc" font-size="36" font-family="Georgia, serif">QA Lab · ${xml(row.dim.toUpperCase())}</text>` +
		`<text x="${88 + shift}" y="${240 + shift}" fill="#f8fafc" font-size="64" font-family="Georgia, serif">${title}</text>` +
		`<text x="${88 + shift}" y="${320 + shift}" fill="#cbd5e1" font-size="32" font-family="Georgia, serif">${hook}</text>` +
		`<text x="${88 + shift}" y="${size.h - 88}" fill="#94a3b8" font-size="28" font-family="Georgia, serif">${meta}</text>` +
		`</svg>`
	);
}

function draftRow(spec, nowIso) {
	const tags = tagsFor(spec.network, spec.topic, spec.trendRow);
	const row = {
		id: ['posts', spec.date, spec.network, spec.topic, spec.format, spec.dim, spec.lang].join('-').replace(/\s+/g, ''),
		kind: 'posts-scout',
		date: spec.date,
		network: spec.network,
		topic: spec.topic,
		related: spec.related || [],
		format: spec.format,
		dim: spec.dim,
		lang: spec.lang,
		trend: spec.trendRow ? spec.trendRow.tag : '',
		trendTopic: spec.trendRow ? spec.trendRow.topic : '',
		tags,
		status: 'draft',
		noPost: true,
		createdAt: nowIso,
	};
	row.caption = caption(row);
	row.card = { w: (SIZE[row.format] || SIZE.card).w, h: (SIZE[row.format] || SIZE.card).h, svg: cardSvg(row) };
	return row;
}

function planDay(opts) {
	const date = opts.date || new Date(opts.now || Date.now()).toISOString().slice(0, 10);
	const nowIso = new Date(opts.now || Date.now()).toISOString();
	const topics = catalog();
	const trends = parseTrends(opts.trends);
	const day = dayIndex(date);
	const lang = pick(LANGS, day);
	const drafts = [];
	const seen = new Set();
	const push = (spec) => {
		const row = draftRow(Object.assign({ date, lang }, spec), nowIso);
		if (seen.has(row.id)) return;
		seen.add(row.id);
		drafts.push(row);
	};

	topics.forEach((item, i) => {
		const network = pick(NETWORKS, day + i);
		const format = pick(formatsFor(network), day + i);
		const dim = (day + i) % 2 === 0 ? '2d' : '3d';
		push({
			network,
			topic: item.topic,
			related: item.related,
			format,
			dim,
			trendRow: trendFor(item.topic, trends),
		});
	});

	NETWORKS.forEach((network, i) => {
		if (drafts.some((d) => d.network === network)) return;
		const item = topics[(day + i) % topics.length];
		push({
			network,
			topic: item.topic,
			related: item.related,
			format: pick(formatsFor(network), day + i + 1),
			dim: i % 2 ? '3d' : '2d',
			trendRow: trendFor(item.topic, trends),
		});
	});

	['2d', '3d'].forEach((dim, i) => {
		if (drafts.some((d) => d.dim === dim)) return;
		const item = topics[(day + i) % topics.length];
		const network = pick(NETWORKS, day + i + 3);
		push({
			network,
			topic: item.topic,
			related: item.related,
			format: pick(formatsFor(network), i),
			dim,
			trendRow: trendFor(item.topic, trends),
		});
	});

	['card', 'flyer', 'story', 'cover', 'carousel', 'post'].forEach((format, i) => {
		if (drafts.some((d) => d.format === format)) return;
		const network = NETWORKS.find((n) => formatsFor(n).includes(format)) || pick(NETWORKS, i);
		const item = topics[(day + i + 2) % topics.length];
		push({
			network,
			topic: item.topic,
			related: item.related,
			format: formatsFor(network).includes(format) ? format : pick(formatsFor(network), i),
			dim: i % 2 ? '3d' : '2d',
			trendRow: trendFor(item.topic, trends),
		});
	});

	trends.slice(0, 3).forEach((trend, i) => {
		const topic = topics.find((t) => t.topic === trend.topic) || topics[(day + i) % topics.length];
		const network = pick(NETWORKS, day + i + 5);
		push({
			network,
			topic: topic.topic,
			related: topic.related,
			format: pick(formatsFor(network), day + i),
			dim: '3d',
			trendRow: trend,
			lang: pick(LANGS, day + i + 1),
		});
	});

	return { date, lang, drafts, topics: topics.map((t) => t.topic), networks: NETWORKS.slice(), trends };
}

function coverage(plan) {
	const drafts = plan.drafts || [];
	const topics = plan.topics || catalog().map((t) => t.topic);
	const networks = plan.networks || NETWORKS;
	const formats = [...new Set(Object.values(FORMAT_BY_NETWORK).flat())];
	const missing = {
		topics: topics.filter((t) => !drafts.some((d) => d.topic === t)),
		networks: networks.filter((n) => !drafts.some((d) => d.network === n)),
		formats: formats.filter((f) => !drafts.some((d) => d.format === f)),
		dims: ['2d', '3d'].filter((d) => !drafts.some((row) => row.dim === d)),
	};
	return {
		drafts: drafts.length,
		topics: topics.length,
		networks: networks.length,
		formats: formats.length,
		dims: { '2d': drafts.filter((d) => d.dim === '2d').length, '3d': drafts.filter((d) => d.dim === '3d').length },
		trends: [...new Set(drafts.map((d) => d.trend).filter(Boolean))].length,
		langs: [...new Set(drafts.map((d) => d.lang))],
		missing,
		ok: !missing.topics.length && !missing.networks.length && !missing.formats.length && !missing.dims.length,
	};
}

function slimDraft(row) {
	if (!row || typeof row !== 'object') return row;
	const card = row.card && typeof row.card === 'object' ? Object.assign({}, row.card) : row.card;
	if (card && typeof card === 'object') {
		delete card.svg;
		delete card.file;
	}
	return Object.assign({}, row, card ? { card } : {});
}

function rcloneCopy(from, to) {
	const r = spawnSync('rclone', ['copy', from, to, '-q'], { encoding: 'utf8', timeout: 5 * 60000 });
	if (r.error) return r.error.code === 'ENOENT' ? 'rclone is not installed' : r.error.message;
	return r.status === 0 ? '' : String(r.stderr || '').trim().split('\n').pop() || 'rclone exit ' + r.status;
}

/* Cards are rendered to a temp folder, copied to Drive, then removed, so nothing bulky stays on the Mac. */
function offloadCards(drafts, date, copy) {
	const rows = (Array.isArray(drafts) ? drafts : []).filter((row) => row && row.card && row.card.svg);
	const dir = MEDIA_ROOT + '/' + (date || 'undated');
	if (!rows.length) return { wrote: 0, dir, skipped: '' };
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'posts-scout-'));
	try {
		const names = rows.map((row) => String(row.id || 'card').replace(/[^\w.-]+/g, '-') + '.svg');
		rows.forEach((row, i) => fs.writeFileSync(path.join(tmp, names[i]), row.card.svg));
		const error = (copy || rcloneCopy)(tmp, dir);
		if (error) return { wrote: 0, dir: '', skipped: 'cards were not saved to Google Drive: ' + error };
		rows.forEach((row, i) => {
			row.card.file = dir + '/' + names[i];
		});
		return { wrote: rows.length, dir, skipped: '' };
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
}

function mergeQueue(prior, next, keepDate) {
	const kept = (Array.isArray(prior) ? prior : []).filter(
		(row) => row && row.id && (row.status !== 'draft' || row.edited || (keepDate && row.date !== keepDate))
	);
	const have = new Set(kept.map((row) => row.id));
	const fresh = (next || []).filter((row) => row && row.id && !have.has(row.id));
	return fresh.concat(kept).slice(0, MAX_QUEUE);
}

function buildReport(plan, now) {
	const cov = coverage(plan);
	const at = new Date(now || Date.now()).toISOString();
	return {
		at,
		date: plan.date,
		noPost: true,
		drafts: cov.drafts,
		topics: cov.topics,
		networks: cov.networks,
		formats: cov.formats,
		dims: cov.dims,
		trends: cov.trends,
		langs: cov.langs,
		missing: cov.missing,
		ok: cov.ok,
		staleAfter: new Date((now || Date.now()) + STALE_MS).toISOString(),
		summary:
			cov.drafts +
			' draft' +
			(cov.drafts === 1 ? '' : 's') +
			' · ' +
			cov.topics +
			' topics · ' +
			cov.networks +
			' networks · ' +
			cov.dims['2d'] +
			' 2D / ' +
			cov.dims['3d'] +
			' 3D · ' +
			cov.trends +
			' trend' +
			(cov.trends === 1 ? '' : 's') +
			(cov.ok ? '' : ' · coverage gaps'),
	};
}

function readJson(file, fallback) {
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'));
	} catch (_) {
		return fallback;
	}
}

function loadTrends(file) {
	const data = readJson(file || TRENDING_FILE, null);
	if (!data) return [];
	const age = data.date ? (Date.now() - Date.parse(data.date + 'T00:00:00Z')) / 86400000 : 0;
	if (age > MAX_AGE_DAYS) return [];
	return parseTrends(data);
}

const arg = (argv, name) => {
	const i = argv.indexOf('--' + name);
	return i > -1 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : '';
};

async function main(argv) {
	const now = Date.now();
	const date = arg(argv, 'date') || new Date(now).toISOString().slice(0, 10);
	const trends = arg(argv, 'trends') ? loadTrends(arg(argv, 'trends')) : loadTrends(TRENDING_FILE);
	const plan = planDay({ date, now, trends });
	const report = buildReport(plan, now);
	const out = arg(argv, 'out') || QUEUE_FILE;
	const payload = { at: report.at, date, noPost: true, report, drafts: plan.drafts };
	if (argv.includes('--dry-run')) {
		console.log(report.summary);
		plan.drafts
			.slice(0, 8)
			.forEach((row) =>
				console.log(row.network + ' · ' + row.topic + ' · ' + row.format + ' · ' + row.dim + ': ' + row.caption)
			);
		console.log('posts scout: dry run, nothing written, none posted');
		return 0;
	}
	const Learn = require('../functions/scout-learn');
	const learned = Learn.learnFile(
		'posts',
		{
			drafts: report.drafts,
			topics: report.topics,
			networks: report.networks,
			formats: report.formats,
			d2: report.dims['2d'],
			d3: report.dims['3d'],
			trends: report.trends,
			missingTopics: report.missing.topics.length,
			missingNetworks: report.missing.networks.length,
			ok: report.ok,
		},
		now
	);
	if (learned.asked.length) console.log('posts scout asks Carlos: ' + learned.asked.map((q) => q.text).join(' | '));
	const prior = readJson(out, {});
	payload.drafts = mergeQueue(prior.drafts || [], plan.drafts, date);
	const media = offloadCards(payload.drafts, date);
	payload.drafts = payload.drafts.map(slimDraft);
	payload.media = { dir: media.dir, wrote: media.wrote, skipped: media.skipped };
	if (media.skipped) console.log('posts scout: ' + media.skipped);
	else console.log('posts scout: wrote ' + media.wrote + ' cards to ' + media.dir);
	fs.mkdirSync(path.dirname(out), { recursive: true });
	fs.writeFileSync(out, JSON.stringify(payload, null, 1) + '\n');
	await Learn.syncFile('posts').catch(() => null);
	console.log('posts scout: ' + report.summary + ' in ' + path.relative(ROOT, out) + '; none posted');
	return 0;
}

if (require.main === module)
	main(process.argv.slice(2)).then(
		(code) => process.exit(code),
		(e) => {
			console.error('posts scout: ' + (e && e.message));
			process.exit(1);
		}
	);

module.exports = {
	NETWORKS,
	LANGS,
	PRODUCT,
	FORMAT_BY_NETWORK,
	STALE_MS,
	catalog,
	parseTrends,
	planDay,
	coverage,
	mergeQueue,
	slimDraft,
	offloadCards,
	buildReport,
	cardSvg,
	MEDIA_ROOT,
	caption,
	tagsFor,
};
