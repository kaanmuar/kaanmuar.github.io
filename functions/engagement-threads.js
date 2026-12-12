'use strict';
/*
 * Threads Graph API engagement (#5138): act as @qaurlreview with THREADS_TOKEN.
 * Does not use Carlos's personal Facebook (deactivated on purpose). Browser vault
 * login remains optional for field search; keyword_search here is limited to own posts
 * until broader Meta permissions exist.
 */
const GRAPH = 'https://graph.threads.net/' + (process.env.THREADS_GRAPH_VERSION || 'v1.0');
const DEFAULT_USER = 'qaurlreview';

const clip = (v, n) =>
	String(v == null ? '' : v)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, n || 200);

function credFrom(doc, env) {
	const d = doc || {};
	const e = env || {};
	const token = clip(d.token || e.THREADS_TOKEN, 500);
	const userId = clip(d.userId || e.THREADS_USER_ID, 40);
	const handle = clip(d.handle || e.THREADS_HANDLE || DEFAULT_USER, 80).replace(/^@/, '');
	if (!token) return null;
	return { token, userId, handle };
}

async function graph(fetchImpl, token, path, params, method, body) {
	const url = new URL(GRAPH + path);
	const isPost = (method || 'GET').toUpperCase() !== 'GET';
	const q = Object.assign({}, isPost ? {} : params || {});
	Object.entries(q).forEach(([k, v]) => {
		if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
	});
	const form = isPost
		? new URLSearchParams(Object.assign({ access_token: token }, params || {}, body || {})).toString()
		: undefined;
	const res = await fetchImpl(url.toString(), {
		method: method || 'GET',
		headers: isPost
			? { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Bearer ' + token }
			: { authorization: 'Bearer ' + token },
		body: form,
		signal: AbortSignal.timeout(30000),
	});
	const json = await res.json().catch(() => ({}));
	if (!res.ok || json.error) {
		const msg = clip((json.error && json.error.message) || 'HTTP ' + res.status, 200);
		const err = new Error('Threads Graph: ' + msg);
		err.fatal = /oauth|session|expired|invalid|permission|(#190)|(#10)/i.test(msg);
		throw err;
	}
	return json;
}

function replyPost(handle, parentId, r) {
	const id = String(r.id || '');
	const user = clip(r.username || r.handle, 80).replace(/^@/, '');
	return {
		network: 'threads',
		id,
		url: clip(r.permalink, 300) || (user ? 'https://www.threads.com/@' + user + '/post/' + id : ''),
		author: { handle: user || id, name: user || id, id: clip(r.user_id || r.id, 40) },
		text: clip(r.text, 2000),
		lang: '',
		createdAt: r.timestamp || '',
		isReply: true,
		thread: String(parentId || ''),
		on: String(parentId || ''),
		metrics: { likes: 0, replies: 0, reposts: 0, views: 0 },
		via: 'api',
	};
}

function sinceOk(createdAt, since) {
	if (!since) return true;
	const a = Date.parse(createdAt);
	const b = Date.parse(since);
	if (Number.isFinite(a) && Number.isFinite(b)) return a >= b;
	return String(createdAt || '') >= String(since);
}

/** Own replies surface (me/replies) as engagement inbox posts. */
function repliesInbox(handle, rows) {
	return (rows || []).map((r) => replyPost(handle, r.root_post || r.replied_to || '', r));
}

async function threadsClient(cred, f) {
	const c = credFrom(cred, process.env);
	if (!c) throw Object.assign(new Error('Threads token is not connected.'), { fatal: true });
	const call = (path, params, method, body) => graph(f, c.token, path, params, method, body);

	const me = await call('/me', { fields: 'id,username,name' });
	const handle = clip(me.username || c.handle, 80).replace(/^@/, '');
	const userId = String(me.id || c.userId || '');

	return {
		account: '@' + handle,
		async inbox(since) {
			const got = await call('/me/replies', {
				fields: 'id,text,username,timestamp,permalink,media_type',
				limit: 25,
			}).catch(() => ({ data: [] }));
			return repliesInbox(handle, got.data || []).filter((x) => sinceOk(x.createdAt, since));
		},
		async detail(comment) {
			let answered = false;
			if (comment.id) {
				const nested = await call('/' + encodeURIComponent(comment.id) + '/replies', {
					fields: 'id,username',
					limit: 25,
				}).catch(() => ({ data: [] }));
				answered = (nested.data || []).some((r) => String(r.username || '').toLowerCase() === handle.toLowerCase());
			}
			return { answered, ours: '', ourId: comment.on || '' };
		},
		async under(reply) {
			const id = (reply && (reply.id || reply.uri)) || '';
			if (!id) return [];
			const nested = await call('/' + encodeURIComponent(id) + '/replies', {
				fields: 'id,text,username,timestamp,permalink',
				limit: 25,
			}).catch(() => ({ data: [] }));
			return (nested.data || [])
				.filter((r) => String(r.username || '').toLowerCase() !== handle.toLowerCase())
				.map((r) => replyPost(handle, id, r));
		},
		async like(d) {
			// Threads Graph like edge varies by app review; treat as unsupported until permitted.
			throw Object.assign(new Error('Threads Graph like is not enabled for this token yet.'), {
				fatal: false,
			});
		},
		async reply(d, text) {
			const create = await call('/me/threads', null, 'POST', {
				media_type: 'TEXT',
				text,
				reply_to_id: d.id,
			});
			const creationId = String(create.id || '');
			if (!creationId) throw new Error('Threads reply create returned no id.');
			const out = await call('/me/threads_publish', null, 'POST', { creation_id: creationId });
			const id = String(out.id || creationId);
			return {
				id,
				url: 'https://www.threads.com/@' + handle + '/post/' + id,
				uri: id,
			};
		},
		async replied() {
			return null;
		},
		async follow() {
			throw Object.assign(new Error('Threads Graph does not follow accounts here.'), { fatal: true });
		},
		async repost() {
			throw Object.assign(new Error('Threads Graph does not repost field posts here.'), { fatal: true });
		},
		/** Optional keyword probe — often limited to own posts without broader permissions. */
		async search(q) {
			const got = await call('/keyword_search', {
				q: String(q || '').slice(0, 80),
				search_type: 'RECENT',
				fields: 'id,text,username,timestamp,permalink',
				limit: 15,
			}).catch(() => ({ data: [] }));
			return (got.data || []).map((r) => ({
				network: 'threads',
				id: String(r.id || ''),
				url: clip(r.permalink, 300),
				author: {
					handle: clip(r.username, 80),
					name: clip(r.username, 80),
				},
				text: clip(r.text, 2000),
				createdAt: r.timestamp || '',
				metrics: { likes: 0, replies: 0, reposts: 0, views: 0 },
				via: 'api',
				discoveryOnly: String(r.username || '').toLowerCase() === handle.toLowerCase(),
			}));
		},
		userId,
	};
}

module.exports = {
	GRAPH,
	DEFAULT_USER,
	credFrom,
	graph,
	repliesInbox,
	replyPost,
	sinceOk,
	threadsClient,
};
