#!/usr/bin/env node
/* Posts Live Report write-ups and tips from the social hub to Qiita as private drafts (#5184).

     QIITA_TOKEN=... QIITA_TOKEN_ES=... node scripts/qiita-queue.js [--dry-run]

   Qiita takes markdown articles. Each review or tip becomes one draft (private: true) in its post language;
   Carlos publishes from Qiita when ready. EN technical posts go through the EN face; es/pt through the ES face
   when QIITA_TOKEN_ES is set. Other languages are skipped for now. Same hub window, prose floor, and per-day cap
   as dev.to (scripts/devto-queue.js).

   The ledger is assets/social/qiita.json. Without a token nothing posts. */

const fs = require('fs');
const path = require('path');
const ledger = require('./social-ledger');
const { createGate, hubUrl, bogotaDay } = require('./hub-gate');
const faceRoute = require('./face-route');
const { FACES } = require('./brand-kit/faces');

const ROOT = path.resolve(__dirname, '..');
const SITE = process.env.SITE || 'https://carlosandmunoz.com';
const API = 'https://qiita.com/api/v2';
const CHANNEL = 'qiita';
const KINDS = new Set(['review', 'tip']);
const MIN_PROSE = 300;
const PER_DAY = 1;
const WINDOW_DAYS = 7;
const FEEDS = ['en', 'es', 'pt', 'de', 'fr', 'it'];
const BRAND_TAGS = new Set(['qalab', 'qalaburlreview']);
const FALLBACK_TAGS = ['QA', 'Web'];
const HASHTAG = /#([\p{L}\p{N}_]+)/gu;
const URL_RE = /https?:\/\/[^\s<>]+/g;
const FOOTER = {
	en: 'First published on the [QA-lab URL Review social hub]({url}).',
	es: 'Publicado primero en el [hub social de QA-lab URL Review]({url}).',
	pt: 'Publicado primeiro no [hub social do QA-lab URL Review]({url}).',
};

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

function feedPosts(root = ROOT) {
	const seen = new Map();
	FEEDS.forEach((lang) => {
		const file = path.join(root, 'assets/social/feed' + (lang === 'en' ? '' : '-' + lang) + '.json');
		if (!fs.existsSync(file)) return;
		(JSON.parse(fs.readFileSync(file, 'utf8')).posts || []).forEach((post) => {
			if (post.id && !seen.has(post.id)) seen.set(post.id, post);
		});
	});
	return [...seen.values()];
}

function baseId(post, ids) {
	const sfx = '-' + post.lang;
	return post.lang !== 'en' && post.id.endsWith(sfx) && ids.has(post.id.slice(0, -sfx.length))
		? post.id.slice(0, -sfx.length)
		: post.id;
}

function articles(posts) {
	const ids = new Set(posts.map((post) => post.id));
	const groups = new Map();
	posts.forEach((post) => {
		const key = baseId(post, ids);
		if (!groups.has(key)) groups.set(key, []);
		groups.get(key).push(post);
	});
	return [...groups].map(([key, list]) => {
		const base = list.find((post) => post.id === key) || list[0];
		const want = base.clipLang || base.lang || 'en';
		const post = list.find((p) => p.lang === want) || base;
		const cut = post.id.indexOf('/');
		return {
			key,
			id: post.id,
			batch: post.id.slice(0, cut),
			slug: post.id.slice(cut + 1),
			lang: post.lang || 'en',
			kind: post.kind,
			date: post.date || '',
			title: post.title || '',
			text: post.text || '',
			image: post.image || '',
			alt: post.alt || post.title || '',
			held: !!post.held,
			urls: list.map((p) => hubUrl(p.id.slice(0, p.id.indexOf('/')), p.id.slice(p.id.indexOf('/') + 1))),
		};
	});
}

const prose = (text) =>
	String(text)
		.split('\n')
		.filter((line) => !isTagLine(line))
		.join('\n')
		.replace(URL_RE, '')
		.replace(HASHTAG, '')
		.trim();
const isTagLine = (line) => /^\s*#[\p{L}\p{N}_]/u.test(line) && line.replace(HASHTAG, '').trim() === '';

function eligible(article) {
	return KINDS.has(article.kind) && !article.held && article.title && [...prose(article.text)].length >= MIN_PROSE;
}

function due(list, now) {
	const today = bogotaDay(now);
	const first = bogotaDay(now - WINDOW_DAYS * 86400e3);
	return list
		.filter((a) => a.date && a.date <= today && a.date >= first)
		.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

function tags(text) {
	const found = [...String(text).matchAll(HASHTAG)]
		.map((m) => m[1])
		.filter((tag) => tag.length >= 2 && !BRAND_TAGS.has(tag.toLowerCase()));
	return [...new Set(found.concat(FALLBACK_TAGS))].slice(0, 5);
}

function qiitaLang(face, lang) {
	if (face === 'en') return lang === 'en';
	if (face === 'es') return lang === 'es' || lang === 'pt';
	return false;
}

const imageUrl = (image) => (/^https?:\/\//.test(image) ? image : SITE + '/' + String(image).replace(/^\//, ''));

const REPORT_PAGES = new Set(['es', 'pt']);
const link = (url, lang) => {
	const tagged = url.replace(/utm_source=[\w-]+/, 'utm_source=qiita');
	return REPORT_PAGES.has(lang)
		? tagged.replace(/\/qa-review\.html(?=[?#]|$)/, '/qa-review-' + lang + '.html')
		: tagged;
};

function mdLine(line, lang) {
	const out = [];
	let last = 0;
	for (const match of line.matchAll(URL_RE)) {
		out.push(escape(line.slice(last, match.index)), '[' + match[0] + '](' + link(match[0], lang) + ')');
		last = match.index + match[0].length;
	}
	out.push(escape(line.slice(last)));
	return out.join('');
}
const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function markdown(article) {
	const lines = String(article.text)
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line && !isTagLine(line))
		.map((line) => mdLine(line, article.lang));
	const hub = hubUrl(article.batch, article.slug) + '?utm_source=qiita&utm_medium=social&utm_campaign=' + article.batch;
	const card = article.image
		? '![' +
			String(article.alt)
				.replace(/[[\]\n]/g, ' ')
				.trim() +
			'](' +
			imageUrl(article.image) +
			')'
		: null;
	const body = lines.slice(0, 1).concat(card ? [card] : [], lines.slice(1));
	return body.join('\n\n') + '\n\n---\n\n' + (FOOTER[article.lang] || FOOTER.en).replace('{url}', hub) + '\n';
}

function payload(article) {
	return {
		title: article.title,
		body: markdown(article),
		tags: tags(article.text).map((name) => ({ name })),
		private: true,
		coediting: false,
	};
}

async function reply(res, label) {
	const json = await res.json().catch(() => ({}));
	if (!res.ok)
		throw new Error(
			label + ' ' + res.status + ': ' + String(json.message || json.error || JSON.stringify(json)).slice(0, 300)
		);
	return json;
}

function qiita(env = process.env, fetchImpl = fetch) {
	const token = env.QIITA_TOKEN || '';
	const call = async (method, route, body) =>
		reply(
			await fetchImpl(API + route, {
				method,
				headers: Object.assign(
					{
						Authorization: 'Bearer ' + token,
						Accept: 'application/json',
						'User-Agent': 'qa-lab-qiita-poster',
					},
					body ? { 'Content-Type': 'application/json' } : {}
				),
				body: body ? JSON.stringify(body) : undefined,
			}),
			'qiita ' + method + ' ' + route.split('?')[0]
		);
	return {
		ready: Boolean(token),
		async login() {
			const me = await call('GET', '/authenticated_user');
			return 'qiita.com/' + me.id;
		},
		async recent() {
			const list = await call('GET', '/authenticated_user/items?page=1&per_page=100');
			return (list || []).map((a) => ({
				id: a.id,
				url: a.url || 'https://qiita.com/items/' + a.id,
				body: a.body || '',
				at: a.created_at || '',
			}));
		},
		async post(body) {
			const a = await call('POST', '/items', body);
			return { id: a.id, url: a.url || 'https://qiita.com/items/' + a.id };
		},
	};
}

const sentAnywhere = (book, key) => (book.posts[key] || []).some((e) => e.channel === CHANNEL && e.result === 'sent');

function onAccount(recent, article) {
	const hub = hubUrl(article.batch, article.slug);
	return (
		recent.find(
			(r) =>
				(r.url && article.urls.some((u) => r.url.includes(u.split('/').slice(-2).join('/').replace('.html', '')))) ||
				article.urls.some((url) => r.body.includes(url)) ||
				r.body.includes(hub)
		) || null
	);
}

function print(face, article, body, why) {
	console.log(
		'\n=== dry-run qiita @' +
			FACES[face].handle +
			' ' +
			article.id +
			' (' +
			article.lang +
			', hub day ' +
			article.date +
			') ' +
			(why ? 'HELD: ' + why : 'hub ok')
	);
	if (why) return;
	console.log(
		'title: ' +
			body.title +
			'\ntags: ' +
			body.tags.map((t) => t.name).join(', ') +
			'\nprivate: ' +
			body.private +
			'\n---\n' +
			body.body
	);
}

async function run(face, client, list, book, { live, now, gate }) {
	const today = bogotaDay(now);
	const counts = { posted: 0, already: 0, held: 0, failed: 0, waiting: 0 };
	const todo = due(list, now).filter((a) => !sentAnywhere(book, a.key));
	if (!todo.length) return counts;
	const mine = (e) =>
		e.channel === CHANNEL && e.profile === client.profile && e.result === 'sent' && e.at && bogotaDay(e.at) === today;
	let room = PER_DAY - Object.values(book.posts).flat().filter(mine).length;
	const recent = live ? await client.recent() : [];
	const record = (a, entry) =>
		ledger.record(
			book,
			a.key,
			Object.assign({ channel: CHANNEL, profile: client.profile, checked: new Date(now).toISOString() }, entry)
		);
	for (const a of todo) {
		if (room <= 0) {
			counts.waiting += 1;
			continue;
		}
		const there = onAccount(recent, a);
		if (there) {
			counts.already += 1;
			const at = there.at || new Date(now).toISOString();
			record(a, { id: String(there.id), url: there.url, at, result: 'sent' });
			if (bogotaDay(at) === today) room -= 1;
			continue;
		}
		const at = new Date(now).toISOString();
		const hub = await gate(a.batch, a.slug, { date: a.date }, at);
		const body = payload(a);
		if (!live) {
			print(face, a, body, hub.why);
			if (hub.why) counts.held += 1;
			else {
				counts.posted += 1;
				room -= 1;
			}
			continue;
		}
		if (hub.why) {
			counts.held += 1;
			console.log('held qiita ' + a.id + ' - Hub first: ' + hub.why);
			record(a, { at, result: 'failed', error: 'Hub first: ' + hub.why });
			continue;
		}
		try {
			const r = await client.post(body);
			counts.posted += 1;
			room -= 1;
			console.log('posted qiita ' + a.id + ' ' + r.url);
			record(a, { id: String(r.id), url: r.url, at, result: 'sent' });
		} catch (error) {
			counts.failed += 1;
			console.log('failed qiita ' + a.id + ' - ' + error.message);
			record(a, { at, result: 'failed', error: error.message.split('\n')[0] });
			break;
		}
	}
	return counts;
}

async function main() {
	const opts = args();
	const live = !opts['dry-run'];
	const book = ledger.read(ledger.QIITA);
	const before = JSON.stringify(book);
	const gate = createGate();
	const now = Date.now();
	let broken = false;
	const sets = Object.keys(FACES).map((set) => ({ set, client: qiita(faceRoute.faceEnv(set)) }));
	const anyKey = sets.some((s) => s.client.ready);
	const clients = [];
	for (const { set, client } of sets) {
		if (!live) {
			if (client.ready || !anyKey)
				clients.push({ face: set, client: Object.assign(client, { profile: 'qiita.com/' + FACES[set].handle }) });
			continue;
		}
		if (!client.ready) continue;
		try {
			client.profile = await client.login();
		} catch (error) {
			broken = true;
			console.log('qiita: ' + error.message);
			continue;
		}
		const face = faceRoute.accountFace(client.profile);
		if (!face || clients.some((c) => c.face === face)) {
			broken = true;
			console.log(
				'qiita: ' +
					client.profile +
					(face
						? ' is held by two keys; the first posts'
						: " is no face's account (scripts/brand-kit/faces.js), skipped")
			);
			continue;
		}
		clients.push({ face, client });
	}
	if (!clients.length) {
		console.log('qiita: no token connected, skipped');
		if (broken) process.exit(1);
		return;
	}
	if (!live && !anyKey) console.log("qiita: no token set, so each face's drafts show as if both faces had their token");
	const connected = new Set(clients.map((c) => c.face));
	const list = articles(feedPosts()).filter(eligible);
	for (const { face, client } of clients) {
		const label = 'qiita @' + FACES[face].handle;
		try {
			const c = await run(
				face,
				client,
				list.filter((a) => faceRoute.route(a.lang, connected) === face && qiitaLang(face, a.lang)),
				book,
				{ live, now, gate }
			);
			console.log(
				'\n' +
					label +
					': ' +
					c.posted +
					(live ? ' posted, ' : ' would post, ') +
					c.already +
					' already on the account, ' +
					c.held +
					' held, ' +
					c.failed +
					' failed, ' +
					c.waiting +
					' more from the last ' +
					WINDOW_DAYS +
					' days wait their turn'
			);
			if (c.failed) broken = true;
		} catch (error) {
			broken = true;
			console.log(label + ': ' + error.message);
		}
	}
	if (live && JSON.stringify(book) !== before) ledger.write(ledger.QIITA, book);
	if (broken) process.exit(1);
}

if (require.main === module)
	main().catch((error) => {
		console.error(error);
		process.exit(1);
	});

module.exports = {
	MIN_PROSE,
	PER_DAY,
	WINDOW_DAYS,
	feedPosts,
	articles,
	eligible,
	due,
	tags,
	qiitaLang,
	markdown,
	payload,
	qiita,
	run,
	onAccount,
};
