#!/usr/bin/env node
/* Community post packs for DEV / Qiita / HN / Lobsters / SE / Zenn (#5184).

     node scripts/community-compose.js [--post <batch/slug>] [--json] [--ai]

   Builds network-ready titles, tags, bodies, JP review notes, and media refs from hub
   articles. Deterministic by default (CI-safe). With --ai and GEMINI_API_KEY, polishes
   one EN alt-title via Gemini Flash (same pattern as live-report-countries.js). */

const fs = require('fs');
const path = require('path');
const https = require('https');
const { hubUrl } = require('./hub-gate');
const { feedPosts, articles, eligible } = require('./qiita-queue');
const drafts = require('./community-drafts');

const ROOT = path.resolve(__dirname, '..');
const SITE = process.env.SITE || 'https://carlosandmunoz.com';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';

function args() {
	const out = {};
	const argv = process.argv.slice(2);
	for (let i = 0; i < argv.length; i += 1) {
		const key = argv[i].replace(/^--/, '');
		const next = argv[i + 1];
		if (next === undefined || next.startsWith('--')) out[key] = true;
		else {
			out[key] = next;
			i += 1;
		}
	}
	return out;
}

function cardPath(article) {
	if (article.image) {
		const fromFeed = String(article.image).replace(/^\//, '');
		if (fs.existsSync(path.join(ROOT, fromFeed))) return fromFeed;
	}
	const rel = path.join('media/social-posts', article.batch, 'feed', article.slug + '.jpg');
	const full = path.join(ROOT, rel);
	return fs.existsSync(full) ? rel : null;
}

function clipHint(article) {
	const rel = path.join('media/social-posts', article.batch, 'clips');
	const full = path.join(ROOT, rel);
	if (!fs.existsSync(full)) return null;
	return 'Release clip for ' + article.batch + '/' + article.slug + ' (see social-release / CLIP_BASE)';
}

function altTitles(article) {
	const base = String(article.title || '').trim();
	const plain = base.replace(/^Show HN:\s*/i, '');
	return {
		hub: base,
		hn: 'Show HN: ' + plain,
		lobsters: plain,
		devto: plain,
		qiita: plain,
		zenn: plain,
		stackexchange: 'How to check: ' + plain.replace(/\?$/, ''),
		short: plain.length > 72 ? plain.slice(0, 69) + '…' : plain,
	};
}

function tagPack(article) {
	const fromText = drafts.lobsterTags(article.text || '');
	const hash = [...String(article.text || '').matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1]);
	const uniq = [...new Set(hash.concat(fromText))];
	return {
		qiita: (uniq.slice(0, 5).length ? uniq.slice(0, 5) : ['QA', 'Web']).map((t) =>
			t.replace(/[^a-zA-Z0-9_\u3040-\u30ff\u4e00-\u9fff]/g, '')
		),
		devto: uniq
			.map((t) => t.toLowerCase().replace(/[^a-z0-9]/g, ''))
			.filter((t) => t.length >= 2 && t.length <= 30)
			.slice(0, 4),
		lobsters: fromText.length ? fromText : ['testing'],
		zenn: uniq.slice(0, 5).join(', ') || 'QA, Web',
		hn: [],
		stackexchange: uniq.slice(0, 5),
	};
}

function jpReviewNote(article) {
	return (
		'JP review before publish: keep technical terms (HSTS, CSP, Lighthouse) in Latin script; ' +
		'tone = です/ます; do not invent scores. Hub: ' +
		hubUrl(article.batch, article.slug)
	);
}

function bodyPack(article) {
	const para = drafts.firstParagraph(article.text || '');
	const url = hubUrl(article.batch, article.slug);
	return {
		hn: para,
		lobsters: para,
		stackexchange:
			'Question-shaped takeaway:\n\n' +
			para +
			'\n\nOutline:\n1. Restate the constraint.\n2. Point to public signals.\n3. One concrete check.\n4. Limits.\n\n' +
			'Disclosure: I maintain QA-lab URL Review, a tool that analyzes public web pages for QA and accessibility signals.',
		zennFileHint: 'assets/social/zenn-drafts/' + article.key.replace(/\//g, '-') + '.md',
		hub: url,
		cta: SITE + '/qa-review.html',
	};
}

function packFor(article, extras = {}) {
	const card = cardPath(article);
	const clip = clipHint(article);
	return {
		id: article.key,
		kind: article.kind,
		lang: article.lang || 'en',
		date: article.date,
		titles: altTitles(article),
		tags: tagPack(article),
		bodies: bodyPack(article),
		jpReview: jpReviewNote(article),
		media: {
			card: card,
			clip: clip,
			brand: {
				en: 'media/community-networks/en',
				es: 'media/community-networks/es',
			},
		},
		analytics: {
			ledgerKeys: ['devto', 'qiita'],
			humanQueue: 'community-drafts',
		},
		ai: extras.ai || null,
	};
}

function secret(name) {
	return String(process.env[name] || '').trim();
}

function geminiPolish(title) {
	const key = secret('GEMINI_API_KEY');
	if (!key) return Promise.resolve(null);
	const prompt =
		'Rewrite this developer-community article title in under 90 characters. Keep facts. No clickbait. Return only the title.\n\n' +
		title;
	const body = JSON.stringify({
		contents: [{ role: 'user', parts: [{ text: prompt }] }],
	});
	const url =
		'https://generativelanguage.googleapis.com/v1beta/models/' +
		GEMINI_MODEL +
		':generateContent?key=' +
		encodeURIComponent(key);
	return new Promise((resolve) => {
		const req = https.request(
			url,
			{ method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
			(res) => {
				let raw = '';
				res.on('data', (c) => (raw += c));
				res.on('end', () => {
					try {
						const json = JSON.parse(raw);
						const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
						resolve(
							text
								? String(text)
										.trim()
										.replace(/^["']|["']$/g, '')
								: null
						);
					} catch {
						resolve(null);
					}
				});
			}
		);
		req.on('error', () => resolve(null));
		req.setTimeout(12000, () => {
			req.destroy();
			resolve(null);
		});
		req.write(body);
		req.end();
	});
}

async function compose({ post, ai } = {}) {
	const list = articles(feedPosts())
		.filter(eligible)
		.sort((a, b) => String(b.date).localeCompare(String(a.date)));
	let picked = list;
	if (post) {
		picked = list.filter((a) => a.key === post || a.id === post);
		if (!picked.length) throw new Error('post not found or ineligible: ' + post);
	} else {
		picked = list.slice(0, 5);
	}
	const packs = [];
	for (const article of picked) {
		const extras = {};
		if (ai) {
			const polished = await geminiPolish(article.title);
			if (polished) extras.ai = { altTitle: polished, model: GEMINI_MODEL };
		}
		packs.push(packFor(article, extras));
	}
	return packs;
}

async function main() {
	const opts = args();
	const packs = await compose({ post: opts.post, ai: !!opts.ai });
	if (opts.json) {
		process.stdout.write(JSON.stringify({ version: 1, packs }, null, 2) + '\n');
		return;
	}
	packs.forEach((p) => {
		console.log('\n=== ' + p.id + ' (' + p.kind + ', ' + p.lang + ')');
		console.log('titles.hn: ' + p.titles.hn);
		console.log('tags.qiita: ' + p.tags.qiita.join(', '));
		console.log('card: ' + (p.media.card || '(missing)'));
		if (p.ai) console.log('ai.altTitle: ' + p.ai.altTitle);
		console.log('jp: ' + p.jpReview);
	});
	console.log('\ncommunity-compose: ' + packs.length + ' pack(s)');
}

if (require.main === module)
	main().catch((error) => {
		console.error(error);
		process.exit(1);
	});

module.exports = {
	altTitles,
	tagPack,
	jpReviewNote,
	bodyPack,
	packFor,
	cardPath,
	compose,
};
