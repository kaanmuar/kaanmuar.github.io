'use strict';
/*
 * Facebook Page engagement via Graph API (#5142 / #3879): act as the QA-lab Page with
 * FACEBOOK_PAGE_TOKEN — never Carlos's personal profile (browser FB stays PAUSED).
 *
 * Graph cannot search strangers' feed posts. This path covers our Page: recent posts,
 * comments under them, reply/like as the Page. Field keyword discovery stays off for FB.
 */
const GRAPH = 'https://graph.facebook.com/' + (process.env.FACEBOOK_GRAPH_VERSION || 'v23.0');
const DEFAULT_PAGE_ID = '1384763784723160';
const DEFAULT_PAGE = 'qalaburlreview';

const clip = (v, n) =>
	String(v == null ? '' : v)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, n || 200);

/** Credentials from engagement_private/facebook or env. */
function credFrom(doc, env) {
	const d = doc || {};
	const e = env || {};
	const token = clip(d.token || e.FACEBOOK_PAGE_TOKEN, 500);
	const pageId = clip(d.pageId || e.FACEBOOK_PAGE_ID || DEFAULT_PAGE_ID, 40);
	const page = clip(d.page || e.FACEBOOK_PAGE || DEFAULT_PAGE, 80).replace(/^@/, '');
	if (!token) return null;
	return { token, pageId, page };
}

async function graph(fetchImpl, token, path, params, method, body) {
	const url = new URL(GRAPH + path);
	const q = Object.assign({}, params || {});
	Object.entries(q).forEach(([k, v]) => {
		if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
	});
	// Prefer Authorization header so the token is less likely to land in error URL logs (#5142).
	const isPost = (method || 'GET').toUpperCase() !== 'GET';
	const res = await fetchImpl(url.toString(), {
		method: method || 'GET',
		headers: Object.assign({ authorization: 'Bearer ' + token }, isPost ? { 'content-type': 'application/json' } : {}),
		body: isPost ? JSON.stringify(body || {}) : undefined,
		signal: AbortSignal.timeout(30000),
	});
	const json = await res.json().catch(() => ({}));
	if (!res.ok || json.error) {
		const msg = clip((json.error && json.error.message) || 'HTTP ' + res.status, 200);
		const err = new Error('Facebook Graph: ' + msg);
		err.fatal = /oauth|session|expired|invalid|permission|(#190)|(#200)/i.test(msg);
		throw err;
	}
	return json;
}

/** Map a Graph comment into an engagement post shape (chain under our Page post). */
function commentPost(page, pagePost, c) {
	const from = c.from || {};
	const id = String(c.id || '');
	const parentId = String(pagePost.id || '');
	return {
		network: 'facebook',
		id,
		url: 'https://www.facebook.com/' + id,
		author: {
			handle: clip(from.id || from.name, 80),
			name: clip(from.name || from.id, 120),
			id: clip(from.id, 40),
		},
		text: clip(c.message, 2000),
		lang: '',
		createdAt: c.created_time || '',
		isReply: true,
		thread: parentId,
		on: parentId,
		metrics: { likes: Number(c.like_count) || 0, replies: 0, reposts: 0, views: 0 },
		via: 'api',
		liked: c.user_likes === true,
	};
}

function isOwnComment(c, pageId) {
	return String((c && c.from && c.from.id) || '') === String(pageId || '');
}

function pageAnswered(comments, pageId) {
	return (comments || []).some((c) => isOwnComment(c, pageId));
}

/** Recent Page posts → comment posts for chain engagement (skip the Page's own comments). */
function commentsFromFeed(page, feed, pageId) {
	const out = [];
	(feed.data || []).forEach((post) => {
		((post.comments && post.comments.data) || []).forEach((c) => {
			if (isOwnComment(c, pageId || page)) return;
			out.push(commentPost(page, post, c));
		});
	});
	return out;
}

function sinceOk(createdAt, since) {
	if (!since) return true;
	const a = Date.parse(createdAt);
	const b = Date.parse(since);
	if (Number.isFinite(a) && Number.isFinite(b)) return a >= b;
	return String(createdAt || '') >= String(since);
}

/**
 * Graph client for engagement-act CLIENTS.facebook.
 * Signature matches other CLIENTS: (cred, fetch, now, keys).
 */
async function facebookClient(cred, f) {
	const c = credFrom(cred, process.env);
	if (!c) throw Object.assign(new Error('Facebook Page token is not connected.'), { fatal: true });
	const call = (path, params, method, body) => graph(f, c.token, path, params, method, body);

	const me = await call('/' + c.pageId, { fields: 'id,name,username' });
	const page = clip(me.username || c.page, 80);
	const pageId = String(me.id || c.pageId);

	return {
		account: 'page ' + page,
		async inbox(since) {
			const feed = await call('/' + pageId + '/feed', {
				fields:
					'id,message,created_time,comments.limit(25){id,message,created_time,from,like_count,user_likes,comments.limit(10){id,from}}',
				limit: 15,
			});
			return commentsFromFeed(page, feed, pageId).filter((x) => sinceOk(x.createdAt, since));
		},
		async detail(comment) {
			const postId = comment.on || '';
			let ours = '';
			let answered = false;
			if (comment.id) {
				const nested = await call('/' + encodeURIComponent(comment.id) + '/comments', {
					fields: 'id,from',
					limit: 25,
				}).catch(() => ({ data: [] }));
				answered = pageAnswered(nested.data || [], pageId);
			}
			if (postId) {
				const post = await call('/' + encodeURIComponent(postId), { fields: 'id,message,from' }).catch(() => null);
				ours = post ? clip(post.message, 500) : '';
			}
			return { answered, ours, ourId: postId };
		},
		async under(reply) {
			const id = (reply && (reply.id || reply.uri)) || '';
			if (!id) return [];
			const nested = await call('/' + encodeURIComponent(id) + '/comments', {
				fields: 'id,message,created_time,from,like_count,user_likes',
				limit: 25,
			}).catch(() => ({ data: [] }));
			return (nested.data || []).filter((c) => !isOwnComment(c, pageId)).map((c) => commentPost(page, { id }, c));
		},
		async like(d) {
			await call('/' + encodeURIComponent(d.id) + '/likes', null, 'POST');
			return {};
		},
		async reply(d, text) {
			const out = await call('/' + encodeURIComponent(d.id) + '/comments', null, 'POST', { message: text });
			const id = String(out.id || '');
			return { id, url: id ? 'https://www.facebook.com/' + id : '', uri: id };
		},
		async replied() {
			return null;
		},
		async follow() {
			throw Object.assign(new Error('Facebook Pages do not follow accounts here.'), { fatal: true });
		},
		async repost() {
			throw Object.assign(new Error('Facebook Pages do not repost field posts via Graph.'), { fatal: true });
		},
	};
}

module.exports = {
	GRAPH,
	DEFAULT_PAGE_ID,
	DEFAULT_PAGE,
	credFrom,
	commentPost,
	commentsFromFeed,
	isOwnComment,
	pageAnswered,
	sinceOk,
	facebookClient,
	graph,
};
