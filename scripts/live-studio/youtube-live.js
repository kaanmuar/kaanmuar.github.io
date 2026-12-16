/* YouTube Live broadcast + stream setup for simulive (#5334).
   Data API v3 via fetch + OAuth refresh (no googleapis dependency).

   Env (OAuth — required unless --dry-run or YOUTUBE_RTMP_URL + YOUTUBE_RTMP_KEY already set):
     YOUTUBE_OAUTH_CLIENT_ID
     YOUTUBE_OAUTH_CLIENT_SECRET
     YOUTUBE_OAUTH_REFRESH_TOKEN

   Optional:
     YOUTUBE_LIVE_STREAM_ID — reuse an existing liveStream instead of liveStreams.insert
     YOUTUBE_OAUTH_ACCESS_TOKEN — skip refresh when still valid (tests / short runs)

   Simulive RTMP (after bind) can be read from:
     YOUTUBE_RTMP_URL + YOUTUBE_RTMP_KEY (same pattern as studio.rtmpTargets)

   Dry-run without credentials returns a stub plan only. */

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/youtube/v3';

function oauthEnv(env = process.env) {
	return {
		clientId: env.YOUTUBE_OAUTH_CLIENT_ID,
		clientSecret: env.YOUTUBE_OAUTH_CLIENT_SECRET,
		refreshToken: env.YOUTUBE_OAUTH_REFRESH_TOKEN,
		accessToken: env.YOUTUBE_OAUTH_ACCESS_TOKEN,
	};
}

function oauthReady(env = process.env) {
	const o = oauthEnv(env);
	return Boolean(o.clientId && o.clientSecret && (o.refreshToken || o.accessToken));
}

/** True when title/desc already discloses pre-recorded / simulive (Strategist #5334 gate). */
function hasHonestDisclosure(text) {
	const lower = String(text || '').toLowerCase();
	return (
		lower.includes('pre-recorded') ||
		lower.includes('prerecorded') ||
		lower.includes('simulive') ||
		lower.includes('simu-live')
	);
}

/** Title must disclose pre-recorded simulive — fail closed before RTMP (no silent AMA disguise). */
function ensureHonestTitle(title, opts = {}) {
	const t = String(title || '').trim();
	if (!t) throw new Error('--title is required');
	if (hasHonestDisclosure(t)) return t;
	if (opts.allowSuffix) return t + ' (pre-recorded simulive)';
	throw new Error(
		'Title must include "pre-recorded" or "simulive" (honest disclosure). Pass --allow-suffix only for local dry-runs.'
	);
}

function honestDescription(desc, opts = {}) {
	const base = String(desc || '').trim();
	const note = 'This stream plays a pre-recorded video in real time (simulive). It is not a live interactive session.';
	if (!base) return note;
	if (hasHonestDisclosure(base)) return base;
	if (opts.allowSuffix !== false) return base + '\n\n' + note;
	throw new Error('Description must disclose pre-recorded/simulive before going live.');
}

async function refreshAccessToken(env = process.env, fetchImpl = fetch) {
	const o = oauthEnv(env);
	if (o.accessToken && !o.refreshToken) return o.accessToken;
	if (!o.clientId || !o.clientSecret || !o.refreshToken) {
		throw new Error(
			'Set YOUTUBE_OAUTH_CLIENT_ID, YOUTUBE_OAUTH_CLIENT_SECRET, and YOUTUBE_OAUTH_REFRESH_TOKEN (or YOUTUBE_OAUTH_ACCESS_TOKEN)'
		);
	}
	const body = new URLSearchParams({
		client_id: o.clientId,
		client_secret: o.clientSecret,
		refresh_token: o.refreshToken,
		grant_type: 'refresh_token',
	});
	const res = await fetchImpl(TOKEN_URL, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body,
	});
	if (!res.ok) throw new Error('YouTube OAuth refresh failed: ' + res.status + ' ' + (await res.text()).slice(0, 200));
	const json = await res.json();
	if (!json.access_token) throw new Error('YouTube OAuth refresh returned no access_token');
	return json.access_token;
}

async function ytFetch(path, { method = 'GET', body, env, fetchImpl = fetch, accessToken }) {
	const token = accessToken || (await refreshAccessToken(env, fetchImpl));
	const url = path.startsWith('http') ? path : API + path;
	const init = {
		method,
		headers: {
			Authorization: 'Bearer ' + token,
			Accept: 'application/json',
			...(body ? { 'Content-Type': 'application/json' } : {}),
		},
	};
	if (body) init.body = JSON.stringify(body);
	const res = await fetchImpl(url, init);
	const text = await res.text();
	let json;
	try {
		json = text ? JSON.parse(text) : {};
	} catch {
		json = { raw: text };
	}
	if (!res.ok) throw new Error('YouTube API ' + method + ' ' + path + ': ' + res.status + ' ' + text.slice(0, 300));
	return json;
}

function rtmpFromStream(stream) {
	const ing = stream && stream.cdn && stream.cdn.ingestionInfo;
	if (!ing || !ing.ingestionAddress) throw new Error('liveStream missing cdn.ingestionInfo');
	const base = String(ing.ingestionAddress).replace(/\/+$/, '');
	const name = ing.streamName || ing.ingestionStreamName;
	if (!name) throw new Error('liveStream missing streamName');
	return { url: base, key: name, full: base + '/' + String(name).replace(/^\/+/, '') };
}

function dryRunPlan({ title, description, privacy = 'unlisted', reuseStreamId, allowSuffix }) {
	return {
		dryRun: true,
		title: ensureHonestTitle(title, { allowSuffix }),
		description: honestDescription(description),
		privacy,
		reuseStreamId: reuseStreamId || null,
		steps: [
			'liveStreams.insert (or reuse YOUTUBE_LIVE_STREAM_ID)',
			'liveBroadcasts.insert',
			'liveBroadcasts.bind',
			'optional liveBroadcasts.transition → testing',
		],
	};
}

/**
 * Create (or reuse) stream + broadcast, bind, return RTMP pieces for studio.rtmpTargets-style env.
 * @param {{ title, description?, scheduledStartTime?, privacy?, dryRun?, allowSuffix?, env?, fetchImpl? }} opts
 */
async function prepareYoutubeLive(opts) {
	const env = opts.env || process.env;
	const title = ensureHonestTitle(opts.title, { allowSuffix: opts.allowSuffix });
	const description = honestDescription(opts.description);
	const privacy = opts.privacy || 'unlisted';
	const reuseStreamId = opts.reuseStreamId || env.YOUTUBE_LIVE_STREAM_ID;

	if (opts.dryRun) return dryRunPlan({ title, description, privacy, reuseStreamId, allowSuffix: opts.allowSuffix });

	if (!oauthReady(env) && !(env.YOUTUBE_RTMP_URL && env.YOUTUBE_RTMP_KEY)) {
		throw new Error(
			'YouTube: set YOUTUBE_RTMP_URL + YOUTUBE_RTMP_KEY or OAuth env (YOUTUBE_OAUTH_CLIENT_ID, YOUTUBE_OAUTH_CLIENT_SECRET, YOUTUBE_OAUTH_REFRESH_TOKEN); use --dry-run to plan without credentials'
		);
	}

	// Pre-provisioned RTMP: skip API when both are set.
	if (env.YOUTUBE_RTMP_URL && env.YOUTUBE_RTMP_KEY) {
		return {
			dryRun: false,
			title,
			description,
			broadcastId: null,
			streamId: reuseStreamId || null,
			rtmp: {
				url: env.YOUTUBE_RTMP_URL.replace(/\/+$/, ''),
				key: env.YOUTUBE_RTMP_KEY.replace(/^\/+/, ''),
			},
			source: 'env',
		};
	}

	const fetchImpl = opts.fetchImpl || fetch;
	let stream;
	let streamId = reuseStreamId;

	if (streamId) {
		const got = await ytFetch('/liveStreams?part=snippet,cdn,status&id=' + encodeURIComponent(streamId), {
			env,
			fetchImpl,
		});
		stream = got.items && got.items[0];
		if (!stream) throw new Error('No liveStream for id ' + streamId);
	} else {
		const created = await ytFetch('/liveStreams?part=snippet,cdn,status', {
			method: 'POST',
			env,
			fetchImpl,
			body: {
				snippet: {
					title: (hasHonestDisclosure(title) ? title : 'Simulive ' + title).slice(0, 100),
				},
				cdn: {
					format: '1080p',
					ingestionType: 'rtmp',
					resolution: '1080p',
					frameRate: '30fps',
				},
			},
		});
		stream = created;
		streamId = created.id;
	}

	const start = opts.scheduledStartTime || new Date(Date.now() + 60_000).toISOString();
	const broadcast = await ytFetch('/liveBroadcasts?part=snippet,status,contentDetails', {
		method: 'POST',
		env,
		fetchImpl,
		body: {
			snippet: {
				title: title.slice(0, 100),
				description: description.slice(0, 5000),
				scheduledStartTime: start,
			},
			status: { privacyStatus: privacy, selfDeclaredMadeForKids: false },
			contentDetails: { enableAutoStart: false, enableAutoStop: true, recordFromStart: true },
		},
	});

	await ytFetch(
		'/liveBroadcasts/bind?id=' +
			encodeURIComponent(broadcast.id) +
			'&part=id,snippet,contentDetails,status&streamId=' +
			encodeURIComponent(streamId),
		{ method: 'POST', env, fetchImpl, body: {} }
	);

	const rtmp = rtmpFromStream(stream);

	return {
		dryRun: false,
		title,
		description,
		broadcastId: broadcast.id,
		streamId,
		rtmp,
		watchUrl: 'https://www.youtube.com/watch?v=' + broadcast.id,
		source: 'api',
	};
}

module.exports = {
	oauthEnv,
	oauthReady,
	hasHonestDisclosure,
	ensureHonestTitle,
	honestDescription,
	refreshAccessToken,
	prepareYoutubeLive,
	rtmpFromStream,
	dryRunPlan,
};
