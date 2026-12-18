'use strict';
/*
 * Fill Instagram Destacadas brand trays to a minimum Story count (#5381).
 * Graph publishes STORIES (needs FACEBOOK_PAGE_TOKEN / INSTAGRAM_USER_ID[+_ES]);
 * Mac Chrome folds live web media into trays (PolarisInstapi) — Graph cannot create Highlights.
 *
 *   FACE=es node scripts/engagement-browser/destacadas-fill.js publish --per-tray 15 --budget 10
 *   FACE=es node scripts/engagement-browser/destacadas-fill.js publish-web --per-tray 15 --budget 15
 *   node scripts/engagement-browser/destacadas-fill.js fold --per-tray 15
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const faces = require('../brand-kit/faces');
const ig = require('./instagram-highlights');

const GRAPH = 'https://graph.facebook.com/' + (process.env.FACEBOOK_GRAPH_VERSION || 'v23.0');
const QUEUE =
	process.env.DESTACADAS_FILL_QUEUE ||
	path.join(
		os.homedir(),
		process.platform === 'darwin'
			? 'Library/Application Support/QALab/engagement-browser/destacadas-fill-queue.json'
			: '.config/qa-lab/destacadas-fill-queue.json'
	);
const MIN_DEFAULT = 15;
const BRAND_KEYS = ['reports', 'tips', 'skits', 'runs', 'guide'];

function faceOf(id) {
	const f = faces.FACES[id || process.env.FACE || 'es'];
	if (!f) throw new Error('FACE is en or es');
	return f;
}

function brandTrays(face, onlyKeys) {
	const h = face.highlights || {};
	const keys = onlyKeys && onlyKeys.length ? onlyKeys : BRAND_KEYS;
	return keys.map((key) => ({ key, title: h[key] })).filter((t) => t.title);
}

function igNetworkExists(faceId) {
	const net = (faces.NETWORKS || []).find((n) => n.id === 'instagram');
	return !!(net && net.exists && net.exists[faceId]);
}

function resolveEnv(face) {
	const sfx = face.env || '';
	return {
		token: process.env['FACEBOOK_PAGE_TOKEN' + sfx] || process.env.FACEBOOK_PAGE_TOKEN || '',
		igUser: process.env['INSTAGRAM_USER_ID' + sfx] || process.env.INSTAGRAM_USER_ID || '',
	};
}

async function graph(token, method, p, params) {
	const body = new URLSearchParams(Object.assign({}, params || {}, { access_token: token }));
	const res =
		method === 'GET'
			? await fetch(GRAPH + '/' + p.replace(/^\//, '') + '?' + body.toString())
			: await fetch(GRAPH + '/' + p.replace(/^\//, ''), { method: 'POST', body });
	const json = await res.json().catch(() => ({}));
	if (!res.ok || json.error) {
		throw new Error((json.error && json.error.message) || method + ' ' + p + ' → ' + res.status);
	}
	return json;
}

function releaseStoryAssets(limit = 200) {
	const out = [];
	let releases;
	try {
		releases = JSON.parse(
			execFileSync('gh', ['release', 'list', '-R', 'kaanmuar/kaanmuar.github.io', '-L', '30', '--json', 'tagName'], {
				encoding: 'utf8',
			})
		);
	} catch (error) {
		return out;
	}
	for (const r of releases) {
		const tag = r.tagName || '';
		if (!/^auto-/.test(tag)) continue;
		let view;
		try {
			view = JSON.parse(
				execFileSync('gh', ['api', 'repos/kaanmuar/kaanmuar.github.io/releases/tags/' + tag], {
					encoding: 'utf8',
				})
			);
		} catch (error) {
			continue;
		}
		for (const a of view.assets || []) {
			if (!/^story-.*\.jpe?g$/i.test(a.name || '')) continue;
			out.push({ name: a.name, tag, url: a.browser_download_url });
			if (out.length >= limit) return out;
		}
	}
	return out;
}

function readQueue() {
	try {
		return JSON.parse(fs.readFileSync(QUEUE, 'utf8'));
	} catch (error) {
		return { posts: [] };
	}
}

function writeQueue(q) {
	fs.mkdirSync(path.dirname(QUEUE), { recursive: true });
	fs.writeFileSync(QUEUE, JSON.stringify(q, null, 2) + '\n');
}

async function publishStory(env, imageUrl) {
	const creation = await graph(env.token, 'POST', env.igUser + '/media', {
		image_url: imageUrl,
		media_type: 'STORIES',
	});
	for (let i = 0; i < 25; i += 1) {
		const st = await graph(env.token, 'GET', creation.id, { fields: 'status_code' });
		if (st.status_code === 'FINISHED') break;
		if (st.status_code === 'ERROR') throw new Error('Story container ERROR for ' + creation.id);
		await new Promise((r) => setTimeout(r, 2500));
	}
	const pub = await graph(env.token, 'POST', env.igUser + '/media_publish', {
		creation_id: creation.id,
	});
	const id = String(pub.id || '');
	let webId = '';
	let permalink = '';
	try {
		const meta = await graph(env.token, 'GET', id, { fields: 'permalink' });
		permalink = String(meta.permalink || '');
		webId = (permalink.match(/\/stories\/[^/]+\/(\d+)/) || [])[1] || '';
	} catch (error) {
		/* permalink optional — fold can still match by taken_at */
	}
	return { containerId: creation.id, id, webId, permalink };
}

async function publish({ faceId, perTray, budget, onlyKeys } = {}) {
	const face = faceOf(faceId);
	if (!igNetworkExists(face.id) && face.id === 'en') {
		throw new Error(
			'@' +
				face.handle +
				' Instagram is not linked yet (faces.js exists.en=false). Link Page + INSTAGRAM_USER_ID, then fill.'
		);
	}
	const env = resolveEnv(face);
	if (!env.token || !env.igUser) {
		throw new Error('Missing FACEBOOK_PAGE_TOKEN / INSTAGRAM_USER_ID' + (face.env || '') + ' for @' + face.handle);
	}
	const me = await graph(env.token, 'GET', env.igUser, { fields: 'username' });
	const limit = await graph(env.token, 'GET', env.igUser + '/content_publishing_limit', {
		fields: 'quota_usage,config',
	}).catch(() => null);
	const quota =
		limit && limit.data && limit.data[0]
			? {
					usage: Number(limit.data[0].quota_usage) || 0,
					total: Number((limit.data[0].config && limit.data[0].config.quota_total) || 50),
				}
			: { usage: 0, total: 50 };
	const left = Math.max(0, quota.total - quota.usage);
	const cap = Math.min(Number(budget) || 10, left);
	if (!cap) {
		return { ok: false, published: 0, reason: 'quota exhausted', quota, username: me.username };
	}

	const trays = brandTrays(face, onlyKeys);
	const q = readQueue();
	const counts = Object.fromEntries(trays.map((t) => [t.key, 0]));
	for (const p of q.posts || []) {
		if (p.face === face.id && counts[p.theme] != null) counts[p.theme] += 1;
	}
	const need = trays
		.map((t) => ({
			...t,
			need: Math.max(0, (Number(perTray) || MIN_DEFAULT) - (counts[t.key] || 0)),
		}))
		.filter((t) => t.need > 0);
	if (!need.length) {
		return { ok: true, published: 0, reason: 'queue already at per-tray target', quota, counts };
	}

	const assets = releaseStoryAssets(400);
	if (!assets.length) throw new Error('No story-*.jpg on recent auto-* Releases');
	// Never reuse the same JPEG across Destacadas — each tray gets disjoint assets (#5381).
	const usedAssets = new Set((q.posts || []).filter((p) => p.face === face.id && p.asset).map((p) => p.asset));
	const pool = assets.filter((a) => a.url && a.name && !usedAssets.has(a.name));

	let published = 0;
	let ai = 0;
	const posted = [];
	while (published < cap) {
		const open = need.filter((t) => t.need > 0);
		if (!open.length) break;
		const theme = open[published % open.length];
		let asset = null;
		while (ai < pool.length) {
			const cand = pool[ai];
			ai += 1;
			if (!cand || usedAssets.has(cand.name)) continue;
			asset = cand;
			break;
		}
		if (!asset) {
			return {
				ok: false,
				published,
				posted,
				quota,
				counts,
				username: me.username || face.handle,
				reason: 'ran out of unused story-*.jpg assets for unique-per-tray publish',
			};
		}
		usedAssets.add(asset.name);
		console.log('publish ' + theme.title + ' ← ' + asset.tag + '/' + asset.name);
		const sent = await publishStory(env, asset.url);
		const row = {
			face: face.id,
			handle: me.username || face.handle,
			theme: theme.key,
			title: theme.title,
			graphId: sent.id,
			webId: sent.webId || '',
			permalink: sent.permalink || '',
			containerId: sent.containerId,
			asset: asset.name,
			tag: asset.tag,
			at: new Date().toISOString(),
		};
		q.posts.push(row);
		posted.push(row);
		theme.need -= 1;
		counts[theme.key] = (counts[theme.key] || 0) + 1;
		published += 1;
		await new Promise((r) => setTimeout(r, 1500));
	}
	writeQueue(q);
	return { ok: true, published, posted, quota, counts, username: me.username || face.handle };
}

async function fold({ faceId, perTray, onlyKeys } = {}) {
	const face = faceOf(faceId);
	const q = readQueue();
	const trays = brandTrays(face, onlyKeys);
	const keys = new Set(trays.map((t) => t.key));
	return ig.fillBrand({
		face,
		trays,
		perTray: Number(perTray) || MIN_DEFAULT,
		queuePosts: (q.posts || []).filter((p) => p.face === face.id && keys.has(p.theme)),
	});
}

/** Download Release story JPEGs and publish via Chrome (no Graph secrets needed). */
async function publishWeb({ faceId, perTray, budget } = {}) {
	const face = faceOf(faceId);
	if (face.handle) {
		/* Chrome session must already be this face — publishStoriesWeb checks whoami. */
	}
	const cap = Math.min(Number(budget) || 15, 40);
	const assets = releaseStoryAssets(Math.max(cap * 2, 40));
	if (!assets.length) throw new Error('No story-*.jpg on recent auto-* Releases');
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'destacadas-web-'));
	const files = [];
	for (let i = 0; i < Math.min(cap, assets.length); i += 1) {
		const a = assets[i];
		const dest = path.join(dir, a.name);
		execFileSync('curl', ['-fsSL', '-o', dest, a.url], { stdio: 'ignore' });
		files.push(dest);
		console.log('download ' + a.tag + '/' + a.name);
	}
	const published = await ig.publishStoriesWeb(files);
	const q = readQueue();
	for (const p of published.posted || []) {
		q.posts.push({
			face: face.id,
			handle: published.user || face.handle,
			theme: 'web',
			title: 'web-publish',
			graphId: p.id,
			asset: p.file,
			via: 'publish-web',
			at: new Date().toISOString(),
		});
	}
	writeQueue(q);
	return { ...published, dir, face: face.id, handle: face.handle, targetPerTray: Number(perTray) || MIN_DEFAULT };
}

async function status(faceId) {
	const face = faceOf(faceId);
	const q = readQueue();
	const counts = {};
	for (const p of q.posts || []) {
		if (p.face !== face.id) continue;
		counts[p.theme] = (counts[p.theme] || 0) + 1;
	}
	return {
		face: face.id,
		handle: face.handle,
		igExists: igNetworkExists(face.id),
		brandTrays: brandTrays(face),
		queueCounts: counts,
		queueTotal: (q.posts || []).filter((p) => p.face === face.id).length,
		releaseStoriesSample: releaseStoryAssets(3),
	};
}

function parseArgs(argv) {
	const out = {
		cmd: argv[0] || 'status',
		face: process.env.FACE || 'es',
		perTray: MIN_DEFAULT,
		budget: 10,
		only: [],
	};
	for (let i = 1; i < argv.length; i += 1) {
		const a = argv[i];
		if (a === '--face') out.face = argv[++i] || out.face;
		else if (a === '--per-tray') out.perTray = Number(argv[++i]) || MIN_DEFAULT;
		else if (a === '--budget') out.budget = Number(argv[++i]) || 10;
		else if (a === '--only') {
			out.only = String(argv[++i] || '')
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean);
		}
	}
	return out;
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (args.cmd === 'status') {
		console.log(JSON.stringify(await status(args.face), null, 2));
		return;
	}
	if (args.cmd === 'publish') {
		console.log(
			JSON.stringify(
				await publish({
					faceId: args.face,
					perTray: args.perTray,
					budget: args.budget,
					onlyKeys: args.only,
				}),
				null,
				2
			)
		);
		return;
	}
	if (args.cmd === 'fold') {
		console.log(JSON.stringify(await fold({ faceId: args.face, perTray: args.perTray, onlyKeys: args.only }), null, 2));
		return;
	}
	if (args.cmd === 'publish-web') {
		console.log(
			JSON.stringify(await publishWeb({ faceId: args.face, perTray: args.perTray, budget: args.budget }), null, 2)
		);
		return;
	}
	throw new Error(
		'Usage: destacadas-fill.js status|publish|publish-web|fold [--face es|en] [--per-tray 15] [--budget 10] [--only tips,skits,runs,guide]'
	);
}

if (require.main === module) {
	main().catch((error) => {
		console.error(error);
		process.exit(1);
	});
}

module.exports = {
	BRAND_KEYS,
	MIN_DEFAULT,
	brandTrays,
	releaseStoryAssets,
	publish,
	publishWeb,
	fold,
	status,
	QUEUE,
	igNetworkExists,
};
