'use strict';
/*
 * The engagement poster (#1990): carries the scout's plan out on Bluesky, Mastodon, YouTube and Telegram through their
 * APIs, as the accounts connected in Jarvis > Engagement > Accounts.
 *
 *   engagement_private/bluesky       { handle, did, password }         an app password saved from Jarvis
 *   engagement_private/mastodon      { base, token, acct, bot }        Connect Mastodon (OAuth; marks the account a bot)
 *   engagement_private/mastodon_app  { base, clientId, clientSecret }  the OAuth app, registered on first connect
 *   engagement_private/youtube       { refresh, channelId, channel }   Connect YouTube (Google OAuth, the brand channel)
 *   engagement_private/telegram      { token, handle, channel, group,  the bot's token saved from Jarvis (#2614), the
 *                                      groupTitle, admin, offset }     channel's discussion group, the update offset
 *   engagement_private/state         { state, network, at }            the OAuth round trip in flight
 *
 * After each scout run, planned likes, reposts and follows from the last ACT_WINDOW go out, at most PER_RUN per
 * network a GAP apart; in a dry run (settings.live off) they turn "dry" instead. A plan older than the window, or on
 * a network that is not connected by then, turns "missed". Approved replies go out at once on approval and are
 * retried on the next runs, MAX_TRIES in all. A pause stops all of it.
 *
 * Before a reply goes out, the network is asked whether our account already answered that post (#2421); if it did,
 * the reply turns "replied" with a link to ours and is not sent. A report reply (#2465) carries its mini report card
 * (report-card.js, #2466); when the card cannot be drawn or uploaded, the reply goes as text with its link and
 * actions.reply.card says "text", with cardError saying why. pendingChains reads the comments under the replies
 * we posted in the last CHAIN_DAYS, or until chainUntil while the person there is active (#3137), each reply at most
 * once per CHAIN_EVERY, for jarvis-engagement to like and answer.
 */
const crypto = require('crypto');
const E = require('./engagement');
const Throttle = require('./engagement-throttle');
const Fb = require('./engagement-facebook');
const Th = require('./engagement-threads');
const Sources = require('./engagement-sources');
const Card = require('./report-card');
const P = require('./engagement-profiles');

const HOUR = 3600000;
const CHAIN_DAYS = 7;
const CHAIN_EVERY = HOUR;
const CHAIN_PER_RUN = 10;
const ACT_WINDOW = 6 * HOUR;
const PER_RUN = 20;
const GAP = 1500;
const MAX_TRIES = 3;
const MEDIA_POLLS = 5;
const MEDIA_POLL_MS = 1000;
const STATE_MS = 10 * 60 * 1000;
const TIMEOUT = 20000;
const CARRIED = ['like', 'repost', 'follow'];
const API = Object.keys(E.NETWORKS).filter((k) => E.NETWORKS[k].api);

const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const YT = 'https://www.googleapis.com/youtube/v3/';
const YT_SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl';
const MASTODON_SCOPES = 'read write:favourites write:statuses write:follows write:accounts';
const APP_PASSWORD = /^[a-z0-9]{4}(-[a-z0-9]{4}){3}$/i;
const tgApi = require('./telegram-api');
const TG_TOKEN = /^\d{5,}:[A-Za-z0-9_-]{30,}$/;
const TG_CHANNEL = '@qalab_live';

/** fatal: the account or the network refused us (sign-in, permission, rate limit), so the rest of the run waits. */
class ActError extends Error {
	constructor(message, fatal) {
		super(message);
		this.fatal = !!fatal;
	}
}

const clip = (v, n) =>
	String(v == null ? '' : v)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, n);

async function call(fetchImpl, url, opts) {
	const o = opts || {};
	const headers = Object.assign({}, o.headers || {});
	let body;
	if (o.json) {
		headers['Content-Type'] = 'application/json';
		body = JSON.stringify(o.json);
	} else if (o.form) {
		headers['Content-Type'] = 'application/x-www-form-urlencoded';
		body = new URLSearchParams(o.form).toString();
	} else if (o.raw) {
		headers['Content-Type'] = o.type;
		body = o.raw;
	} else if (o.multipart) body = o.multipart;
	const res = await fetchImpl(url, {
		method: o.method || (body ? 'POST' : 'GET'),
		headers,
		body,
		signal: AbortSignal.timeout(TIMEOUT),
	});
	const text = res.text ? await res.text().catch(() => '') : JSON.stringify(await res.json().catch(() => ({})));
	let data = {};
	try {
		data = text ? JSON.parse(text) : {};
	} catch (error) {
		data = {};
	}
	if (!res.ok) {
		const err = data.error;
		const why =
			(err && typeof err === 'object' ? err.message || (err.errors && err.errors[0] && err.errors[0].reason) : err) ||
			data.message ||
			data.error_description ||
			data.description ||
			'';
		// A Telegram bot's token is part of its URL path.
		const where = url
			.replace(/[?#](?<![?#][^\n\r\u2028\u2029?#]*[?#]).*$/, '')
			.replace(/^https:\/\//, '')
			.replace(/\/bot[^/]+/, '/bot…');
		// A post with comments turned off answers 403 too, but only that post is refused.
		const postOnly =
			res.status === 403 && /commentsDisabled|disabled comments/i.test(JSON.stringify(err || '') + ' ' + why);
		throw new ActError(
			where + ' answered ' + res.status + (why ? ': ' + clip(why, 160) : ''),
			!postOnly && (res.status === 401 || res.status === 403 || res.status === 429)
		);
	}
	return data;
}

/** Bluesky shows a link as plain text unless a facet marks its bytes. */
function linkFacets(text) {
	const out = [];
	for (const m of String(text).matchAll(/https?:\/\/[^\s]+/g)) {
		const uri = m[0].replace(/(?<![.,;:!?)\]"'»”])[.,;:!?)\]"'»”]+$/, '');
		const start = Buffer.byteLength(text.slice(0, m.index));
		out.push({
			index: { byteStart: start, byteEnd: start + Buffer.byteLength(uri) },
			features: [{ $type: 'app.bsky.richtext.facet#link', uri }],
		});
	}
	return out.length ? out : undefined;
}

/** Bluesky notifies a handle only through a mention facet with its DID; dids maps each handle (lower case) to one. */
function mentionFacets(text, dids) {
	const out = [];
	for (const m of String(text).matchAll(/(^|[\s(])(@([a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)+))/gi)) {
		const did = (dids || {})[m[3].toLowerCase()];
		if (!did) continue;
		const start = Buffer.byteLength(text.slice(0, m.index + m[1].length));
		out.push({
			index: { byteStart: start, byteEnd: start + Buffer.byteLength(m[2]) },
			features: [{ $type: 'app.bsky.richtext.facet#mention', did }],
		});
	}
	return out;
}

// --- The clients: like, repost, follow and reply on one post document -------------------------------------------
// reply(d, text, lang, card) attaches card ({ png, type, alt, width, height }, report-card.js) when the network takes
// it; an upload that fails leaves the reply as text and says why in cardError.

async function blueskyClient(cred, f, now) {
	const service = String(cred.service || 'https://bsky.social').replace(/(?<!\/)\/+$/, '');
	const s = await call(f, service + '/xrpc/com.atproto.server.createSession', {
		json: { identifier: cred.handle, password: cred.password },
	});
	const auth = { Authorization: 'Bearer ' + s.accessJwt };
	const at = new Date(now).toISOString();
	const create = (collection, record) =>
		call(f, service + '/xrpc/com.atproto.repo.createRecord', {
			headers: auth,
			json: { repo: s.did, collection, record: Object.assign({ $type: collection, createdAt: at }, record) },
		});
	const post = async (d) => {
		const got = await call(f, service + '/xrpc/app.bsky.feed.getPosts?uris=' + encodeURIComponent(d.id), {
			headers: auth,
		});
		const p = (got.posts || [])[0];
		if (!p) throw new ActError('The post is gone.');
		return p;
	};
	const subject = async (d) => (d.cid ? { uri: d.id, cid: d.cid } : post(d).then((p) => ({ uri: p.uri, cid: p.cid })));
	const link = (uri) =>
		'https://bsky.app/profile/' +
		s.handle +
		'/post/' +
		String(uri || '')
			.split('/')
			.pop();
	const replies = async (uri, depth) =>
		(
			(
				await call(
					f,
					service +
						'/xrpc/app.bsky.feed.getPostThread?depth=' +
						depth +
						'&parentHeight=0&uri=' +
						encodeURIComponent(uri),
					{ headers: auth }
				)
			).thread || {}
		).replies || [];
	const below = (t) => (t.replies || []).filter((x) => x && x.post);
	const ours = (x) => ((x.post || {}).author || {}).did === s.did;
	return {
		account: s.handle,
		replied: async (d) => {
			const mine = (await replies(d.id, 1)).filter((x) => x && x.post).find(ours);
			return mine ? { uri: mine.post.uri, url: link(mine.post.uri) } : null;
		},
		under: async (r) =>
			(await replies(r.uri, 2))
				.filter((x) => x && x.post && !ours(x))
				.map((x) =>
					Object.assign(Sources.blueskyPost(x.post), {
						liked: !!(x.post.viewer || {}).like,
						answered: below(x).some(ours),
					})
				),
		inbox: async (since) => {
			const got = await call(
				f,
				service + '/xrpc/app.bsky.notification.listNotifications?limit=50&reasons=reply&reasons=mention&reasons=quote',
				{ headers: auth }
			);
			const notes = (got.notifications || []).filter(
				(n) =>
					['reply', 'mention', 'quote'].includes(n.reason) &&
					(n.author || {}).did !== s.did &&
					String(n.indexedAt || '') >= since
			);
			const seen = {};
			for (let i = 0; i < notes.length; i += 25) {
				const got2 = await call(
					f,
					service +
						'/xrpc/app.bsky.feed.getPosts?' +
						notes
							.slice(i, i + 25)
							.map((n) => 'uris=' + encodeURIComponent(n.uri))
							.join('&'),
					{ headers: auth }
				);
				(got2.posts || []).forEach((p) => {
					seen[p.uri] = p;
				});
			}
			return notes
				.filter((n) => seen[n.uri])
				.map((n) =>
					Object.assign(Sources.blueskyPost(seen[n.uri]), {
						liked: !!(seen[n.uri].viewer || {}).like,
						on:
							(((n.record || {}).reply || {}).parent || {}).uri ||
							(((n.record || {}).embed || {}).record || {}).uri ||
							'',
					})
				);
		},
		detail: async (c) => {
			const had = (await replies(c.id, 1)).filter((x) => x && x.post).some(ours);
			if (!c.on) return { answered: had, ours: '' };
			const p = ((
				await call(f, service + '/xrpc/app.bsky.feed.getPosts?uris=' + encodeURIComponent(c.on), { headers: auth })
			).posts || [])[0];
			return {
				answered: had,
				ours: p && (p.author || {}).did === s.did ? String((p.record || {}).text || '') : '',
				ourId: c.on,
			};
		},
		like: async (d) => ({ uri: (await create('app.bsky.feed.like', { subject: await subject(d) })).uri }),
		repost: async (d) => ({ uri: (await create('app.bsky.feed.repost', { subject: await subject(d) })).uri }),
		follow: async (d) => {
			if (!(d.author || {}).id) throw new ActError('The post has no author DID.');
			return { uri: (await create('app.bsky.graph.follow', { subject: d.author.id })).uri };
		},
		reply: async (d, text, lang, card) => {
			const p = await post(d);
			const parent = { uri: p.uri, cid: p.cid };
			const root = ((p.record || {}).reply || {}).root || parent;
			let embed;
			let cardError = '';
			if (card) {
				try {
					const up = await call(f, service + '/xrpc/com.atproto.repo.uploadBlob', {
						headers: auth,
						raw: card.png,
						type: card.type,
					});
					if (!up.blob) throw new Error('Bluesky kept no image.');
					embed = {
						$type: 'app.bsky.embed.images',
						images: [{ alt: card.alt, image: up.blob, aspectRatio: { width: card.width, height: card.height } }],
					};
				} catch (error) {
					cardError = error.message;
				}
			}
			const dids = {};
			for (const m of String(text).matchAll(/(?:^|[\s(])@([a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)+)/gi)) {
				const h = m[1].toLowerCase();
				if (h in dids) continue;
				dids[h] =
					(
						await call(f, service + '/xrpc/com.atproto.identity.resolveHandle?handle=' + encodeURIComponent(h), {
							headers: auth,
						}).catch(() => ({}))
					).did || '';
			}
			const facets = (linkFacets(text) || []).concat(mentionFacets(text, dids));
			const out = await create('app.bsky.feed.post', {
				text,
				facets: facets.length ? facets : undefined,
				langs: lang ? [lang] : undefined,
				reply: { root, parent },
				embed,
			});
			return { id: out.uri, uri: out.uri, url: link(out.uri), card: embed ? 'attached' : '', cardError };
		},
		edit: async (d, text, lang) => {
			const p = await post(d);
			const rkey = String(p.uri || d.id || '')
				.split('/')
				.pop();
			if (!rkey) throw new ActError('The post has no record key.');
			const dids = {};
			for (const m of String(text).matchAll(/(?:^|[\s(])@([a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)+)/gi)) {
				const h = m[1].toLowerCase();
				if (h in dids) continue;
				dids[h] =
					(
						await call(f, service + '/xrpc/com.atproto.identity.resolveHandle?handle=' + encodeURIComponent(h), {
							headers: auth,
						}).catch(() => ({}))
					).did || '';
			}
			const facets = (linkFacets(text) || []).concat(mentionFacets(text, dids));
			const record = Object.assign({}, p.record || {}, {
				text,
				facets: facets.length ? facets : undefined,
				langs: lang ? [lang] : (p.record || {}).langs,
			});
			await call(f, service + '/xrpc/com.atproto.repo.putRecord', {
				headers: auth,
				json: { repo: s.did, collection: 'app.bsky.feed.post', rkey, record, swapRecord: p.cid },
			});
			return { id: p.uri, uri: p.uri, url: d.url || link(p.uri) };
		},
	};
}

async function mastodonClient(cred, f) {
	const base = String(cred.base).replace(/(?<!\/)\/+$/, '');
	const auth = { Authorization: 'Bearer ' + cred.token };
	// The scout reads posts from every server; ours finds its own copy (and the author's account id) by the post's URI.
	const found = new Map();
	const status = async (d) => {
		const q = d.id || d.url;
		if (found.has(q)) return found.get(q);
		const got = await call(f, base + '/api/v2/search?type=statuses&resolve=true&limit=1&q=' + encodeURIComponent(q), {
			headers: auth,
		});
		const st = (got.statuses || [])[0];
		if (!st) throw new ActError(base.replace(/^https:\/\//, '') + ' could not find the post.');
		found.set(q, st);
		return st;
	};
	const on = (path) => async (d) => {
		const st = await status(d);
		await call(f, base + '/api/v1/statuses/' + st.id + path, { method: 'POST', headers: auth });
		return { url: st.url || '' };
	};
	// Statuses as our server sees them: acct is the bare username for our own account, and favourited is ours.
	const context = async (id) =>
		(await call(f, base + '/api/v1/statuses/' + id + '/context', { headers: auth })).descendants || [];
	const ours = (x) => (x.account || {}).acct === cred.acct;
	return {
		account: cred.acct || '',
		replied: async (d) => {
			const st = await status(d);
			const mine = (await context(st.id)).find((x) => x.in_reply_to_id === st.id && ours(x));
			return mine ? { uri: mine.uri || '', url: mine.url || '' } : null;
		},
		under: async (r) => {
			const id = r.id || (await status({ id: r.uri, url: r.url })).id;
			const all = await context(id);
			return all
				.filter((x) => x.in_reply_to_id === id && !ours(x) && !(x.account || {}).bot)
				.map((x) =>
					Object.assign(Sources.mastodonPost(x), {
						liked: x.favourited === true,
						answered: all.some((y) => y.in_reply_to_id === x.id && ours(y)),
					})
				);
		},
		inbox: async (since) => {
			const got = await call(f, base + '/api/v1/notifications?types%5B%5D=mention&limit=40', { headers: auth });
			return (Array.isArray(got) ? got : [])
				.filter((n) => n.status && !(n.account || {}).bot && !ours(n.status) && String(n.created_at || '') >= since)
				.map((n) =>
					Object.assign(Sources.mastodonPost(n.status), {
						liked: n.status.favourited === true,
						on: String(n.status.in_reply_to_id || ''),
					})
				);
		},
		detail: async (c) => {
			const had = (await context(c.localId)).some((y) => y.in_reply_to_id === c.localId && ours(y));
			if (!c.on) return { answered: had, ours: '' };
			const p = await call(f, base + '/api/v1/statuses/' + encodeURIComponent(c.on), { headers: auth }).catch(
				() => null
			);
			return { answered: had, ours: p && ours(p) ? Sources.plain(p.content) : '', ourId: p ? p.uri || '' : '' };
		},
		like: on('/favourite'),
		repost: on('/reblog'),
		follow: async (d) => {
			const st = await status(d);
			await call(f, base + '/api/v1/accounts/' + st.account.id + '/follow', { method: 'POST', headers: auth });
			return {};
		},
		reply: async (d, text, lang, card) => {
			const st = await status(d);
			// Under our own reply (a re-run's follow-up, #2469) the person to name is the one we answered.
			const to = ours(st) ? String((d.author || {}).handle || '').replace(/^@/, '') : st.account.acct;
			const mention = to ? '@' + to : '';
			const body = !mention || text.toLowerCase().includes(mention.toLowerCase()) ? text : mention + ' ' + text;
			let media;
			let cardError = '';
			if (card) {
				try {
					const form = new FormData();
					form.append('file', new Blob([card.png], { type: card.type }), 'report-card.png');
					form.append('description', card.alt);
					let m = await call(f, base + '/api/v2/media', { headers: auth, multipart: form });
					// A status naming media still being processed is refused, so wait for its url.
					for (let i = 0; m.id && !m.url && i < MEDIA_POLLS; i += 1) {
						if (i) await new Promise((r) => setTimeout(r, MEDIA_POLL_MS));
						m = await call(f, base + '/api/v1/media/' + m.id, { headers: auth });
					}
					if (!m.id || !m.url) throw new Error(base.replace(/^https:\/\//, '') + ' did not finish the image.');
					media = [String(m.id)];
				} catch (error) {
					cardError = error.message;
				}
			}
			const out = await call(f, base + '/api/v1/statuses', {
				headers: Object.assign({ 'Idempotency-Key': 'engage-' + d.key }, auth),
				json: {
					status: body,
					in_reply_to_id: st.id,
					language: lang || undefined,
					visibility: 'public',
					media_ids: media,
				},
			});
			return {
				id: String(out.id || ''),
				uri: out.uri || '',
				url: out.url || '',
				card: media ? 'attached' : '',
				cardError,
			};
		},
		edit: async (d, text) => {
			const st = await status(d);
			const out = await call(f, base + '/api/v1/statuses/' + st.id, {
				method: 'PUT',
				headers: auth,
				json: { status: text },
			});
			return { id: String(out.id || st.id), uri: out.uri || st.uri || '', url: out.url || st.url || d.url || '' };
		},
	};
}

async function youtubeClient(cred, f, now, keys) {
	if (!keys.clientId || !keys.secret)
		throw new ActError('YouTube needs GOOGLE_CALENDAR_CLIENT_ID and GOOGLE_CALENDAR_CLIENT_SECRET.', true);
	const tok = await call(f, GOOGLE_TOKEN, {
		form: {
			client_id: keys.clientId,
			client_secret: keys.secret,
			refresh_token: cred.refresh,
			grant_type: 'refresh_token',
		},
	}).catch((error) => {
		throw new ActError('YouTube sign-in: ' + error.message + '. Connect YouTube again in Jarvis.', true);
	});
	const auth = { Authorization: 'Bearer ' + tok.access_token };
	const watch = (video, comment) =>
		'https://www.youtube.com/watch?v=' +
		encodeURIComponent(video) +
		(comment ? '&lc=' + encodeURIComponent(comment) : '');
	const ours = (sn) => ((sn || {}).authorChannelId || {}).value === cred.channelId;
	// Answers inside a comment thread are flat on YouTube, oldest first: who answered whom is told by time alone.
	const answers = async (thread) =>
		(
			await call(
				f,
				YT + 'comments?part=snippet&maxResults=100&textFormat=plainText&parentId=' + encodeURIComponent(thread),
				{ headers: auth }
			)
		).items || [];
	const after = (c, at) => String((c.snippet || {}).publishedAt || '') > String(at || '');
	return {
		account: cred.channel || '',
		replied: async (d) => {
			if (d.parentId) {
				const mine = (await answers(d.parentId)).find((c) => ours(c.snippet) && after(c, d.createdAt));
				return mine ? { url: watch(d.videoId, mine.id) } : null;
			}
			const got = await call(
				f,
				YT +
					'commentThreads?part=snippet&maxResults=100&order=time&textFormat=plainText&videoId=' +
					encodeURIComponent(d.id),
				{ headers: auth }
			);
			const mine = (got.items || []).find((t) => ours(((t.snippet || {}).topLevelComment || {}).snippet));
			return mine ? { url: watch(d.id, mine.id) } : null;
		},
		under: async (r, doc) => {
			const thread = doc.parentId || r.id || (String(r.url || '').match(/[?&]lc=([^&#]+)/) || [])[1];
			if (!thread) return [];
			const video = doc.videoId || doc.id;
			const all = await answers(decodeURIComponent(thread));
			return all
				.filter((c) => !ours(c.snippet) && after(c, r.postedAt))
				.map((c) => {
					const sn = c.snippet || {};
					return {
						network: 'youtube',
						id: c.id,
						url: watch(video, c.id),
						parentId: decodeURIComponent(thread),
						videoId: video,
						author: {
							handle: sn.authorDisplayName || '',
							name: sn.authorDisplayName || '',
							id: (sn.authorChannelId || {}).value || '',
							followers: 0,
						},
						text: sn.textOriginal || sn.textDisplay || '',
						lang: '',
						createdAt: sn.publishedAt || '',
						isReply: true,
						metrics: { likes: Number(sn.likeCount) || 0, replies: 0, reposts: 0, views: 0 },
						tags: [],
						liked: false,
						answered: all.some((y) => ours(y.snippet) && after(y, sn.publishedAt)),
					};
				});
		},
		// Comments on our own videos: each thread's top comment, answered inside its thread.
		inbox: async (since) => {
			const got = await call(
				f,
				YT +
					'commentThreads?part=snippet&order=time&maxResults=50&textFormat=plainText&allThreadsRelatedToChannelId=' +
					encodeURIComponent(cred.channelId),
				{ headers: auth }
			);
			return (got.items || [])
				.map((t) => {
					const sn = ((t.snippet || {}).topLevelComment || {}).snippet || {};
					const video = (t.snippet || {}).videoId || sn.videoId || '';
					return {
						network: 'youtube',
						id: t.id,
						url: watch(video, t.id),
						parentId: t.id,
						videoId: video,
						on: video,
						author: {
							handle: sn.authorDisplayName || '',
							name: sn.authorDisplayName || '',
							id: (sn.authorChannelId || {}).value || '',
							followers: 0,
						},
						text: sn.textOriginal || sn.textDisplay || '',
						lang: '',
						createdAt: sn.publishedAt || '',
						isReply: true,
						metrics: {
							likes: Number(sn.likeCount) || 0,
							replies: Number((t.snippet || {}).totalReplyCount) || 0,
							reposts: 0,
							views: 0,
						},
						tags: [],
						liked: false,
					};
				})
				.filter((c) => c.videoId && !ours({ authorChannelId: { value: c.author.id } }) && c.createdAt >= since);
		},
		detail: async (c) => {
			const had = (await answers(c.parentId)).some((y) => ours(y.snippet));
			const v = ((await call(f, YT + 'videos?part=snippet&id=' + encodeURIComponent(c.videoId), { headers: auth }))
				.items || [])[0];
			return { answered: had, ours: v ? (v.snippet || {}).title || '' : '', ourId: c.videoId };
		},
		like: async (d) => {
			await call(f, YT + 'videos/rate?rating=like&id=' + encodeURIComponent(d.id), { method: 'POST', headers: auth });
			return {};
		},
		follow: async (d) => {
			if (!(d.author || {}).id) throw new ActError('The video has no channel id.');
			try {
				await call(f, YT + 'subscriptions?part=snippet', {
					headers: auth,
					json: { snippet: { resourceId: { kind: 'youtube#channel', channelId: d.author.id } } },
				});
			} catch (error) {
				if (!/subscriptionDuplicate|already/i.test(error.message)) throw error;
			}
			return {};
		},
		reply: async (d, text) => {
			if (d.parentId) {
				const out = await call(f, YT + 'comments?part=snippet', {
					headers: auth,
					json: { snippet: { parentId: d.parentId, textOriginal: text } },
				});
				return { id: out.id || '', url: watch(d.videoId, out.id || '') };
			}
			const out = await call(f, YT + 'commentThreads?part=snippet', {
				headers: auth,
				json: { snippet: { videoId: d.id, topLevelComment: { snippet: { textOriginal: text } } } },
			});
			return { id: out.id || '', url: watch(d.id, out.id || '') };
		},
	};
}

/*
 * Telegram (#2614): the bot reads the comments left in @qalab_live's discussion group, reacts to them and answers
 * there. A bot cannot search or read a chat's history, so the inbox is getUpdates: comments on the channel's posts and
 * replies to the bot's own messages. Telegram keeps an update for 24 hours until it is confirmed; seen(open) confirms
 * everything before the first comment not stored yet, so one Gemini has not read comes back on the next run.
 */
const TG_THANKS = /🙏|❤|♥|\b(thanks?|thank you|thx|gracias|obrigad[oa]|danke|merci|grazie)\b/iu;

/** A Telegram comment's chat and message from its id, "<chat>:<message>". */
function tgIds(d) {
	const m = String((d && d.id) || '').match(/^(-?\d+):(\d+)$/);
	if (!m) throw new ActError('That is not a Telegram comment.');
	return { chat_id: Number(m[1]), message_id: Number(m[2]) };
}

/** A message in the group: by the group's @username when it is public, else the t.me/c link its members open. */
const tgLink = (group, username, id) =>
	username ? 'https://t.me/' + username + '/' + id : 'https://t.me/c/' + String(group).replace(/^-100/, '') + '/' + id;

/** A group message as a comment in the scout's shape, or null unless someone left it on our post or under the bot's answer. */
function telegramComment(m, cred, botId) {
	if (!m || String((m.chat || {}).id) !== String(cred.group) || !m.from || m.from.is_bot || m.sender_chat) return null;
	const text = String(m.text || m.caption || '').trim();
	const to = m.reply_to_message;
	if (!text || !to) return null;
	const onPost = to.is_automatic_forward === true || String((to.sender_chat || {}).id) === String(cred.channelId);
	if (!onPost && String((to.from || {}).id) !== String(botId)) return null;
	const name = [m.from.first_name, m.from.last_name].filter(Boolean).join(' ');
	return {
		network: 'telegram',
		id: m.chat.id + ':' + m.message_id,
		thread: m.chat.id + ':' + (m.message_thread_id || to.message_id),
		url: tgLink(cred.group, cred.groupUser, m.message_id),
		author: { handle: m.from.username || '', name: name || m.from.username || '', id: String(m.from.id), followers: 0 },
		text: text.slice(0, 1200),
		lang: String(m.from.language_code || '').slice(0, 2),
		createdAt: new Date(m.date * 1000).toISOString(),
		isReply: true,
		metrics: { likes: 0, replies: 0, reposts: 0, views: 0 },
		tags: [],
		liked: false,
		on: m.chat.id + ':' + to.message_id,
		ours: String(to.text || to.caption || '').slice(0, 500),
	};
}

async function telegramClient(saved, f) {
	const cred = Object.assign({}, saved);
	const tg = async (method, params) => {
		try {
			return await tgApi.createApi(cred.token, { fetchImpl: f, timeoutMs: TIMEOUT, retries: 3 })(method, params || {});
		} catch (error) {
			if (error instanceof tgApi.TelegramApiError) {
				const code = error.errorCode || error.status;
				throw new ActError(error.message, code === 401 || code === 403 || code === 429);
			}
			throw error;
		}
	};
	const me = await tg('getMe');
	let last = 0;
	// A group linked after the token was saved is found here and kept, with the error that it was missing cleared.
	let linked = null;
	return {
		account: '@' + me.username,
		// The bot reads no history, so it cannot look for an earlier answer; the stored posts keep one per comment.
		replied: async () => null,
		// Replies to the bot's answers reach it as updates, so the inbox brings them.
		under: async () => [],
		inbox: async (since) => {
			if (!cred.group) {
				const chat = await tg('getChat', { chat_id: cred.channel || TG_CHANNEL });
				if (!chat.linked_chat_id)
					throw new ActError(
						(cred.channel || TG_CHANNEL) +
							" has no discussion group, so there are no comments to read: link one in the channel's settings (Discussion) and make @" +
							me.username +
							' an admin there.'
					);
				const group = await tg('getChat', { chat_id: chat.linked_chat_id }).catch(() => ({ id: chat.linked_chat_id }));
				linked = {
					group: group.id,
					groupTitle: clip(group.title, 120),
					groupUser: clip(group.username, 64),
					channelId: chat.id,
					error: '',
				};
				Object.assign(cred, linked);
			}
			const updates = await tg('getUpdates', {
				offset: cred.offset || undefined,
				limit: 100,
				timeout: 0,
				allowed_updates: ['message'],
			});
			last = updates.reduce((n, u) => Math.max(n, u.update_id), 0);
			return updates
				.map((u) => {
					const c = telegramComment(u.message, cred, me.id);
					return c && Object.assign(c, { update: u.update_id });
				})
				.filter((c) => c && c.createdAt >= since);
		},
		seen: (open) =>
			Object.assign(
				{},
				linked,
				open.length ? { offset: Math.min(...open.map((c) => c.update)) } : last ? { offset: last + 1 } : {}
			),
		detail: async (c) => ({ answered: false, ours: c.ours || '', ourId: c.on || '' }),
		like: async (d) => {
			await tg(
				'setMessageReaction',
				Object.assign(tgIds(d), { reaction: [{ type: 'emoji', emoji: TG_THANKS.test(d.text || '') ? '🙏' : '👍' }] })
			);
			return { url: d.url || '' };
		},
		reply: async (d, text) => {
			const ids = tgIds(d);
			const m = await tg('sendMessage', {
				chat_id: ids.chat_id,
				text,
				reply_parameters: { message_id: ids.message_id, allow_sending_without_reply: true },
				link_preview_options: { is_disabled: true },
			});
			return { id: ids.chat_id + ':' + m.message_id, url: tgLink(ids.chat_id, cred.groupUser, m.message_id) };
		},
	};
}

const CLIENTS = {
	bluesky: blueskyClient,
	mastodon: mastodonClient,
	youtube: youtubeClient,
	telegram: telegramClient,
	facebook: Fb.facebookClient,
	threads: Th.threadsClient,
};

// --- Connections ----------------------------------------------------------------------------------------------

const privateRef = (db, id) => db.collection('engagement_private').doc(id);

async function readCreds(db) {
	const snaps = await db.getAll(...API.map((k) => privateRef(db, k)));
	const out = {};
	API.forEach((k, i) => {
		let v = snaps[i].exists ? snaps[i].data() : null;
		if (k === 'facebook') v = Fb.credFrom(v, process.env) || v;
		if (k === 'threads') v = Th.credFrom(v, process.env) || v;
		if (v && (v.password || v.token || v.refresh)) out[k] = v;
	});
	return out;
}

const HELP = {
	bluesky:
		'Bluesky: paste an app password in Engagement > Accounts (bsky.app > Settings > Privacy and security > App passwords).',
	mastodon: 'Mastodon: Connect Mastodon in Engagement > Accounts while signed in to the brand account.',
	youtube: 'YouTube: Connect YouTube in Engagement > Accounts and pick the QA-lab URL Review channel.',
	facebook: 'Facebook: Page Graph token (FACEBOOK_PAGE_TOKEN) — browser personal login stays off (#3879/#5142).',
	threads: 'Threads: THREADS_TOKEN (scripts/meta-token.js threads) — Instagram login, not personal Facebook (#5138).',
	telegram:
		"Telegram: paste the bot's token in Engagement > Accounts (BotFather > /mybots > API Token) to react to and answer comments under @qalab_live's posts.",
};

/** What Jarvis shows per API network: connected, as whom, the last error. Never a secret. */
async function connections(db) {
	const snaps = await db.getAll(...API.map((k) => privateRef(db, k)));
	return API.map((k, i) => {
		const d = snaps[i].exists ? snaps[i].data() : {};
		const connected = !!(d.password || d.token || d.refresh);
		return {
			network: k,
			name: E.NETWORKS[k].name,
			connected,
			account: clip(d.handle || d.acct || d.channel || (d.page ? 'page ' + d.page : ''), 120),
			bot: d.bot === true,
			connectedAt: clip(d.connectedAt, 30),
			error: clip(d.error, 200),
			errorAt: clip(d.errorAt, 30),
			help: connected ? '' : HELP[k],
		};
	});
}

/** Bluesky: an app password, checked by signing in before it is kept. */

/** Store a Facebook Page token (#5142); never a personal user session. */
async function saveFacebookPage(deps, body) {
	const token = String((body && body.token) || '').trim();
	if (!token || token.length < 20)
		throw new Error('Paste the Facebook Page access token (never a personal user token).');
	const pageId = clip((body && body.pageId) || Fb.DEFAULT_PAGE_ID, 40);
	const page = clip((body && body.page) || Fb.DEFAULT_PAGE, 80).replace(/^@/, '');
	const me = await Fb.graph(deps.fetch, token, '/' + pageId, { fields: 'id,name,username' }).catch((error) => {
		throw new Error('Facebook refused the Page token: ' + error.message);
	});
	await privateRef(deps.db, 'facebook').set({
		token,
		pageId: String(me.id || pageId),
		page: clip(me.username || page, 80),
		handle: 'page ' + clip(me.username || page, 80),
		connectedAt: new Date(deps.now).toISOString(),
		error: '',
	});
	return {
		network: 'facebook',
		account: 'page ' + clip(me.username || page, 80),
		message: 'Facebook Page connected via Graph (personal profile stays off).',
	};
}

async function saveBluesky(deps, body) {
	const handle = clip(body.handle, 120).replace(/^@/, '').toLowerCase();
	const password = String(body.password || '').trim();
	if (!handle) throw new Error('Write the Bluesky handle, like qalaburlreview.bsky.social.');
	if (!APP_PASSWORD.test(password))
		throw new Error(
			'Use an app password (xxxx-xxxx-xxxx-xxxx from bsky.app > Settings > Privacy and security > App passwords), never the account password.'
		);
	const s = await call(deps.fetch, 'https://bsky.social/xrpc/com.atproto.server.createSession', {
		json: { identifier: handle, password },
	}).catch((error) => {
		throw new Error('Bluesky refused the sign-in: ' + error.message);
	});
	await privateRef(deps.db, 'bluesky').set({
		handle: s.handle || handle,
		did: s.did || '',
		password,
		connectedAt: new Date(deps.now).toISOString(),
		error: '',
	});
	return {
		network: 'bluesky',
		account: s.handle || handle,
		message: 'Bluesky is connected as @' + (s.handle || handle) + '.',
	};
}

/**
 * Telegram: the bot's token, checked before it is kept: the bot must see the channel, and the channel's discussion
 * group is where comments are read and answered. The bot sees every comment as an admin of the group (or with its
 * privacy mode off); otherwise only replies to its own messages. What is still missing is saved as the error.
 */
async function saveTelegram(deps, body) {
	const token = String(body.token || '').trim();
	if (!TG_TOKEN.test(token))
		throw new Error('Paste the bot token from BotFather (/mybots > the bot > API Token), like 123456789:AAE….');
	const channel = clip(body.channel || (deps.env || {}).TELEGRAM_CHANNEL || TG_CHANNEL, 64);
	const tg = async (method, params) => {
		try {
			return await tgApi.createApi(token, { fetchImpl: deps.fetch, timeoutMs: TIMEOUT, retries: 3 })(
				method,
				params || {}
			);
		} catch (error) {
			if (error instanceof tgApi.TelegramApiError) throw new Error(error.message);
			throw error;
		}
	};
	const me = await tg('getMe').catch((error) => {
		throw new Error('Telegram refused the token: ' + error.message);
	});
	const chat = await tg('getChat', { chat_id: channel }).catch((error) => {
		throw new Error(
			'@' +
				me.username +
				' cannot see ' +
				channel +
				' (' +
				error.message +
				'). Add it to the channel as an admin first.'
		);
	});
	const hook = await tg('getWebhookInfo').catch(() => ({}));
	let group = null;
	let status = '';
	if (chat.linked_chat_id) {
		group = await tg('getChat', { chat_id: chat.linked_chat_id }).catch(() => ({ id: chat.linked_chat_id, title: '' }));
		status = ((await tg('getChatMember', { chat_id: group.id, user_id: me.id }).catch(() => null)) || {}).status || '';
	}
	const admin = ['administrator', 'creator'].includes(status);
	const inGroup = admin || ['member', 'restricted'].includes(status);
	const where = group && group.title ? '“' + group.title + '”' : 'the discussion group';
	const missing = hook.url
		? 'The bot has a webhook (' + clip(hook.url, 80) + '), so it cannot read updates; remove it with deleteWebhook.'
		: !group
			? channel +
				' has no discussion group: in the channel, Edit > Discussion > add a group and make @' +
				me.username +
				' an admin of it; the bot finds it on its next run.'
			: !inGroup
				? 'Add @' + me.username + ' to ' + where + ' as an admin, then save the token again.'
				: !admin && !me.can_read_all_group_messages
					? 'Make @' +
						me.username +
						' an admin of ' +
						where +
						' so it sees every comment; until then it sees only replies to its own messages.'
					: '';
	let groupInviteLink = '';
	let inviteNote = '';
	if (admin && group && group.id) {
		try {
			const Invites = require('./telegram-invites');
			const ensured = await Invites.ensureGroupInviteLink(tg, { group: group.id });
			groupInviteLink = ensured.link || '';
			if (ensured.error) inviteNote = ' Invite link: ' + ensured.error + '.';
		} catch (error) {
			inviteNote = ' Invite link failed: ' + clip(error.message, 120) + '.';
		}
	}
	await privateRef(deps.db, 'telegram').set({
		token,
		handle: '@' + me.username,
		botId: me.id,
		channel,
		channelId: chat.id,
		group: group ? group.id : null,
		groupTitle: clip(group && group.title, 120),
		groupUser: clip(group && group.username, 64),
		groupInviteLink: groupInviteLink || null,
		admin,
		connectedAt: new Date(deps.now).toISOString(),
		error: missing,
	});
	return {
		network: 'telegram',
		account: '@' + me.username,
		message:
			'Telegram is connected as @' +
			me.username +
			'. ' +
			(missing || 'It reacts to and answers comments under ' + channel + "'s posts in " + where + '.') +
			(groupInviteLink ? ' Discussion invite: ' + groupInviteLink + '.' : inviteNote),
	};
}

/**
 * The same save from telegram-connect.yml, which holds the repo's TELEGRAM_BOT_TOKEN, without the owner's sign-in. A
 * bot token is its own proof: only one Telegram says belongs to our bot (TELEGRAM_BOT, default qalab_live_bot) is
 * kept, and the channel is never the caller's to choose.
 */
/** Store a Threads user token (#5138); Instagram OAuth — never personal Facebook. */
async function saveThreads(deps, body) {
	const token = String((body && body.token) || '').trim();
	if (!token || token.length < 20) throw new Error('Paste the Threads user token (meta-token.js threads).');
	const me = await Th.graph(deps.fetch, token, '/me', { fields: 'id,username,name' }).catch((error) => {
		throw new Error('Threads refused the token: ' + error.message);
	});
	const handle = clip(me.username || (body && body.handle) || Th.DEFAULT_USER, 80).replace(/^@/, '');
	await privateRef(deps.db, 'threads').set({
		token,
		userId: String(me.id || ''),
		handle,
		connectedAt: new Date(deps.now).toISOString(),
		error: '',
	});
	return {
		network: 'threads',
		account: '@' + handle,
		message: 'Threads connected via Graph (personal Facebook stays off).',
	};
}

/** CI seed for engagement_private/threads (#5138): token proves itself via Graph. */
async function connectThreadsCi(deps, body) {
	return saveThreads(deps, body);
}

async function connectTelegramCi(deps, body) {
	const want = String((deps.env || {}).TELEGRAM_BOT || 'qalab_live_bot')
		.replace(/^@/, '')
		.toLowerCase();
	const token = String((body || {}).token || '').trim();
	if (!TG_TOKEN.test(token)) throw new Error('That is not a bot token.');
	const me =
		(await tgApi
			.createApi(token, { fetchImpl: deps.fetch, timeoutMs: TIMEOUT, retries: 3 })('getMe', {})
			.catch(() => {
				throw new Error('Telegram refused the token.');
			})) || {};
	if (String(me.username || '').toLowerCase() !== want) throw new Error('That token is not @' + want + "'s.");
	return saveTelegram(deps, { token });
}

/** CI seed for engagement_private/facebook (#5142): the Page token proves itself via Graph (like Telegram CI). */
async function connectFacebookCi(deps, body) {
	const token = String((body || {}).token || '').trim();
	const pageId = clip((body || {}).pageId || Fb.DEFAULT_PAGE_ID, 40);
	const page = clip((body || {}).page || Fb.DEFAULT_PAGE, 80);
	if (!token || token.length < 20) throw new Error('FACEBOOK_PAGE_TOKEN missing or too short.');
	return saveFacebookPage(deps, { token, pageId, page });
}

async function mastodonApp(deps, base, redirect) {
	const ref = privateRef(deps.db, 'mastodon_app');
	const snap = await ref.get();
	const app = snap.exists ? snap.data() : null;
	if (app && app.base === base && app.redirect === redirect && app.scopes === MASTODON_SCOPES) return app;
	const got = await call(deps.fetch, base + '/api/v1/apps', {
		json: {
			client_name: 'QA-lab engagement',
			redirect_uris: redirect,
			scopes: MASTODON_SCOPES,
			website: 'https://carlosandmunoz.com',
		},
	});
	const next = {
		base,
		redirect,
		scopes: MASTODON_SCOPES,
		clientId: got.client_id,
		clientSecret: got.client_secret,
		at: new Date(deps.now).toISOString(),
	};
	await ref.set(next);
	return next;
}

/** The sign-in page for Connect YouTube or Connect Mastodon; it comes back to redirect (the booking function's /callback). */
async function connectUrl(deps, network, redirect, keys) {
	const state = crypto.randomBytes(16).toString('hex');
	await privateRef(deps.db, 'state').set({ state, network, at: deps.now });
	if (network === 'youtube') {
		if (!keys.clientId) throw new Error('Set GOOGLE_CALENDAR_CLIENT_ID in functions/.env first.');
		const url = new URL(GOOGLE_AUTH);
		Object.entries({
			client_id: keys.clientId,
			redirect_uri: redirect,
			response_type: 'code',
			scope: YT_SCOPE,
			access_type: 'offline',
			prompt: 'consent select_account',
			state,
		}).forEach(([k, v]) => url.searchParams.set(k, v));
		return { url: url.toString() };
	}
	if (network === 'mastodon') {
		const base = String((deps.env || {}).MASTODON_URL || 'https://mastodon.social').replace(/(?<!\/)\/+$/, '');
		const app = await mastodonApp(deps, base, redirect);
		const url = new URL(base + '/oauth/authorize');
		Object.entries({
			client_id: app.clientId,
			redirect_uri: redirect,
			response_type: 'code',
			scope: MASTODON_SCOPES,
			state,
			force_login: 'false',
		}).forEach(([k, v]) => url.searchParams.set(k, v));
		return { url: url.toString() };
	}
	throw new Error(
		"Connect works for YouTube and Mastodon; Bluesky takes an app password and Telegram the bot's token."
	);
}

/** The OAuth return. null when the state is not ours (the calendar's connect uses the same callback). */
async function connectCallback(deps, query, redirect, keys) {
	const ref = privateRef(deps.db, 'state');
	const snap = await ref.get();
	const s = snap.exists ? snap.data() : {};
	const state = String((query || {}).state || '');
	if (!state || state !== s.state) return null;
	await ref.delete();
	if (deps.now - Number(s.at) > STATE_MS)
		return { ok: false, message: 'This link expired. Connect ' + E.NETWORKS[s.network].name + ' again from Jarvis.' };
	if (query.error)
		return { ok: false, message: E.NETWORKS[s.network].name + ' did not connect: ' + clip(query.error, 80) + '.' };
	const code = String(query.code || '');
	const at = new Date(deps.now).toISOString();
	if (s.network === 'youtube') {
		const tok = await call(deps.fetch, GOOGLE_TOKEN, {
			form: {
				code,
				client_id: keys.clientId,
				client_secret: keys.secret,
				redirect_uri: redirect,
				grant_type: 'authorization_code',
			},
		});
		if (!tok.refresh_token)
			return {
				ok: false,
				message:
					"Google sent no refresh token. Remove the app's access at myaccount.google.com/permissions and connect again.",
			};
		const ch = ((
			await call(deps.fetch, YT + 'channels?part=snippet&mine=true', {
				headers: { Authorization: 'Bearer ' + tok.access_token },
			})
		).items || [])[0];
		if (!ch)
			return {
				ok: false,
				message: 'That Google account has no YouTube channel. Connect again and pick the QA-lab URL Review channel.',
			};
		await privateRef(deps.db, 'youtube').set({
			refresh: tok.refresh_token,
			channelId: ch.id,
			channel: (ch.snippet || {}).title || '',
			scope: String(tok.scope || ''),
			connectedAt: at,
			error: '',
		});
		return {
			ok: true,
			network: 'youtube',
			message:
				'YouTube is connected as ' +
				((ch.snippet || {}).title || ch.id) +
				'. Likes, subscribes and approved comments go out from that channel.',
		};
	}
	if (s.network === 'mastodon') {
		const app = (await privateRef(deps.db, 'mastodon_app').get()).data() || {};
		const tok = await call(deps.fetch, app.base + '/oauth/token', {
			form: {
				grant_type: 'authorization_code',
				code,
				client_id: app.clientId,
				client_secret: app.clientSecret,
				redirect_uri: redirect,
				scope: MASTODON_SCOPES,
			},
		});
		const auth = { Authorization: 'Bearer ' + tok.access_token };
		const me = await call(deps.fetch, app.base + '/api/v1/accounts/verify_credentials', { headers: auth });
		// An account that likes and follows by itself says so (Carlos, #1988): Mastodon shows it as a bot.
		const bot =
			me.bot === true ||
			(await call(deps.fetch, app.base + '/api/v1/accounts/update_credentials', {
				method: 'PATCH',
				headers: auth,
				form: { bot: 'true' },
			}).then(
				(x) => x.bot === true,
				() => false
			));
		await privateRef(deps.db, 'mastodon').set({
			base: app.base,
			token: tok.access_token,
			acct: me.acct || me.username || '',
			bot,
			connectedAt: at,
			error: '',
		});
		return {
			ok: true,
			network: 'mastodon',
			message:
				'Mastodon is connected as @' +
				(me.acct || me.username) +
				(bot
					? ', marked as an automated account.'
					: '. Mark it as a bot in Preferences > Profile; the flag did not save.'),
		};
	}
	return { ok: false, message: 'Unknown network.' };
}

async function disconnect(db, network) {
	if (!API.includes(network))
		throw new Error('Only ' + API.map((k) => E.NETWORKS[k].name).join(', ') + ' connect here.');
	await privateRef(db, network).delete();
	return {
		network,
		message: E.NETWORKS[network].name + ' is disconnected; nothing goes out there until you connect it again.',
	};
}

// --- Carrying the plan out --------------------------------------------------------------------------------------

const plannedAt = (doc) => Date.parse(doc.decidedAgainAt || doc.seenAt || 0) || 0;

async function client(deps, network, cred) {
	try {
		return { c: await CLIENTS[network](cred, deps.fetch, deps.now, deps.keys || {}) };
	} catch (error) {
		return { error: error.message, fatal: true };
	}
}

async function count(deps, network, key) {
	await deps.db
		.collection('engagement_daily')
		.doc(E.bogotaDay(deps.now))
		.set({ n: { [network]: { [key]: deps.inc(1) } } }, { merge: true });
}

async function recordThrottleSuccess(db, network, now) {
	const snap = await privateRef(db, network)
		.get()
		.catch(() => null);
	const cur = snap && snap.exists ? snap.data() : {};
	const next = Throttle.onSuccess((cur || {}).throttle, now);
	await privateRef(db, network)
		.set(Throttle.privatePatch(next), { merge: true })
		.catch(() => null);
}

async function noteError(db, network, message, now) {
	const snap = await privateRef(db, network)
		.get()
		.catch(() => null);
	const cur = snap && snap.exists ? snap.data() : {};
	const next = Throttle.onFailure((cur || {}).throttle, message, now);
	await privateRef(db, network)
		.set(
			Object.assign({ error: clip(message, 200), errorAt: new Date(now).toISOString() }, Throttle.privatePatch(next)),
			{ merge: true }
		)
		.catch(() => null);
}

/** The mini report card for a report reply on a network that takes one: { card } or { error }; {} for other replies. */
async function drawCard(deps, doc) {
	if (!Card.wants(doc)) return {};
	try {
		return { card: await (deps.card || Card.render)(doc) };
	} catch (error) {
		return { error: 'The card was not drawn: ' + error.message };
	}
}

/** What a posted report reply records of its card: attached, or text with why. */
function cardFields(doc, attached, error) {
	if (!Card.wants(doc)) return {};
	return {
		'actions.reply.card': attached ? 'attached' : 'text',
		'actions.reply.cardError': attached ? '' : clip(error || 'The card did not go with it.', 200),
	};
}

/** One approved caption edit on our own post (#3588). */
async function sendEdit(deps, c, task) {
	const e = task.doc.actions.edit;
	const tries = (e.tries || 0) + 1;
	const at = new Date(deps.now).toISOString();
	try {
		if (!c.edit) throw new ActError(E.NETWORKS[task.doc.network].name + ' does not edit captions here.', true);
		const out = await c.edit(Object.assign({ key: task.key }, task.doc), e.draft, e.lang || task.doc.lang);
		await task.ref.update({
			'actions.edit.status': 'posted',
			'actions.edit.postedAt': at,
			'actions.edit.url': out.url || task.doc.url || '',
			'actions.edit.tries': tries,
			'actions.edit.error': '',
			updatedAt: at,
		});
		await count(deps, task.doc.network, 'edit_posted');
		return { status: 'posted', url: out.url || '' };
	} catch (error) {
		const last = !error.fatal && tries >= MAX_TRIES;
		await task.ref.update(
			Object.assign(
				{
					'actions.edit.error': clip(error.message, 200),
					'actions.edit.tries': error.fatal ? tries - 1 : tries,
					updatedAt: at,
				},
				last ? { 'actions.edit.status': 'failed' } : {}
			)
		);
		if (last) await count(deps, task.doc.network, 'edit_failed');
		return { status: last ? 'failed' : 'approved', error: error.message, fatal: error.fatal };
	}
}

/** One approved reply out, unless our account already answered there. Returns { status, url, error }. */
async function sendReply(deps, c, task) {
	const r = task.doc.actions.reply;
	const tries = (r.tries || 0) + 1;
	const at = new Date(deps.now).toISOString();
	try {
		let doc = task.doc;
		if (P.needsLatest(doc)) {
			const bound = await P.bindLatest(deps.fetch, doc, deps.now);
			if (!bound) {
				await task.ref.update({
					'actions.reply.status': 'failed',
					'actions.reply.at': at,
					'actions.reply.error': 'No post of theirs in the last year on their profile.',
					'actions.reply.tries': tries,
					updatedAt: at,
				});
				await count(deps, doc.network, 'failed');
				return { status: 'failed', error: 'No post of theirs in the last year on their profile.' };
			}
			await task.ref.update(Object.assign({}, bound.patch, { updatedAt: at }));
			doc = bound.doc;
		}
		const d = Object.assign({ key: task.key }, doc);
		const had = (doc.ownerTags || {}).kind === 'tags' ? null : await c.replied(d);
		if (had) {
			await task.ref.update({
				'actions.reply.status': 'replied',
				'actions.reply.at': at,
				'actions.reply.url': had.url || '',
				'actions.reply.uri': had.uri || '',
				'actions.reply.error': 'We had already replied there, so this one was not sent.',
				updatedAt: at,
			});
			await count(deps, doc.network, 'already');
			return { status: 'replied', url: had.url || '' };
		}
		const card = await drawCard(deps, doc);
		const out = await c.reply(d, r.draft, r.lang || doc.lang, card.card);
		await task.ref.update(
			Object.assign(
				{
					'actions.reply.status': 'posted',
					'actions.reply.postedAt': at,
					'actions.reply.url': out.url || '',
					'actions.reply.uri': out.uri || '',
					'actions.reply.id': out.id || '',
					'actions.reply.tries': tries,
					'actions.reply.error': '',
					updatedAt: at,
				},
				cardFields(doc, out.card === 'attached', card.error || out.cardError)
			)
		);
		await count(deps, doc.network, 'posted');
		await recordThrottleSuccess(deps.db, doc.network, deps.now);
		if (doc.campaign === 'report-reply')
			await deps.db
				.collection('engagement_daily')
				.doc(E.bogotaDay(deps.now))
				.set({ report: { posted: deps.inc(1) } }, { merge: true });
		return { status: 'posted', url: out.url || '' };
	} catch (error) {
		const last = !error.fatal && tries >= MAX_TRIES;
		await task.ref.update(
			Object.assign(
				{
					'actions.reply.error': clip(error.message, 200),
					'actions.reply.tries': error.fatal ? tries - 1 : tries,
					updatedAt: at,
				},
				last ? { 'actions.reply.status': 'failed' } : {}
			)
		);
		if (last) await count(deps, task.doc.network, 'failed');
		return { status: last ? 'failed' : 'approved', error: error.message, fatal: error.fatal };
	}
}

async function sendAction(deps, c, task) {
	const at = new Date(deps.now).toISOString();
	const k = 'actions.' + task.action + '.';
	try {
		const out = await c[task.action](Object.assign({ key: task.key }, task.doc));
		await task.ref.update({
			[k + 'status']: 'done',
			[k + 'at']: at,
			[k + 'url']: (out && out.url) || '',
			[k + 'uri']: (out && out.uri) || '',
			updatedAt: at,
		});
		await count(deps, task.doc.network, task.action + '_done');
		await recordThrottleSuccess(deps.db, task.doc.network, deps.now);
		return { status: 'done' };
	} catch (error) {
		if (error.fatal) {
			await noteError(deps.db, task.doc.network, error.message, deps.now);
			return { status: 'planned', error: error.message, fatal: true };
		}
		await task.ref.update({
			[k + 'status']: 'failed',
			[k + 'at']: at,
			[k + 'error']: clip(error.message, 200),
			updatedAt: at,
		});
		await count(deps, task.doc.network, 'act_failed');
		await noteError(deps.db, task.doc.network, error.message, deps.now);
		return { status: 'failed', error: error.message };
	}
}

async function mark(deps, task, status, error) {
	const at = new Date(deps.now).toISOString();
	const k = 'actions.' + task.action + '.';
	await task.ref.update(
		Object.assign({ [k + 'status']: status, [k + 'at']: at, updatedAt: at }, error ? { [k + 'error']: error } : {})
	);
	if (status === 'dry') await count(deps, task.doc.network, task.action + '_dry');
}

/**
 * One pass over the plan. deps: { db, fetch, now, inc, keys: { clientId, secret }, sleep }.
 * Returns per network what happened: { done, dry, missed, failed, posted, error }.
 */
async function carryOut(deps, conf) {
	const { db, now } = deps;
	const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
	const out = Object.fromEntries(
		API.map((k) => [k, { done: 0, dry: 0, missed: 0, failed: 0, posted: 0, already: 0, error: '' }])
	);
	if (conf.paused) return out;
	const docs = (snap) =>
		snap.docs.map((d) => ({ key: d.id, ref: d.ref, doc: d.data() })).filter((t) => E.carrier(t.doc) === 'api');
	const planned = (
		await Promise.all(
			CARRIED.map((a) =>
				db
					.collection('engagement_posts')
					.where('actions.' + a + '.status', '==', 'planned')
					.limit(300)
					.get()
					.then((s) => docs(s).map((t) => Object.assign(t, { action: a })))
			)
		)
	)
		.flat()
		.sort((a, b) => (b.doc.score || 0) - (a.doc.score || 0));
	const replies = docs(
		await db.collection('engagement_posts').where('actions.reply.status', '==', 'approved').limit(80).get()
	).sort((a, b) => {
		const ai = a.doc.campaign === 'report-reply' ? 0 : 1;
		const bi = b.doc.campaign === 'report-reply' ? 0 : 1;
		if (ai !== bi) return ai - bi;
		return String(((a.doc.actions || {}).reply || {}).decidedAt || '').localeCompare(
			String(((b.doc.actions || {}).reply || {}).decidedAt || '')
		);
	});
	const edits = docs(
		await db.collection('engagement_posts').where('actions.edit.status', '==', 'approved').limit(20).get()
	);
	const creds = await readCreds(db);

	for (const network of API) {
		const tally = out[network];
		const mine = planned.filter((t) => t.doc.network === network);
		const fresh = [];
		for (const t of mine) {
			if (plannedAt(t.doc) < now - ACT_WINDOW) {
				await mark(
					deps,
					t,
					'missed',
					creds[network] ? 'The 6-hour window passed.' : E.NETWORKS[network].name + ' was not connected.'
				);
				tally.missed += 1;
			} else if (!conf.live) {
				await mark(deps, t, 'dry');
				tally.dry += 1;
			} else fresh.push(t);
		}
		const waiting = replies
			.filter((t) => t.doc.network === network)
			.concat(edits.filter((t) => t.doc.network === network));
		if (!creds[network] || (!fresh.length && !waiting.length)) continue;
		const got = await client(deps, network, creds[network]);
		if (got.error) {
			tally.error = got.error;
			await noteError(db, network, got.error, now);
			continue;
		}
		let sent = 0;
		for (const t of waiting) {
			const r =
				((t.doc.actions || {}).edit || {}).status === 'approved'
					? await sendEdit(deps, got.c, t)
					: await sendReply(deps, got.c, t);
			if (r.status === 'posted') tally.posted += 1;
			else if (r.status === 'replied') tally.already += 1;
			else if (r.status === 'failed') tally.failed += 1;
			if (r.fatal) {
				tally.error = r.error;
				break;
			}
			sent += 1;
			await sleep(GAP);
		}
		if (tally.error) {
			await noteError(db, network, tally.error, now);
			continue;
		}
		for (const t of fresh.slice(0, Math.max(0, PER_RUN - sent))) {
			const r = await sendAction(deps, got.c, t);
			if (r.status === 'done') tally.done += 1;
			else if (r.status === 'failed') tally.failed += 1;
			if (r.fatal) {
				tally.error = r.error;
				await noteError(db, network, r.error, now);
				break;
			}
			await sleep(GAP);
		}
		if (!tally.error && creds[network].error) await privateRef(db, network).set({ error: '' }, { merge: true });
	}
	return out;
}

/** An approved reply out at once, so Carlos sees it posted in the toast. */
async function replyNow(deps, key) {
	const ref = deps.db.collection('engagement_posts').doc(key);
	const snap = await ref.get();
	const doc = snap.exists ? snap.data() : null;
	if (!doc || E.carrier(doc) !== 'api') return { status: 'approved' };
	if (((doc.actions || {}).reply || {}).status !== 'approved')
		return { status: ((doc.actions || {}).reply || {}).status || '' };
	const cred = (await readCreds(deps.db))[doc.network];
	if (!cred) return { status: 'approved', error: E.NETWORKS[doc.network].name + ' is not connected' };
	const got = await client(deps, doc.network, cred);
	if (got.error) {
		await noteError(deps.db, doc.network, got.error, deps.now);
		return { status: 'approved', error: got.error };
	}
	return sendReply(deps, got.c, { key, ref, doc });
}

/**
 * The comments under our posted replies that we have not both liked and answered, for the chain pass in
 * jarvis-engagement. Returns { found: [{ parent: { key, ...doc }, comments }], checked, errors: { network: message } };
 * each comment is a post in the scout's shape with liked and answered as our account sees them.
 */
async function pendingChains(deps) {
	const { db, now } = deps;
	const at = new Date(now).toISOString();
	const since = new Date(now - CHAIN_DAYS * 24 * HOUR).toISOString();
	const recheck = new Date(now - CHAIN_EVERY).toISOString();
	const snap = await db.collection('engagement_posts').where('actions.reply.status', '==', 'posted').limit(300).get();
	const posted = snap.docs
		.map((d) => ({ key: d.id, ref: d.ref, doc: d.data() }))
		.filter(
			(t) =>
				API.includes(t.doc.network) &&
				(String(t.doc.actions.reply.postedAt || '') >= since || String(t.doc.chainUntil || '') > at) &&
				String(t.doc.chainAt || '') < recheck
		)
		.sort((a, b) => String(b.doc.actions.reply.postedAt).localeCompare(String(a.doc.actions.reply.postedAt)));
	const out = { found: [], checked: 0, errors: {} };
	if (!posted.length) return out;
	const creds = await readCreds(db);
	for (const network of API) {
		const mine = posted.filter((t) => t.doc.network === network).slice(0, CHAIN_PER_RUN);
		if (!creds[network] || !mine.length) continue;
		const got = await client(deps, network, creds[network]);
		if (got.error) {
			out.errors[network] = got.error;
			continue;
		}
		for (const t of mine) {
			try {
				const comments = (await got.c.under(t.doc.actions.reply, t.doc)).filter(
					(c) => c && c.id && !(c.liked && c.answered)
				);
				await t.ref.update({ chainAt: at });
				out.checked += 1;
				if (comments.length) out.found.push({ parent: Object.assign({ key: t.key }, t.doc), comments });
			} catch (error) {
				if (error.fatal) {
					out.errors[network] = error.message;
					break;
				}
			}
		}
	}
	return out;
}

/**
 * Comments on our own posts and clips (#2447): each network's notifications (Bluesky replies, mentions and quotes,
 * Mastodon mentions, YouTube comment threads on our channel, Telegram comments in the discussion group), read at most
 * once per CHAIN_EVERY. handled(keys) answers the keys already stored, which are not looked at again; a client with
 * seen(open) gets the ones still open, and what it returns is merged into its engagement_private document. Same
 * { found, checked, errors } as pendingChains; each found parent is our post ({ own: true }), with what we wrote as the reply's draft.
 */
async function pendingInbox(deps, handled) {
	const { db, now } = deps;
	const at = new Date(now).toISOString();
	const since = new Date(now - CHAIN_DAYS * 24 * HOUR).toISOString();
	const stateRef = privateRef(db, 'inbox');
	const state = ((await stateRef.get()).data() || {}).at || {};
	const out = { found: [], checked: 0, errors: {} };
	const due = API.filter((k) => String(state[k] || '') < new Date(now - CHAIN_EVERY).toISOString());
	if (!due.length) return out;
	const creds = await readCreds(db);
	for (const network of due) {
		if (!creds[network]) continue;
		const got = await client(deps, network, creds[network]);
		if (got.error) {
			out.errors[network] = got.error;
			continue;
		}
		try {
			const items = (await got.c.inbox(since)).filter((c) => c && c.id);
			const skip = await handled(items.map((c) => E.keyOf(network, c.id)));
			const open = items.filter((x) => !skip.has(E.keyOf(network, x.id)));
			if (got.c.seen) await privateRef(db, network).set(got.c.seen(open), { merge: true });
			for (const c of open.slice(0, CHAIN_PER_RUN)) {
				const d = await got.c.detail(c);
				out.checked += 1;
				if (c.liked && d.answered) continue;
				const parent = {
					key: '',
					own: true,
					network,
					id: d.ourId || c.on || '',
					thread: c.thread || c.id,
					text: '',
					score: 0,
					actions: { reply: { draft: d.ours } },
				};
				out.found.push({ parent, comments: [Object.assign({}, c, { answered: d.answered })] });
			}
			state[network] = at;
		} catch (error) {
			out.errors[network] = error.message;
		}
	}
	await stateRef.set({ at: state }, { merge: true });
	return out;
}

module.exports = {
	ACT_WINDOW,
	PER_RUN,
	MAX_TRIES,
	MASTODON_SCOPES,
	YT_SCOPE,
	API,
	ActError,
	CHAIN_DAYS,
	CHAIN_PER_RUN,
	carryOut,
	replyNow,
	pendingChains,
	pendingInbox,
	connections,
	saveBluesky,
	saveFacebookPage,
	saveThreads,
	saveTelegram,
	connectTelegramCi,
	connectThreadsCi,
	connectFacebookCi,
	connectUrl,
	connectCallback,
	disconnect,
	readCreds,
	CLIENTS,
	call,
	linkFacets,
	mentionFacets,
	drawCard,
	cardFields,
	telegramComment,
};
