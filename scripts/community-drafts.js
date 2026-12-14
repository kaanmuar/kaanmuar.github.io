#!/usr/bin/env node
/* Human-gated draft queue for Hacker News, Lobsters, Stack Exchange, and Zenn (#5184, #1988).

     node scripts/community-drafts.js [--dry-run]

   Reads hub feeds only; never posts to a network. Writes assets/social/community-drafts.json and, for Zenn,
   markdown files under assets/social/zenn-drafts/. Carlos reviews and submits manually. */

const fs = require('fs');
const path = require('path');
const { hubUrl } = require('./hub-gate');
const { feedPosts, articles, eligible, due } = require('./qiita-queue');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'assets/social/community-drafts.json');
const ZENN_DIR = path.join(ROOT, 'assets/social/zenn-drafts');
const CAP = 3;
const HASHTAG = /#([\p{L}\p{N}_]+)/gu;
const URL_RE = /https?:\/\/[^\s<>]+/g;
const LOBSTER_TAGS = ['testing', 'a11y', 'web'];
const TAG_HINTS = {
	testing: /\b(test|qa|playwright|cypress|selenium|jest)\b/i,
	a11y: /\b(a11y|accessib|wcag|aria|screen\s*reader)\b/i,
	web: /\b(web|frontend|html|css|seo|lighthouse)\b/i,
};
const SE_DISCLOSURE =
	'Disclosure: I maintain QA-lab URL Review, a tool that analyzes public web pages for QA and accessibility signals.';

function args() {
	return process.argv.includes('--dry-run');
}

const isTagLine = (line) => /^\s*#[\p{L}\p{N}_]/u.test(line) && line.replace(HASHTAG, '').trim() === '';

const prose = (text) =>
	String(text)
		.split('\n')
		.filter((line) => !isTagLine(line))
		.join('\n')
		.replace(URL_RE, '')
		.replace(HASHTAG, '')
		.trim();

function firstParagraph(text) {
	const block = prose(text).split(/\n\s*\n/)[0] || prose(text);
	return block.split('\n').join(' ').trim();
}

function questionShaped(text) {
	const head = prose(text).split(/\n/)[0] || '';
	if (/\?\s*$/.test(head.trim())) return true;
	const lower = head.toLowerCase();
	return (
		/^(how|why|what|when|where|can|should|is there|does)\b/.test(lower) ||
		/\b(how do|how can|what is the best way)\b/.test(lower)
	);
}

function lobsterTags(text) {
	const lower = prose(text).toLowerCase();
	const out = LOBSTER_TAGS.filter((tag) => TAG_HINTS[tag].test(lower));
	return out.length ? out : ['testing'];
}

function slugId(id) {
	return id.replace(/\//g, '-').replace(/[^a-zA-Z0-9_-]+/g, '-');
}

function readQueue() {
	try {
		const json = JSON.parse(fs.readFileSync(OUT, 'utf8'));
		return json && Array.isArray(json.drafts) ? json : { version: 1, drafts: [] };
	} catch (error) {
		if (error.code === 'ENOENT') return { version: 1, drafts: [] };
		throw error;
	}
}

function pendingByNetwork(drafts, network) {
	return drafts.filter((d) => d.network === network && d.status === 'pending');
}

function hasPost(drafts, network, postKey) {
	return drafts.some((d) => d.network === network && d.id === postKey);
}

function hnDraft(article) {
	const url = hubUrl(article.batch, article.slug);
	return {
		id: article.key,
		network: 'hn',
		kind: 'submit',
		title: 'Show HN: ' + article.title.replace(/^Show HN:\s*/i, ''),
		url,
		body: firstParagraph(article.text),
		tags: [],
		why: 'Newest eligible hub ' + article.kind + ' (' + article.date + ')',
		status: 'pending',
	};
}

function lobstersDraft(article) {
	const url = hubUrl(article.batch, article.slug);
	return {
		id: article.key,
		network: 'lobsters',
		kind: 'submit',
		title: article.title,
		url,
		body: firstParagraph(article.text),
		tags: lobsterTags(article.text),
		why: 'Newest eligible hub ' + article.kind + ' (' + article.date + ')',
		status: 'pending',
	};
}

function stackDraft(article) {
	const url = hubUrl(article.batch, article.slug);
	const problem = firstParagraph(article.text);
	return {
		id: article.key,
		network: 'stackexchange',
		kind: 'answer',
		title: 'Draft answer outline: ' + article.title,
		url,
		body:
			'Question-shaped takeaway from hub post ' +
			article.id +
			':\n\n' +
			problem +
			'\n\nSuggested outline:\n1. Restate the constraint in plain terms.\n2. Point to the public signals the page already exposes (headers, markup, links).\n3. Give one concrete check a reader can run today.\n4. Note limits (no login, no load test) if relevant.\n\n' +
			SE_DISCLOSURE,
		tags: tagsFromText(article.text),
		why: 'Post reads as a problem statement; answer only after human review',
		status: 'pending',
	};
}

function tagsFromText(text) {
	const found = [...String(text).matchAll(HASHTAG)].map((m) => m[1]);
	return [...new Set(found)].slice(0, 5);
}

function zennMarkdown(article) {
	const tagLine = tagsFromText(article.text).join(', ') || 'QA, Web';
	return (
		'---\n' +
		'title: ' +
		article.title +
		'\n' +
		'published: false\n' +
		'topic: qa\n' +
		'type: tech\n' +
		'emoji: 🧪\n' +
		'tags: ' +
		tagLine +
		'\n' +
		'---\n\n' +
		article.text
			.split('\n')
			.filter((line) => line.trim() && !(/^\s*#/.test(line) && line.replace(HASHTAG, '').trim() === ''))
			.join('\n\n') +
		'\n\n---\n\n' +
		'Originally on the [QA-lab URL Review hub](' +
		hubUrl(article.batch, article.slug) +
		').\n'
	);
}

function zennDraft(article, file) {
	return {
		id: article.key,
		network: 'zenn',
		kind: 'article',
		title: article.title,
		url: 'file://' + file,
		body: file,
		tags: tagsFromText(article.text),
		why: 'Markdown draft for Zenn (published: false); human publishes',
		status: 'pending',
	};
}

function buildCandidates(now) {
	const list = due(articles(feedPosts()).filter(eligible), now);
	return list;
}

function mergeDrafts(existing, candidates, { live, zennFiles }) {
	const drafts = existing.drafts
		.filter((d) => d.status !== 'pending')
		.concat(existing.drafts.filter((d) => d.status === 'pending'));
	const add = (network, make) => {
		let room = CAP - pendingByNetwork(drafts, network).length;
		if (room <= 0) return;
		for (const article of candidates) {
			if (room <= 0) break;
			if (hasPost(drafts, network, article.key)) continue;
			if (network === 'stackexchange' && !questionShaped(article.text)) continue;
			const row = make(article);
			if (network === 'zenn') {
				const slug = slugId(article.key);
				const file = path.join(ZENN_DIR, slug + '.md');
				row.url = path.relative(ROOT, file);
				row.body = row.url;
				if (live) {
					fs.mkdirSync(ZENN_DIR, { recursive: true });
					fs.writeFileSync(file, zennMarkdown(article));
					zennFiles.push(file);
				}
			}
			drafts.push(row);
			room -= 1;
		}
	};
	add('hn', hnDraft);
	add('lobsters', lobstersDraft);
	add('stackexchange', stackDraft);
	add('zenn', zennDraft);
	return drafts;
}

function printDrafts(drafts) {
	drafts.forEach((d) => {
		console.log('\n=== ' + d.network + ' ' + d.kind + ' ' + d.id);
		console.log('title: ' + d.title);
		console.log('url: ' + d.url);
		if (d.tags.length) console.log('tags: ' + d.tags.join(', '));
		console.log('why: ' + d.why);
		console.log('---\n' + (d.network === 'zenn' ? '(zenn markdown file)' : d.body));
	});
}

function main() {
	const dry = args();
	const now = Date.now();
	const existing = readQueue();
	const candidates = buildCandidates(now);
	const zennFiles = [];
	const drafts = mergeDrafts(existing, candidates, { live: !dry, zennFiles });
	const out = { version: 1, generatedAt: new Date(now).toISOString(), drafts };
	if (dry) {
		const added = drafts.filter(
			(d) => d.status === 'pending' && !existing.drafts.some((e) => e.id === d.id && e.network === d.network)
		);
		printDrafts(added.length ? added : drafts.filter((d) => d.status === 'pending'));
		console.log(
			'\ncommunity-drafts: dry-run, ' + drafts.filter((d) => d.status === 'pending').length + ' pending total'
		);
		return;
	}
	fs.mkdirSync(path.dirname(OUT), { recursive: true });
	fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
	console.log(
		'community-drafts: ' +
			drafts.filter((d) => d.status === 'pending').length +
			' pending' +
			(zennFiles.length ? ', ' + zennFiles.length + ' zenn file(s)' : '')
	);
}

if (require.main === module)
	try {
		main();
	} catch (error) {
		console.error(error);
		process.exit(1);
	}

module.exports = {
	CAP,
	prose,
	firstParagraph,
	questionShaped,
	lobsterTags,
	buildCandidates,
	mergeDrafts,
	hnDraft,
	lobstersDraft,
	stackDraft,
	zennMarkdown,
	readQueue,
};
