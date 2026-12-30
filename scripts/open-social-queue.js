#!/usr/bin/env node
/* Posts each rendered social batch to Bluesky, Mastodon, Threads, Instagram and the Telegram channel through their own
   APIs (#1621, #526, #2606). Buffer's free plan has no room for them, and none needs it.

     BLUESKY_HANDLE=... BLUESKY_APP_PASSWORD=... MASTODON_URL=https://mastodon.social MASTODON_TOKEN=... \
     THREADS_TOKEN=... INSTAGRAM_USER_ID=... FACEBOOK_PAGE_TOKEN=... TELEGRAM_BOT_TOKEN=... TELEGRAM_CHANNEL=@qalab_live \
       node scripts/open-social-queue.js [--network <one of NETWORKS>] [--batch <name>] [--dry-run]

   Bluesky, Threads and Instagram cannot schedule a post, so no network is scheduled ahead: open-social.yml runs this
   every 30 minutes and it posts what has come due, at most PER_RUN per network a run (Telegram PER_RUN_TELEGRAM,
   #4661). Bluesky, Mastodon and Threads post each feed image with its x caption at the post's calendar.csv x slot;
   Instagram posts the feed image with its instagram caption at the instagram slot, and the story image at the
   instagram-story slot (ROUTES). Real Telegram channel Stories (#4667) post from the Mac engagement agent
   (WebK admin MTProto); open-social's telegram-story route is skipped in CI so it does not fall back to channel
   photos. A slot more than MISSED_MS old is left alone, so connecting a network does not flood it with the backlog.
   A network whose secrets are missing is skipped (Threads names THREADS_TOKEN when that is why). Threads Graph
   calls retry 5xx/429 via scripts/threads-api.js (#3841). Threads also uses its composer (scripts/threads-compose.js,
   #2701): a topic, the clip from the batch's release when it speaks the caption's language, polls in our reply under
   a quiz, GIFs, quotes, spoilers, location tags and long-form text.
   Bluesky, Mastodon, Telegram and Instagram use theirs (scripts/open-social-compose.js): videos and reels, polls,
   quotes and replies, content warnings and link cards, each falling back to the plain card.

   Telegram is one channel for every language (BRAND): it posts the feed image with the x caption at the x slot, each
   post in its own language, and records it in assets/social/telegram.json beside the Live Reports posts. The launch
   set (one <lang>/<topic>-captions.json per post) goes to every network but Mastodon (NO_LAUNCH).

   Each post goes to the face of its language (scripts/face-route.js, #2310): en/de/fr/it to @qalaburlreview with
   the secrets above, es/pt to @qaurlreview with the same names ending in _ES (BLUESKY_HANDLE_ES, ...). Each run
   logs every account in and gives it to the face whose handle it logs in as, whichever set holds it (#2332): the
   Threads token is @qaurlreview's, so en/de/fr/it skip Threads until @qalaburlreview has an account there. Until
   @qaurlreview has an account on a network, @qalaburlreview posts its languages there. A post sent from either
   face is not posted again.

   Every post goes into the ledger assets/social/open-social.json (scripts/social-ledger.js) as sent or failed. A
   failed post is tried again on the next run while its slot is within reach, and for FAILED_RETRY_MS more after the
   12h miss window so a transient Telegram URL-fetch miss (run 46334207422 / #4564) is not dropped forever. Before
   posting, each run reads the account's latest posts and skips a post one of them already links to, so a ledger that
   never reached main does not post twice. Hub first (scripts/hub-gate.js), as for Buffer and the Facebook Page.
   Exits 1 when a network refused a login or a post, after trying the rest. A post that went out on a plainer plan
   than its first (the card for a refused clip or poll) counts as posted, and the run's line and a GitHub Actions
   warning name it (#3006).

   Bluesky createRecord goes through scripts/bluesky-lex.js (@atproto/lex-client Client, MIT, Node >=22);
   PDS discovery uses extractPdsEndpoint from @atproto/lex-password-session. Other Bluesky XRPC stays plain
   fetch. Mastodon HTTP goes through masto 8.0.1 (MIT, Node >=22); compose plans and refusal fallbacks are
   unchanged. Do not auto-post from this module without --live / workflow secrets.

   Optional ActivityPub outbox (#3841): when SOCIAL_INBOX_AP_OUTBOX=1 and SOCIAL_INBOX_AP_ACTOR
   plus GOOGLE_APPLICATION_CREDENTIALS are set, each successful public Mastodon post also appends a
   Create(Note) into Firestore fediverse_outbox (functions/social-outbox.js). Off by default.

   Bluesky: an app password (Settings > Privacy and security > App passwords); BLUESKY_SERVICE when the account is
   not on bsky.social. Mastodon: the instance address and an application token with write:statuses, write:media and
   read:accounts, read:statuses (Preferences > Development > New application). Threads: a long-lived user token with
   threads_basic and threads_content_publish, plus threads_manage_replies for our replies and threads_location_tagging
   for places; it lasts 60 days, and scripts/meta-token.js renews it. Instagram: the
   professional account's id and the Facebook Page token with instagram_basic and instagram_content_publish
   (scripts/meta-token.js sets both). Threads and Instagram fetch the image from the site, so it must be live. */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
// Lazy: url-review-unit CI does not npm-install the repo (only critical-css on NODE_PATH).
// run-test-review.sh installs these when missing (#3841 / #4056 pattern).
const mastoApi = () => require('masto');
const extractPdsEndpoint = (...args) => require('@atproto/lex-password-session').extractPdsEndpoint(...args);
const blueskyLex = require('./bluesky-lex');
const ledger = require('./social-ledger');
const { createGate, withHubLink, hubUrl } = require('./hub-gate');
const faceRoute = require('./face-route');
const threadsCompose = require('./threads-compose');
const threadsApi = require('./threads-api');
const compose = require('./open-social-compose');
const socialClip = require('./social-clip');
const { FACES } = require('./brand-kit/faces');

const ROOT = path.resolve(__dirname, '..');
const SITE = process.env.SITE || 'https://carlosandmunoz.com';
const FFMPEG = fs.existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg';
const FFPROBE = FFMPEG.replace(/ffmpeg$/, 'ffprobe');
const GRAPH = 'https://graph.facebook.com/' + (process.env.FACEBOOK_GRAPH_VERSION || 'v23.0');
const BSKY_VIDEO = 'https://video.bsky.app';
const CLIPS =
	'https://github.com/' + (process.env.GITHUB_REPOSITORY || 'kaanmuar/kaanmuar.github.io') + '/releases/download/';
const PER_RUN = 4;
// Telegram clears the shared x-slot backlog faster once calendars are near-term (#4661).
const PER_RUN_TELEGRAM = 12;
// Channel boost Level 4 unlocks 4 stories/day; portrait story photos until MTProto Stories exist.
const TELEGRAM_STORIES_PER_DAY = 4;
const MISSED_MS = 12 * 3600e3;
// Extra window for posts already ledger-failed on this network (#4564); never-tried slots still stop at MISSED_MS.
const FAILED_RETRY_MS = 24 * 3600e3;
// The calendar.csv slot and the captions.json caption each network posts; a story carries no caption.
const ROUTES = {
	bluesky: { slot: 'x', caption: 'x' },
	mastodon: { slot: 'x', caption: 'x' },
	threads: { slot: 'x', caption: 'x' },
	instagram: { slot: 'instagram', caption: 'instagram' },
	'instagram-story': { slot: 'instagram-story', caption: null },
	telegram: { slot: 'x', caption: 'x' },
	'telegram-story': { slot: 'instagram-story', caption: null },
};
// Networks with one account for every language: each post goes out in its own language (#2606).
const BRAND = new Set(['telegram', 'telegram-story']);
// Networks whose ledger is their own file, shared with the Live Reports posts.
const LEDGERS = {
	telegram: 'assets/social/telegram.json',
	'telegram-story': 'assets/social/telegram.json',
};
// Networks that skip the launch set (#2606).
const NO_LAUNCH = new Set(['mastodon']);

function perRun(network) {
	if (network === 'telegram') return PER_RUN_TELEGRAM;
	if (network === 'telegram-story') return TELEGRAM_STORIES_PER_DAY;
	return PER_RUN;
}

/** How many telegram-story posts already went out on the UTC day of `now`. */
function telegramStoriesToday(book, now) {
	const day = new Date(now).toISOString().slice(0, 10);
	let n = 0;
	for (const entries of Object.values((book && book.posts) || {})) {
		for (const e of entries || []) {
			if (e.channel === 'telegram-story' && e.result === 'sent' && String(e.at || '').slice(0, 10) === day) n += 1;
		}
	}
	return n;
}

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

// calendar.csv times are Bogotá wall-clock (UTC-5, no daylight saving).
// Story density (#5334): same mergeStoryDensity as buffer-queue so open-social/own-post see second IG story slots.
function slots(dir, channel) {
	const when = {};
	const file = path.join(dir, 'calendar.csv');
	if (!fs.existsSync(file)) return when;
	const storyDensity = require('./story-density');
	let rows = storyDensity.rowsFromCsv(fs.readFileSync(file, 'utf8'));
	const capFile = path.join(dir, 'captions.json');
	if (fs.existsSync(capFile)) {
		try {
			const captions = JSON.parse(fs.readFileSync(capFile, 'utf8'));
			rows = storyDensity.mergeStoryDensity(rows, { batchDir: dir, captions });
		} catch (_) {
			/* keep raw calendar rows */
		}
	}
	rows.forEach((row) => {
		if (row.channel !== channel) return;
		when[row.slug] = {
			at: new Date(row.date + 'T' + row.time + ':00-05:00').getTime(),
			asset: (row.asset || '').trim(),
		};
	});
	return when;
}

const xSlots = (dir) => Object.fromEntries(Object.entries(slots(dir, 'x')).map(([slug, s]) => [slug, s.at]));

// The launch set has no captions.json: each post keeps <lang>/<topic>-captions.json, written in its own language.
const isLaunch = (dir) =>
	!fs.existsSync(path.join(dir, 'captions.json')) &&
	fs
		.readdirSync(dir)
		.some(
			(d) =>
				/^[a-z]{2}$/.test(d) &&
				fs.statSync(path.join(dir, d)).isDirectory() &&
				fs.readdirSync(path.join(dir, d)).some((f) => f.endsWith('-captions.json'))
		);

function allBatches(root = ROOT) {
	const dir = path.join(root, 'media/social-posts');
	return fs
		.readdirSync(dir)
		.filter(
			(name) =>
				/^[\w-]+$/.test(name) &&
				fs.existsSync(path.join(dir, name, 'calendar.csv')) &&
				(fs.existsSync(path.join(dir, name, 'captions.json')) || isLaunch(path.join(dir, name)))
		)
		.sort();
}

function captionsOf(dir, when) {
	if (fs.existsSync(path.join(dir, 'captions.json')))
		return JSON.parse(fs.readFileSync(path.join(dir, 'captions.json'), 'utf8'));
	return Object.fromEntries(
		Object.keys(when)
			.filter((slug) => fs.existsSync(path.join(dir, slug + '-captions.json')))
			.map((slug) => {
				const own = JSON.parse(fs.readFileSync(path.join(dir, slug + '-captions.json'), 'utf8'));
				return [
					slug,
					Object.assign(
						{ kind: 'launch', textLang: slug.split('/')[0], title: String(own.x || '').split('\n')[0] },
						own
					),
				];
			})
	);
}

function posts(batch, root = ROOT, network = 'bluesky') {
	const route = ROUTES[network];
	const dir = path.join(root, 'media/social-posts', batch);
	const when = slots(dir, route.slot);
	if (NO_LAUNCH.has(network) && isLaunch(dir)) return [];
	const captions = captionsOf(dir, when);
	const clips = faceRoute.voiced(batch, root);
	const channelSplit = require('./compare-channel-split');
	return Object.keys(captions)
		.filter(
			(slug) =>
				captions[slug].x &&
				!captions[slug].hold &&
				when[slug] &&
				(!route.caption || captions[slug][route.caption]) &&
				!channelSplit.skipQuizPublish(network, captions[slug])
		)
		.map((slug) => {
			const asset = when[slug].asset || 'feed/' + slug + '.jpg';
			const quiz = Object.keys(captions).find((other) => captions[other].answer === slug);
			const answer = captions[slug].answer && captions[captions[slug].answer];
			const clip = socialClip.fromBatch(batch, slug, captions[slug], clips);
			// Carousel / loop / story ride the batch Release with clips (#4643); feed stays on Pages.
			// Default CLIP_BASE to the batch release so Instagram stories work when story/ is
			// gitignored from Pages (404 on SITE) but uploaded as story-<slug>.jpg (#4959).
			const releaseBase = String(process.env.CLIP_BASE || CLIPS + batch).replace(/\/$/, '');
			const siteBase = SITE + '/media/social-posts/' + batch;
			const slides = [];
			for (let i = 1; i <= 10; i += 1) {
				const name = slug + '-' + String(i).padStart(2, '0') + '.jpg';
				const rel = 'carousel/' + name;
				if (!fs.existsSync(path.join(dir, rel))) break;
				slides.push({
					url: releaseBase ? releaseBase + '/carousel-' + name : siteBase + '/' + rel,
					file: path.join(dir, rel),
					alt: captions[slug].alt || captions[slug].title || '',
				});
			}
			// Compare channel-split (#3497): carousel nets use quiz+reveal feed cards when no audit carousel exists.
			if (slides.length < 2 && quiz && channelSplit.usesPairCarousel(network, slug, captions)) {
				const pair = channelSplit.pairSlides(siteBase, slug, captions);
				if (pair) {
					pair.forEach((s) =>
						slides.push({
							url: s.url,
							file: path.join(dir, 'feed', s.slug + '.jpg'),
							alt: s.alt,
						})
					);
				}
			}
			const cap = Object.assign({}, captions[slug]);
			if (quiz && channelSplit.usesPairCarousel(network, slug, captions)) {
				const merged = channelSplit.mergedCaption(network, cap, captions[quiz]);
				if (merged) {
					if (network === 'instagram') cap.instagram = merged;
					else if (network === 'bluesky' || network === 'mastodon') cap.x = merged;
				}
			}
			const loopRel = 'loop/' + slug + '.mp4';
			const loop =
				releaseBase && fs.existsSync(path.join(dir, loopRel)) ? { url: releaseBase + '/loop-' + slug + '.mp4' } : null;
			const mediaUrl =
				asset.startsWith('story/') && releaseBase
					? releaseBase + '/story-' + path.basename(asset)
					: siteBase + '/' + asset;
			const storyRel = 'story/' + slug + '.jpg';
			const storyFile = path.join(dir, storyRel);
			const story =
				network === 'telegram' && fs.existsSync(storyFile)
					? {
							url: releaseBase ? releaseBase + '/story-' + slug + '.jpg' : siteBase + '/' + storyRel,
							file: storyFile,
						}
					: null;
			return Object.assign(
				{
					batch,
					slug,
					cap,
					at: when[slug].at,
					image: path.join(dir, asset),
					url: mediaUrl,
					clip: clip || undefined,
				},
				slides.length >= 2 ? { slides } : {},
				loop ? { loop } : {},
				story ? { story } : {},
				quiz ? { quiz, quizCap: captions[quiz] } : {},
				answer ? { answerCap: answer } : {}
			);
		});
}

// Slots that have come and are not MISSED_MS old, oldest first.
function due(list, now) {
	return list.filter((post) => post.at <= now && now - post.at <= MISSED_MS).sort((a, b) => a.at - b.at);
}

/* Due slots for a live run: within MISSED_MS, or ledger-failed on this network within MISSED_MS + FAILED_RETRY_MS
   (#4564). Already-sent posts are skipped. Oldest first. */
function todoFor(network, list, book, now) {
	return list
		.filter((post) => {
			if (post.at > now) return false;
			const entries = (book && book.posts && book.posts[post.batch + '/' + post.slug]) || [];
			if (entries.some((e) => e.channel === network && e.result === 'sent')) return false;
			const age = now - post.at;
			if (age <= MISSED_MS) return true;
			const failed = entries.some((e) => e.channel === network && e.result === 'failed');
			return failed && age <= MISSED_MS + FAILED_RETRY_MS;
		})
		.sort((a, b) => a.at - b.at);
}

const marker = (post) => '/social/' + post.batch + '/' + post.slug + '.html';

// The x caption's own links are tagged utm_source=x. A face posts the caption in its own language when the hub
// has translated it (scripts/face-route.js captionFor, #2346). Threads carries a topic instead of the hashtags.
function caption(post, network, face = faceRoute.DEFAULT) {
	const key = (ROUTES[network] || ROUTES.bluesky).caption;
	if (!key) return '';
	const own = String(faceRoute.captionFor(post.cap, key, face));
	const tagged = key === 'x' ? own.replace(/utm_source=x\b/g, 'utm_source=' + network) : own;
	const text = network === 'threads' ? threadsCompose.withoutHashtags(tagged) : tagged;
	return withHubLink(text, { batch: post.batch, slug: post.slug, network });
}

// What a Threads post adds to its card (scripts/threads-compose.js): topic, clip, the quiz it answers, the long caption.
function threadsExtras(post, face, book) {
	const quiz =
		post.quiz &&
		(book.posts[post.batch + '/' + post.quiz] || []).find(
			(e) => e.channel === 'threads' && e.result === 'sent' && e.id
		);
	const long = post.cap.linkedin
		? String(faceRoute.captionFor(post.cap, 'linkedin', face)).replace(/utm_source=linkedin\b/g, 'utm_source=threads')
		: '';
	return {
		cap: post.cap,
		clip: post.clip,
		long,
		quote: quiz ? quiz.id : '',
		place: post.cap.place || '',
		topic: threadsCompose.topicOf(faceRoute.captionFor(post.cap, 'x', face), post.cap.cat || ''),
		hub: hubUrl(post.batch, post.slug) + '?utm_source=threads&utm_medium=social&utm_campaign=' + post.batch,
	};
}

const PLANS = {
	threads: threadsCompose.plans,
	bluesky: compose.bluesky,
	mastodon: compose.mastodon,
	telegram: compose.telegram,
	instagram: compose.instagram,
};

// What a post adds to its card on a network with a composer: the clip, both halves of a quiz, the quiz's own post there.
function extras(network, post, face, book) {
	if (network === 'threads') return threadsExtras(post, face, book);
	if (!PLANS[network]) return {};
	const quiz =
		post.quiz &&
		(book.posts[post.batch + '/' + post.quiz] || []).find((e) => e.channel === network && e.result === 'sent' && e.id);
	return {
		cap: post.cap,
		clip: post.clip,
		quizCap: post.quizCap,
		answerCap: post.answerCap,
		quote: quiz ? quiz.id : '',
		slides: post.slides || null,
		loop: post.loop || null,
		story: post.story || null,
		hub: hubUrl(post.batch, post.slug) + '?utm_source=' + network + '&utm_medium=social&utm_campaign=' + post.batch,
	};
}

/* Bluesky links only what a post's facets mark, by UTF-8 byte range. Only addresses with a scheme or a path are
   links: "robots.txt" and "llms.txt" look like hosts. */
const LINK = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/gi;
function facets(text) {
	const out = [];
	for (const match of text.matchAll(LINK)) {
		const url = match[0].replace(/[.,;:!?)\]…]+$/u, '');
		if (!/^https?:\/\//i.test(url) && !url.includes('/')) continue;
		const byteStart = Buffer.byteLength(text.slice(0, match.index));
		out.push({
			index: { byteStart, byteEnd: byteStart + Buffer.byteLength(url) },
			features: [{ $type: 'app.bsky.richtext.facet#link', uri: /^https?:\/\//i.test(url) ? url : 'https://' + url }],
		});
	}
	return out;
}

async function reply(res, label) {
	const json = await res.json().catch(() => ({}));
	const why = json.error && json.error.message ? json.error.message : json.message || json.error;
	if (!res.ok || (json.error && json.error.message)) {
		const graphError = json.error && typeof json.error === 'object' ? json.error : {};
		throw Object.assign(
			new Error(label + ' ' + res.status + ': ' + String(why || JSON.stringify(json)).slice(0, 300)),
			{ status: res.status, code: graphError.code, subcode: graphError.error_subcode }
		);
	}
	return json;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* A post that went out on a plainer plan than the first one its composer offered carries the plans the network
   refused before it, as refused: [{ uses, error }], so the run counts and warns about it (#3006). */
const refusal = (plan, error) => ({ uses: plan.uses, error: String(error.message).split('\n')[0] });
const sent = (result, refused) => (refused.length ? Object.assign(result, { refused }) : result);

// Bluesky and Mastodon take the clip's bytes; the release download redirects to GitHub's storage.
async function download(url) {
	const res = await fetch(url);
	if (!res.ok) throw new Error('no clip at ' + url + ' (' + res.status + ')');
	return Buffer.from(await res.arrayBuffer());
}

// The Graph APIs of Instagram and Threads, with the token as a parameter.
function graph(base, token, label) {
	return async (method, edge, params = {}) => {
		const qs = new URLSearchParams(Object.assign({}, params, { access_token: token || '' }));
		const res =
			method === 'GET'
				? await fetch(base + '/' + edge + '?' + qs)
				: await fetch(base + '/' + edge, { method, body: qs });
		return reply(res, label + ' ' + edge.split('/').pop());
	};
}

// Instagram and Threads fetch the image themselves: a slot whose image the site does not serve yet fails and is retried.
async function served(url) {
	const res = await fetch(url, { method: 'HEAD' }).catch(() => null);
	if (!res || !res.ok)
		throw Object.assign(new Error('the site does not serve ' + url + ' yet'), { missing: !!res && res.status === 404 });
}

/* GitHub's robots.txt disallows release downloads and Meta refuses a video_url its robots.txt blocks (#2728), so
   Threads and Instagram fetch the clip from the signed release-assets address the download redirects to, which
   lasts some minutes. null when the batch's release has no such clip. */
async function released(clip) {
	const res = await fetch(clip.url, { method: 'HEAD', redirect: 'manual' }).catch(() => null);
	if (!res) return null;
	if (res.status >= 300 && res.status < 400)
		return res.headers.get('location') ? Object.assign({}, clip, { url: res.headers.get('location') }) : null;
	return res.ok ? clip : null;
}

// A media container is ready once the network has fetched and processed the image or the clip.
async function ready(status, id, tries = 20, wait = 3000) {
	for (let i = 0; ; i += 1) {
		const s = await status(id);
		if (s === 'FINISHED') return;
		if (s === 'ERROR' || s === 'EXPIRED' || i === tries) throw new Error('media container ' + id + ' is ' + s);
		await sleep(wait);
	}
}

/* For a short while after FINISHED, Instagram can still answer media_publish with "Media ID is not available" (code 9007,
   subcode 2207027; #3003). That publish did not happen and a container publishes once at most, so asking again cannot
   post it twice; any other refusal fails as before. */
async function publish(call, ig, creation, tries = 4, wait = 8000) {
	for (let i = 1; ; i += 1) {
		try {
			return await call('POST', ig + '/media_publish', { creation_id: creation });
		} catch (error) {
			if (i === tries || !(error.subcode === 2207027 || /media id is not available/i.test(error.message))) throw error;
			console.log('Instagram media ' + creation + ' is not available yet, publishing again in ' + wait / 1000 + ' s');
			await sleep(wait);
		}
	}
}

function bluesky(env = process.env) {
	const service = (env.BLUESKY_SERVICE || 'https://bsky.social').replace(/\/$/, '');
	let session = null;
	const xrpc = async (method, { query, body, type } = {}) => {
		const headers = session ? { Authorization: 'Bearer ' + session.accessJwt } : {};
		if (body !== undefined) headers['Content-Type'] = type || 'application/json';
		const res = await fetch(service + '/xrpc/' + method + (query ? '?' + new URLSearchParams(query) : ''), {
			method: body === undefined ? 'GET' : 'POST',
			headers,
			body: body === undefined || type ? body : JSON.stringify(body),
		});
		return reply(res, 'Bluesky ' + method);
	};
	return {
		ready: Boolean(env.BLUESKY_HANDLE && env.BLUESKY_APP_PASSWORD),
		async login() {
			session = await xrpc('com.atproto.server.createSession', {
				body: { identifier: env.BLUESKY_HANDLE, password: env.BLUESKY_APP_PASSWORD },
			});
			return session.handle;
		},
		async recent() {
			const { feed } = await xrpc('app.bsky.feed.getAuthorFeed', {
				query: { actor: session.did, limit: '100', filter: 'posts_no_replies' },
			});
			return (feed || []).map(({ post }) => ({
				id: post.uri,
				text: JSON.stringify(post.record || {}),
				url: 'https://bsky.app/profile/' + session.handle + '/post/' + post.uri.split('/').pop(),
			}));
		},
		/* Tries each plan of scripts/open-social-compose.js, richest first. A media upload that fails, or a record
       Bluesky refuses as invalid (400), moves to the next plan; any other failure may have created the post, so it
       is not retried as a plainer one. */
		async post(args) {
			const { text, image, alt, lang } = args;
			const once = {};
			const get = (name, make) => once[name] || (once[name] = make());
			const imageBlob = async () =>
				(await xrpc('com.atproto.repo.uploadBlob', { body: fs.readFileSync(image), type: 'image/jpeg' })).blob;
			// The video service processes the clip before the post goes out, and stores it on our PDS with a service token.
			const video = async () => {
				const bytes = await download(args.clip.url);
				const pds = extractPdsEndpoint(session.didDoc);
				const { token } = await xrpc('com.atproto.server.getServiceAuth', {
					query: {
						aud: 'did:web:' + new URL(pds || service).host,
						lxm: 'com.atproto.repo.uploadBlob',
						exp: String(Math.floor(Date.now() / 1000) + 1800),
					},
				});
				const res = await fetch(
					BSKY_VIDEO +
						'/xrpc/app.bsky.video.uploadVideo?' +
						new URLSearchParams({ did: session.did, name: args.key.replace(/\W+/g, '-') + '.mp4' }),
					{
						method: 'POST',
						headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'video/mp4' },
						body: bytes,
					}
				);
				const first = await res.json().catch(() => ({}));
				let job = first.jobStatus || first;
				for (let i = 0; !job.blob; i += 1) {
					if (!job.jobId || job.state === 'JOB_STATE_FAILED' || i === 90)
						throw new Error('Bluesky video ' + (job.error || job.message || job.state || res.status));
					await sleep(2000);
					const status = await fetch(
						BSKY_VIDEO + '/xrpc/app.bsky.video.getJobStatus?jobId=' + encodeURIComponent(job.jobId)
					)
						.then((r) => r.json())
						.catch(() => ({}));
					job = Object.assign({ jobId: job.jobId }, status.jobStatus || { error: status.message || status.error });
				}
				const aspectRatio = compose.aspectOf(bytes);
				return Object.assign({ video: job.blob }, aspectRatio ? { aspectRatio } : {});
			};
			const quoted = async () => {
				const { posts } = await xrpc('app.bsky.feed.getPosts', { query: { uris: args.quote } });
				const p = (posts || [])[0];
				if (!p || !p.cid) throw new Error('Bluesky has no quiz post ' + args.quote);
				return { uri: p.uri, cid: p.cid };
			};
			const embeds = {
				image: async () => {
					// Compare channel-split (#3497): up to four stills (quiz + reveal).
					if (args.slides && args.slides.length >= 2) {
						const images = [];
						for (const slide of args.slides.slice(0, 4)) {
							const bytes =
								slide.file && fs.existsSync(slide.file) ? fs.readFileSync(slide.file) : await download(slide.url);
							const blob = (await xrpc('com.atproto.repo.uploadBlob', { body: bytes, type: 'image/jpeg' })).blob;
							images.push({ alt: slide.alt || alt, image: blob });
						}
						return { $type: 'app.bsky.embed.images', images };
					}
					return { $type: 'app.bsky.embed.images', images: [{ alt, image: await get('image', imageBlob) }] };
				},
				video: async () => Object.assign({ $type: 'app.bsky.embed.video', alt }, await get('video', video)),
				card: async () => {
					const lead = text.split('\n')[0];
					const title = compose.titleIn(args.cap, lang) || lead;
					return {
						$type: 'app.bsky.embed.external',
						external: {
							uri: args.hub,
							title,
							description: lead === title ? '' : lead,
							thumb: await get('image', imageBlob),
						},
					};
				},
			};
			const links = facets(text);
			let refused = null;
			const plainer = [];
			for (const plan of compose.bluesky(args)) {
				const record = { $type: 'app.bsky.feed.post', text, createdAt: new Date().toISOString(), langs: [lang] };
				if (links.length) record.facets = links;
				try {
					const media = await embeds[plan.media]();
					record.embed = plan.quote
						? {
								$type: 'app.bsky.embed.recordWithMedia',
								record: { $type: 'app.bsky.embed.record', record: await get('quote', quoted) },
								media,
							}
						: media;
				} catch (error) {
					refused = error;
					plainer.push(refusal(plan, error));
					console.log('Bluesky could not add ' + plan.uses.join(', ') + ' - ' + error.message);
					continue;
				}
				try {
					const { uri } = await blueskyLex.createFeedPost({
						service,
						did: session.did,
						accessJwt: session.accessJwt,
						record,
					});
					return sent(
						{
							id: uri,
							url: 'https://bsky.app/profile/' + session.handle + '/post/' + uri.split('/').pop(),
							uses: plan.uses,
						},
						plainer
					);
				} catch (error) {
					if (error.status !== 400) throw error;
					refused = error;
					plainer.push(refusal(plan, error));
					console.log('Bluesky refused ' + plan.uses.join(', ') + ' - ' + error.message);
				}
			}
			throw refused;
		},
		// putRecord replaces the whole profile record, so the name, bio and other fields are carried over from the current one.
		async profile({ avatar, banner }) {
			const current = await xrpc('com.atproto.repo.getRecord', {
				query: { repo: session.did, collection: 'app.bsky.actor.profile', rkey: 'self' },
			}).catch((error) => {
				if (/RecordNotFound|Could not locate record/i.test(error.message)) return null;
				throw error;
			});
			const record = Object.assign({ $type: 'app.bsky.actor.profile' }, current ? current.value : {});
			record.avatar = (
				await xrpc('com.atproto.repo.uploadBlob', { body: fs.readFileSync(avatar), type: 'image/jpeg' })
			).blob;
			record.banner = (
				await xrpc('com.atproto.repo.uploadBlob', { body: fs.readFileSync(banner), type: 'image/jpeg' })
			).blob;
			const body = { repo: session.did, collection: 'app.bsky.actor.profile', rkey: 'self', record };
			if (current && current.cid) body.swapRecord = current.cid;
			await xrpc('com.atproto.repo.putRecord', { body });
			return 'https://bsky.app/profile/' + session.handle;
		},
	};
}

function mastodon(env = process.env) {
	const base = String(env.MASTODON_URL || '').replace(/\/$/, '');
	const client =
		base && env.MASTODON_TOKEN ? mastoApi().createRestAPIClient({ url: base, accessToken: env.MASTODON_TOKEN }) : null;
	// masto throws MastoHttpError; the queue and the ledger read .status and the "Mastodon <route> <status>: <why>" line.
	const { MastoHttpError } = mastoApi();
	const call = async (route, run) => {
		try {
			return await run(client);
		} catch (error) {
			if (!(error instanceof MastoHttpError)) throw error;
			const why = error.message || error.description || 'request failed';
			throw Object.assign(new Error('Mastodon ' + route + ' ' + error.statusCode + ': ' + String(why).slice(0, 300)), {
				status: error.statusCode,
			});
		}
	};
	// A large image or a video is still processing when /api/v2/media answers; poll until it has a url. masto's own
	// 60 s poll is off (skipPolling) so a video keeps its three minutes and a stuck one is refused by this loop.
	const attach = async (params, tries, ms) => {
		let made = await call('/api/v2/media', (c) => c.v2.media.create({ ...params, skipPolling: true }));
		for (let i = 0; !made.url && i < tries; i += 1) {
			await sleep(ms);
			made = await call('/api/v1/media/' + made.id, (c) => c.v1.media.$select(made.id).fetch());
		}
		return made;
	};
	const publish = (body, key) =>
		call('/api/v1/statuses', (c) =>
			c.v1.statuses.create(body, { requestInit: { headers: { 'Idempotency-Key': key } } })
		);
	let me = null;
	return {
		ready: Boolean(base && env.MASTODON_TOKEN),
		async login() {
			me = await call('/api/v1/accounts/verify_credentials', (c) => c.v1.accounts.verifyCredentials());
			return me.acct + '@' + new URL(base).host;
		},
		async recent() {
			const list = await call('/api/v1/accounts/' + me.id + '/statuses', (c) =>
				c.v1.accounts.$select(me.id).statuses.list({ limit: 40, excludeReplies: true, excludeReblogs: true })
			);
			return list.map((status) => ({ id: status.id, text: status.content || '', url: status.url }));
		},
		/* Tries each plan of scripts/open-social-compose.js, richest first. A failed upload, or a status Mastodon refuses
       as invalid (422), moves to the next plan; any other failure is not retried as a plainer post. A large image or
       a video is still processing when /api/v2/media answers; the status needs its url. */
		async post(args) {
			const { text, image, alt, lang, key } = args;
			const uploads = {};
			// A File keeps its name through masto's multipart serializer (a bare Blob would go up as "blob").
			const card = () => new File([fs.readFileSync(image)], path.basename(image), { type: 'image/jpeg' });
			const upload = (kind) =>
				uploads[kind] ||
				(uploads[kind] = (async () => {
					const video = kind === 'video';
					const params = { description: alt };
					if (video) {
						params.file = new File([await download(args.clip.url)], path.basename(new URL(args.clip.url).pathname), {
							type: 'video/mp4',
						});
						params.thumbnail = card();
					} else params.file = card();
					const media = await attach(params, video ? 60 : 15, video ? 3000 : 2000);
					if (video && !media.url) throw new Error('Mastodon is still processing video ' + media.id);
					return media.id;
				})());
			let refused = null;
			const plainer = [];
			// Compare channel-split (#3497): quiz+reveal as a multi-image status when slides are present.
			if (args.slides && args.slides.length >= 2) {
				try {
					const ids = [];
					for (const slide of args.slides.slice(0, 4)) {
						const bytes =
							slide.file && fs.existsSync(slide.file) ? fs.readFileSync(slide.file) : await download(slide.url);
						const file = new File([bytes], path.basename(slide.file || slide.url || 'slide.jpg'), {
							type: 'image/jpeg',
						});
						ids.push((await attach({ file, description: slide.alt || alt }, 15, 2000)).id);
					}
					const status = await publish({ status: text, visibility: 'public', language: lang, media_ids: ids }, key);
					return sent({ id: status.id, url: status.url, uses: ['carousel', 'slides'] }, plainer);
				} catch (error) {
					refused = error;
					plainer.push(refusal({ uses: ['carousel', 'slides'] }, error));
					console.log('Mastodon could not add carousel, slides - ' + error.message);
				}
			}
			for (const plan of compose.mastodon(args)) {
				let body;
				try {
					body = Object.assign(
						{ visibility: 'public', language: lang },
						plan.status,
						plan.media ? { media_ids: [await upload(plan.media)] } : {}
					);
				} catch (error) {
					refused = error;
					plainer.push(refusal(plan, error));
					console.log('Mastodon could not add ' + plan.uses.join(', ') + ' - ' + error.message);
					continue;
				}
				try {
					const status = await publish(body, key);
					return sent({ id: status.id, url: status.url, uses: plan.uses }, plainer);
				} catch (error) {
					if (error.status !== 422) throw error;
					refused = error;
					plainer.push(refusal(plan, error));
					console.log('Mastodon refused ' + plan.uses.join(', ') + ' - ' + error.message);
				}
			}
			throw refused;
		},
		async profile({ avatar, banner }) {
			const jpeg = (file) => new File([fs.readFileSync(file)], path.basename(file), { type: 'image/jpeg' });
			const account = await call('/api/v1/accounts/update_credentials', (c) =>
				c.v1.accounts.updateCredentials({ avatar: jpeg(avatar), header: jpeg(banner) })
			);
			return account.url;
		},
	};
}

function threads(env = process.env) {
	const call = threadsApi.createCall(env.THREADS_TOKEN);
	// A token without threads_location_tagging finds no place, so the post goes without one.
	const places = new Map();
	const place = (name) => {
		if (!places.has(name)) {
			places.set(
				name,
				call('GET', 'location_search', { q: name.split(',')[0].trim(), fields: 'id,name,address,city,country' })
					.then(({ data }) => threadsCompose.pickLocation(name, data))
					.catch((error) => {
						console.log('Threads location search for ' + name + ' - ' + error.message);
						return '';
					})
			);
		}
		return places.get(name);
	};
	return {
		ready: threadsApi.ready(env),
		skipWhy: threadsApi.skipWhy(env),
		async login() {
			const me = await call('GET', 'me', { fields: 'id,username' });
			return 'threads.net/@' + me.username;
		},
		async recent() {
			const { data } = await call('GET', 'me/threads', { fields: 'id,text,permalink', limit: '100' });
			return (data || []).map((t) => ({ id: t.id, text: t.text || '', url: t.permalink || '' }));
		},
		/* Tries each plan of scripts/threads-compose.js, richest first, until Threads accepts a container. A refused
       publish is not retried as a plainer post: it may have gone out, and the next run finds it in recent(). */
		async post(args) {
			await served(args.url);
			const clip = args.clip && args.clip.lang === args.lang ? await released(args.clip) : null;
			const container = async (params) => {
				const box = await call('POST', 'me/threads', params);
				const video = params.media_type === 'VIDEO' || params.media_type === 'CAROUSEL';
				await ready(
					async (id) => (await call('GET', id, { fields: 'status' })).status,
					box.id,
					video ? 18 : 20,
					video ? 10000 : 3000
				);
				return box.id;
			};
			const location = args.place ? await place(args.place) : '';
			let creation = '';
			let uses = [];
			let reply = null;
			let refused = null;
			const plainer = [];
			for (const plan of threadsCompose.plans(Object.assign({}, args, { clip, location }))) {
				try {
					const params = Object.assign({}, plan.params);
					if (plan.items) {
						const children = [];
						for (const item of plan.items) children.push(await container(item));
						params.children = children.join(',');
					}
					creation = await container(params);
					uses = plan.uses;
					reply = plan.reply || null;
					break;
				} catch (error) {
					refused = error;
					plainer.push(refusal(plan, error));
					console.log('Threads refused ' + plan.uses.join(', ') + ' - ' + error.message);
				}
			}
			if (!creation) throw refused;
			const { id } = await call('POST', 'me/threads_publish', { creation_id: creation });
			const { permalink } = await call('GET', id, { fields: 'permalink' }).catch(() => ({}));
			// The post is out: a reply that fails costs only the reply.
			for (const answer of reply || []) {
				let box = '';
				try {
					box = await container(Object.assign({ reply_to_id: id }, answer.params));
				} catch (error) {
					console.log('Threads refused the reply ' + answer.uses.join(', ') + ' - ' + error.message);
					continue;
				}
				try {
					await call('POST', 'me/threads_publish', { creation_id: box });
					uses = uses.concat(answer.uses.map((u) => 'reply ' + u));
				} catch (error) {
					console.log('Threads reply not published - ' + error.message);
				}
				break;
			}
			return sent({ id, url: permalink || '', uses }, plainer);
		},
	};
}

// The feed and the stories of the Instagram professional account linked to the Facebook Page.
function instagram(env = process.env, story = false) {
	const call = graph(GRAPH, env.FACEBOOK_PAGE_TOKEN, 'Instagram');
	const ig = env.INSTAGRAM_USER_ID;
	return {
		ready: Boolean(ig && env.FACEBOOK_PAGE_TOKEN),
		async login() {
			const me = await call('GET', ig, { fields: 'username' });
			return 'instagram.com/' + me.username;
		},
		// Stories carry no caption to match on; the ledger alone keeps one from going out twice.
		async recent() {
			if (story) return [];
			const { data } = await call('GET', ig + '/media', { fields: 'id,caption,permalink', limit: '100' });
			return (data || []).map((m) => ({ id: m.id, text: m.caption || '', url: m.permalink || '' }));
		},
		/* The feed tries each plan of scripts/open-social-compose.js, richest first, until Instagram accepts a container;
       as for Threads, a refused publish is not retried as a plainer post. */
		async post(args) {
			const { url } = args;
			const container = async (params) => {
				const box = await call('POST', ig + '/media', params);
				const video = ['REELS', 'VIDEO', 'CAROUSEL'].includes(params.media_type);
				await ready(
					async (id) => (await call('GET', id, { fields: 'status_code' })).status_code,
					box.id,
					video ? 30 : 20,
					video ? 10000 : 3000
				);
				return box.id;
			};
			let creation = '';
			let uses = [];
			const plainer = [];
			if (story) {
				// Story JPGs often live on the batch Release (Pages 404s gitignored story/); resolve the
				// signed release-assets URL so Meta is not blocked by github.com robots (#4959 / #2728).
				const image = (await released({ url })) || { url };
				await served(image.url);
				creation = await container({ image_url: image.url, media_type: 'STORIES' });
			} else {
				await served(url);
				const clip = args.clip && args.clip.lang === args.lang ? await released(args.clip) : null;
				let refused = null;
				for (const plan of compose.instagram(Object.assign({}, args, { clip }))) {
					try {
						const params = Object.assign({}, plan.params);
						if (plan.items) {
							const children = [];
							for (const item of plan.items) children.push(await container(item));
							params.children = children.join(',');
						}
						creation = await container(params);
						uses = plan.uses;
						break;
					} catch (error) {
						refused = error;
						plainer.push(refusal(plan, error));
						console.log('Instagram refused ' + plan.uses.join(', ') + ' - ' + error.message);
					}
				}
				if (!creation) throw refused;
			}
			const { id } = await publish(call, ig, creation);
			const { permalink } = await call('GET', id, { fields: 'permalink' }).catch(() => ({}));
			return sent(Object.assign({ id, url: permalink || '' }, story ? {} : { uses }), plainer);
		},
	};
}

// A bot uploads files up to 50 MB; Telegram fetches one by URL only up to 20 MB.
const TELEGRAM_UPLOAD_MAX = 50 * 1024 * 1024;
const TELEGRAM_UPLOAD_TYPES = { video: 'video/mp4', photo: 'image/jpeg', cover: 'image/jpeg' };

async function telegramFetchBytes(url, max = TELEGRAM_UPLOAD_MAX) {
	const res = await fetch(url).catch(() => null);
	if (!res || !res.ok) return null;
	if (Number(res.headers.get('content-length')) > max) {
		if (res.body) await res.body.cancel().catch(() => {});
		return null;
	}
	const bytes = Buffer.from(await res.arrayBuffer());
	return bytes.length > max ? null : bytes;
}

// Remux and probe before sendVideo upload so Telegram gets duration/metadata (#4618 / #5337).
function telegramPrepareVideo(bytes, execFile = execFileSync) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-vid-'));
	try {
		const input = path.join(dir, 'in.mp4');
		const output = path.join(dir, 'out.mp4');
		fs.writeFileSync(input, bytes);
		execFile(FFMPEG, ['-y', '-loglevel', 'error', '-i', input, '-c', 'copy', '-movflags', '+faststart', output]);
		const duration = Number(
			execFile(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', output], {
				encoding: 'utf8',
			}).trim()
		);
		const streams = execFile(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', output], {
			encoding: 'utf8',
		})
			.trim()
			.split('\n')
			.filter(Boolean);
		if (!(duration > 0) || !streams.includes('video') || !streams.includes('audio')) return null;
		const remuxed = fs.readFileSync(output);
		const aspect = compose.aspectOf(bytes) || compose.aspectOf(remuxed);
		return Object.assign({ bytes: remuxed, duration: Math.round(duration) }, aspect || {});
	} catch {
		return null;
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
}

/* Telegram cannot fetch a release clip by URL: the download redirects to a signed release-assets address that serves
   it as an application/octet-stream attachment (#3004). It also sometimes cannot fetch our feed/cover JPEGs
   (run 46334207422 / #4564). Upload the named URL fields as multipart bytes; omit cover when that fetch fails so the
   clip can still go out. null when a required field (video or photo) is missing or over the upload limit. */
async function telegramUpload(chat, body, fields) {
	const form = new FormData();
	form.append('chat_id', chat);
	let uploaded = 0;
	for (const [key, value] of Object.entries(body)) {
		if (fields.includes(key) && typeof value === 'string' && /^https?:\/\//i.test(value)) {
			const bytes = await telegramFetchBytes(value);
			if (!bytes) {
				if (key === 'cover') continue;
				return null;
			}
			let upload = bytes;
			if (key === 'video') {
				const prepared = module.exports.telegramPrepareVideo(bytes);
				if (!prepared) return null;
				upload = prepared.bytes;
				if (prepared.duration) form.append('duration', String(prepared.duration));
				if (prepared.width) form.append('width', String(prepared.width));
				if (prepared.height) form.append('height', String(prepared.height));
			}
			form.append(
				key,
				new Blob([upload], { type: TELEGRAM_UPLOAD_TYPES[key] || 'application/octet-stream' }),
				path.basename(new URL(value).pathname)
			);
			uploaded += 1;
			continue;
		}
		form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
	}
	return uploaded ? form : null;
}

// The @qalab_live channel (TELEGRAM_BOT_TOKEN, TELEGRAM_CHANNEL), where scripts/telegram-live.js posts the Live Reports.
// A bot cannot read a channel's history, so the ledger alone keeps a post from going out twice.
// story=true is skipped here: real channel Stories need Carlos's WebK admin session on the Mac (#4667).
function telegram(env = process.env, story = false) {
	const chat = env.TELEGRAM_CHANNEL || '';
	let user = '';
	if (story) {
		return {
			ready: false,
			skipWhy:
				'Telegram Stories for @qalab_live and its discussion chat post from the Mac engagement agent (agent.js stories, #4667 / #4676)',
			async login() {
				return 'Telegram stories (Mac)';
			},
			async recent() {
				return [];
			},
			async post() {
				throw new Error('telegram-story is Mac-only (#4667)');
			},
		};
	}
	async function call(method, body) {
		const form = body instanceof FormData;
		const res = await fetch(
			'https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/' + method,
			form
				? { method: 'POST', body }
				: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
		);
		const json = await res.json().catch(() => ({}));
		if (!res.ok || !json.ok) {
			throw Object.assign(
				new Error(
					'Telegram ' + method + ' ' + res.status + ': ' + String(json.description || 'no answer').slice(0, 200)
				),
				{ status: json.error_code || res.status }
			);
		}
		return json.result;
	}
	// A clip or image Telegram refuses to fetch by URL is uploaded instead (#3004, #4564).
	async function send(plan) {
		try {
			return await call(plan.method, Object.assign({ chat_id: chat }, plan.body));
		} catch (error) {
			if (error.status !== 400) throw error;
			const fields = plan.body.video ? ['video', 'cover'] : plan.body.photo ? ['photo'] : null;
			if (!fields) throw error;
			const form = await telegramUpload(chat, plan.body, fields);
			const kind = plan.body.video ? 'clip' : 'image';
			if (!form)
				throw Object.assign(new Error(error.message + '; no ' + kind + ' under 50 MB to upload'), { status: 400 });
			console.log('Telegram could not fetch the ' + kind + ', uploading it - ' + error.message);
			return call(plan.method, form);
		}
	}
	function asMessage(raw) {
		return Array.isArray(raw) ? raw[0] : raw;
	}
	return {
		ready: Boolean(env.TELEGRAM_BOT_TOKEN && chat),
		async login() {
			const me = await call('getChat', { chat_id: chat });
			user = me.username || '';
			return 'Telegram @' + (user || String(chat).replace(/^@/, ''));
		},
		async recent() {
			return [];
		},
		/* Tries each plan of scripts/open-social-compose.js, richest first. A request Telegram refuses as bad (400: a
       parameter, or a clip it can neither fetch nor take as an upload; 413: an upload too large) moves to the next
       plan; any other failure is not retried as a plainer post. */
		async post(args) {
			await served(args.url);
			if (story) {
				const m = asMessage(
					await send({
						uses: ['story'],
						method: 'sendPhoto',
						body: { photo: args.url },
					})
				);
				return sent({
					id: String(m.message_id),
					url: user ? 'https://t.me/' + user + '/' + m.message_id : '',
					uses: ['story'],
				});
			}
			let refused = null;
			const plainer = [];
			for (const plan of compose.telegram(args)) {
				try {
					const m = asMessage(await send(plan));
					return sent(
						{ id: String(m.message_id), url: user ? 'https://t.me/' + user + '/' + m.message_id : '', uses: plan.uses },
						plainer
					);
				} catch (error) {
					if (error.status !== 400 && error.status !== 413) throw error;
					refused = error;
					plainer.push(refusal(plan, error));
					console.log('Telegram refused ' + plan.uses.join(', ') + ' - ' + error.message);
				}
			}
			throw refused;
		},
	};
}

const NETWORKS = {
	bluesky,
	mastodon,
	threads,
	instagram: (env) => instagram(env, false),
	'instagram-story': (env) => instagram(env, true),
	telegram: (env) => telegram(env, false),
	'telegram-story': (env) => telegram(env, true),
};

// The face whose language a post speaks, for a brand network that posts every language.
const ownFace = (post) => faceRoute.postFace(post.batch, post.slug, post.cap, 'x', new Set(Object.keys(FACES)));

/* What the Reddit app posts in r/QALabLiveReports (#2606): every post on its x slot, each in its own language, as a
   link to its hub page. Reddit lets the app fetch nothing from the site, so reddit/live-reports/scripts/build.mjs
   bundles the slots from MISSED_MS ago to ahead with each daily upload; hub first means only posts whose hub page is
   already in the site. The title is the caption's first line, without links or hashtags, cut to Reddit's 300. */
function redditTitle(text) {
	const line =
		String(text || '')
			.split('\n')
			.map((l) =>
				l
					.replace(/https?:\/\/\S+|#[\p{L}\p{N}_]+/gu, '')
					.replace(/\s+/g, ' ')
					.trim()
			)
			.find(Boolean) || '';
	if ([...line].length <= 300) return line;
	return (
		[...line]
			.slice(0, 299)
			.join('')
			.replace(/\s+\S*$/u, '') + '…'
	);
}

function redditPosts(now, ahead, root = ROOT) {
	return allBatches(root)
		.flatMap((batch) => posts(batch, root, 'telegram'))
		.filter(
			(p) =>
				p.at > now - MISSED_MS &&
				p.at <= now + ahead &&
				fs.existsSync(path.join(root, 'social', p.batch, p.slug + '.html'))
		)
		.sort((a, b) => a.at - b.at)
		.map((p) => {
			const face = ownFace(p);
			return {
				key: p.batch + '/' + p.slug,
				at: p.at,
				lang: faceRoute.captionLang(p.cap, 'x', face),
				title: redditTitle(faceRoute.captionFor(p.cap, 'x', face)) || p.cap.title || p.slug,
				url:
					SITE +
					'/social/' +
					p.batch +
					'/' +
					p.slug +
					'.html?utm_source=reddit&utm_medium=social&utm_campaign=' +
					p.batch,
			};
		})
		.filter((p) => p.title);
}

/* ActivityPub outbox Create (#3841): after a public Mastodon post, append a Note Create to
   Firestore fediverse_outbox when SOCIAL_INBOX_AP_OUTBOX=1. Best-effort — never fails the queue.
   Inject opts.db in tests; otherwise opens Firestore only when GOOGLE_APPLICATION_CREDENTIALS is set. */
async function publishApOutbox(payload, env = process.env, opts = {}) {
	let Outbox;
	try {
		Outbox = require('../functions/social-outbox');
	} catch (error) {
		return { stored: false, reason: 'missing-module' };
	}
	if (!Outbox.enabled(env)) return { stored: false, reason: 'disabled' };
	let db = opts.db || null;
	if (!db) {
		try {
			db = openOutboxFirestore(env);
		} catch (error) {
			console.log('ap-outbox skipped: firestore ' + String((error && error.message) || error).slice(0, 200));
			return { stored: false, reason: 'no-db' };
		}
	}
	if (!db) return { stored: false, reason: 'no-db' };
	try {
		return await Outbox.appendCreate(db, payload, env);
	} catch (error) {
		console.log('ap-outbox failed: ' + String((error && error.message) || error).slice(0, 200));
		return { stored: false, reason: 'error' };
	}
}

function openOutboxFirestore(env = process.env) {
	if (!String(env.GOOGLE_APPLICATION_CREDENTIALS || '').trim()) return null;
	const Module = require('module');
	const fnRequire = Module.createRequire(path.join(__dirname, '../functions/index.js'));
	const { initializeApp, getApps } = fnRequire('firebase-admin/app');
	const { getFirestore } = fnRequire('firebase-admin/firestore');
	if (!getApps().length) initializeApp();
	return getFirestore();
}

async function run(network, client, list, book, { live, now, gate, face = faceRoute.DEFAULT }) {
	const faceFor = typeof face === 'function' ? face : () => face;
	const key = (ROUTES[network] || ROUTES.bluesky).caption || 'x';
	const limit = perRun(network);
	let todo = todoFor(network, list, book, now);
	if (network === 'telegram-story') {
		const left = Math.max(0, TELEGRAM_STORIES_PER_DAY - telegramStoriesToday(book, now));
		todo = todo.slice(0, left);
	}
	const counts = {
		posted: 0,
		already: 0,
		held: 0,
		failed: 0,
		waiting: Math.max(0, todo.length - limit),
		plainer: [],
	};
	if (!live) {
		for (const post of todo.slice(0, limit)) {
			const hub = await gate(post.batch, post.slug, post.cap, new Date(now).toISOString());
			const f = faceFor(post);
			const text = caption(post, network, f);
			const captionLang = faceRoute.captionLang(post.cap, key, f);
			const lang = socialClip.mediaLang(post.clip, captionLang);
			const uses = PLANS[network]
				? PLANS[network](
						Object.assign({ text, url: post.url, alt: '', lang }, extras(network, post, f, book))
					)[0].uses.join('+')
				: '';
			console.log(
				'dry-run',
				'@' + FACES[f].handle,
				lang,
				network,
				post.batch + '/' + post.slug,
				new Date(post.at).toISOString(),
				hub.why ? 'HELD: ' + hub.why : 'hub ok',
				[...text].length + ' chars',
				uses,
				text.split('\n').pop()
			);
		}
		return counts;
	}
	if (!todo.length) return counts;
	const profile = client.profile || (await client.login());
	const recent = await client.recent();
	const record = (post, entry) =>
		ledger.record(
			book,
			post.batch + '/' + post.slug,
			Object.assign({ channel: network, profile, checked: new Date().toISOString() }, entry)
		);
	for (const post of todo) {
		if (counts.posted >= limit) break;
		const name = post.batch + '/' + post.slug;
		const there = recent.find((r) => r.text.includes(marker(post)));
		if (there) {
			counts.already += 1;
			record(post, { id: there.id, url: there.url, at: new Date(now).toISOString(), result: 'sent' });
			continue;
		}
		const at = new Date().toISOString();
		const hub = await gate(post.batch, post.slug, post.cap, at);
		// Instagram Stories pull story-<slug>.jpg from the batch Release (#4959); story/ is gitignored so
		// the Pages path 404s and CI never has the file on disk. Hold only when there is no release URL (#5361).
		const storyRemote =
			network === 'instagram-story' && /^https?:\/\//i.test(post.url || '') && /\/releases\/download\//.test(post.url);
		const why = hub.why
			? 'Hub first: ' + hub.why
			: !storyRemote && !fs.existsSync(post.image)
				? 'no feed image ' + path.relative(ROOT, post.image)
				: null;
		if (why) {
			counts.held += 1;
			console.log('held', network, name, '-', why);
			record(post, { at, result: 'failed', error: why });
			continue;
		}
		try {
			const f = faceFor(post);
			const more = extras(network, post, f, book);
			const captionLang = faceRoute.captionLang(post.cap, key, f);
			const text = caption(post, network, f);
			const r = await client.post(
				Object.assign(
					{
						text,
						image: post.image,
						url: post.url,
						alt: post.cap.alt || post.cap.title || '',
						lang: socialClip.mediaLang(post.clip, captionLang),
						key: name,
					},
					more
				)
			);
			counts.posted += 1;
			console.log('posted', network, name, r.url, r.uses ? '(' + r.uses.join(', ') + ')' : '');
			if (r.refused) {
				counts.plainer.push({ name, uses: r.uses, refused: r.refused });
				console.log(
					'plainer',
					network,
					name,
					'- went out as ' +
						r.uses.join(', ') +
						'; refused ' +
						r.refused.map((x) => x.uses.join(', ') + ' (' + x.error + ')').join('; ')
				);
			}
			record(post, { id: r.id, url: r.url, at, result: 'sent' });
			// Public Mastodon posts → fediverse_outbox Create (gate SOCIAL_INBOX_AP_OUTBOX=1).
			if (network === 'mastodon') {
				await publishApOutbox(
					{
						content: text,
						url: r.url || post.url || '',
						statusId: r.id,
						batch: post.batch,
						slug: post.slug,
						objectType: 'Note',
						published: at,
					},
					process.env
				);
			}
		} catch (error) {
			// A batch Release without this story image (#5460): held with a warning and tried again while in reach.
			const noStory = storyRemote && error.missing;
			counts[noStory ? 'held' : 'failed'] += 1;
			if (noStory && process.env.GITHUB_ACTIONS)
				console.log('::warning title=No story image::' + escapeData(name + ': ' + error.message));
			console.log(noStory ? 'held' : 'failed', network, name, '-', error.message);
			record(post, { at, result: 'failed', error: error.message.split('\n')[0] });
		}
	}
	return counts;
}

// GitHub Actions reads a workflow command from stdout: its message escapes %, CR and LF, a property also : and ,.
const escapeData = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (s) => escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

/* The run's line for one account. Posts that went out on a plainer plan count as posted, so they never fail the run,
   but the line names how many, and under GitHub Actions a warning lists each with the plans refused (#3006). */
function report(label, c, { brand = false, env = process.env } = {}) {
	const plainer = c.plainer || [];
	const lines = [
		label +
			': ' +
			c.posted +
			' posted' +
			(plainer.length ? ' (' + plainer.length + ' as a plainer post)' : '') +
			(brand ? '' : ', ' + c.already + ' already on the account') +
			', ' +
			c.held +
			' held, ' +
			c.failed +
			' failed, ' +
			c.waiting +
			' due for a later run',
	];
	if (plainer.length && env.GITHUB_ACTIONS) {
		const title = label + ': ' + plainer.length + ' of ' + c.posted + ' posted as a plainer post';
		const each = plainer.map(
			(p) =>
				p.name +
				' went out as ' +
				p.uses.join(', ') +
				' after ' +
				p.refused.map((x) => x.uses.join(', ') + ' was refused: ' + x.error.slice(0, 200)).join('; ')
		);
		lines.push('::warning title=' + escapeProperty(title) + '::' + escapeData(each.join('\n')));
	}
	lines.forEach((line) => console.log(line));
	return lines;
}

async function main() {
	const opts = args();
	const live = !opts['dry-run'];
	const only = opts.network ? String(opts.network) : '';
	if (only && !NETWORKS[only]) throw new Error('--network must be one of ' + Object.keys(NETWORKS).join(', '));
	const batch = opts.batch ? String(opts.batch) : '';
	if (batch && !/^[\w-]+$/.test(batch)) throw new Error('--batch takes a batch name');
	const batches = batch ? [batch] : allBatches();
	const books = {};
	const bookOf = (network) => {
		const file = LEDGERS[network] || ledger.OPEN_SOCIAL;
		if (!books[file]) {
			const book = ledger.read(file);
			books[file] = { book, before: JSON.stringify(book) };
		}
		return books[file].book;
	};
	const gate = createGate();
	const now = Date.now();
	let broken = false;
	for (const network of only ? [only] : Object.keys(NETWORKS)) {
		const book = bookOf(network);
		if (BRAND.has(network)) {
			const client = NETWORKS[network](faceRoute.faceEnv(faceRoute.DEFAULT));
			if (live && !client.ready) {
				console.log(network + ': ' + (client.skipWhy || 'no account connected, skipped'));
				continue;
			}
			try {
				if (live) client.profile = await client.login();
				const c = await run(
					network,
					client,
					batches.flatMap((name) => posts(name, ROOT, network)),
					book,
					{ live, now, gate, face: ownFace }
				);
				report(network, c, { brand: true });
				if (c.failed) broken = true;
			} catch (error) {
				broken = true;
				console.log(network + ': ' + error.message);
			}
			continue;
		}
		const clients = [];
		for (const set of Object.keys(FACES)) {
			const client = NETWORKS[network](faceRoute.faceEnv(set));
			if (!live) {
				if (client.ready || set === faceRoute.DEFAULT) clients.push({ face: set, client });
				continue;
			}
			if (!client.ready) continue;
			try {
				client.profile = await client.login();
			} catch (error) {
				broken = true;
				console.log(network + ': ' + error.message);
				continue;
			}
			const face = faceRoute.accountFace(client.profile);
			if (!face || clients.some((c) => c.face === face)) {
				broken = true;
				console.log(
					network +
						': ' +
						client.profile +
						(face
							? ' is held by two sets of secrets; the first posts'
							: " is no face's account (scripts/brand-kit/faces.js), skipped")
				);
				continue;
			}
			clients.push({ face, client });
		}
		if (live && !clients.length) {
			const probe = NETWORKS[network](faceRoute.faceEnv(faceRoute.DEFAULT));
			console.log(network + ': ' + (probe.skipWhy || 'no account connected, skipped'));
			continue;
		}
		const connected = new Set(clients.filter((c) => c.client.ready).map((c) => c.face));
		const all = batches.flatMap((name) => posts(name, ROOT, network));
		for (const { face, client } of clients) {
			const label = network + ' @' + FACES[face].handle;
			const list = all.filter(
				(post) => faceRoute.postFace(post.batch, post.slug, post.cap, ROUTES[network].slot, connected) === face
			);
			if (!live && !list.length) continue;
			try {
				const c = await run(network, client, list, book, { live, now, gate, face });
				report(label, c);
				if (c.failed) broken = true;
			} catch (error) {
				broken = true;
				console.log(label + ': ' + error.message);
			}
		}
	}
	if (live)
		Object.entries(books).forEach(([file, b]) => {
			if (JSON.stringify(b.book) !== b.before) ledger.write(file, b.book);
		});
	if (broken) process.exit(1);
}

if (require.main === module)
	main().catch((error) => {
		console.error(error);
		process.exit(1);
	});

module.exports = {
	PER_RUN,
	PER_RUN_TELEGRAM,
	TELEGRAM_STORIES_PER_DAY,
	MISSED_MS,
	FAILED_RETRY_MS,
	ROUTES,
	NETWORKS,
	BRAND,
	LEDGERS,
	NO_LAUNCH,
	perRun,
	telegramStoriesToday,
	xSlots,
	allBatches,
	posts,
	due,
	todoFor,
	caption,
	ownFace,
	redditTitle,
	redditPosts,
	facets,
	run,
	report,
	bluesky,
	mastodon,
	telegram,
	graph,
	publish,
	publishApOutbox,
	telegramPrepareVideo,
	telegramUpload,
};
