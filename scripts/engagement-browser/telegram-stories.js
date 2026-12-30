'use strict';
/*
 * Post real Telegram Stories as Carlos (admin) through WebK's MTProto session (#4667, #4676, #5355).
 * Bot API cannot post channel/group Stories; WebK's UI cannot compose them; this drives the
 * signed-in engagement Chrome profile (profiles/telegram) and calls stories.sendStory.
 *
 * Targets: @qalab_live and its linked discussion group "QA-lab Live Reports Chat".
 *
 * Story JPGs are gitignored from Pages; Live Reports uploads them as release assets
 * `story-<slug>.jpg`. resolveStoryJpgs() prefers local media/social-posts/<batch>/story,
 * then a Mac cache under STATE/story-cache, then recent auto-* GitHub releases (#5355).
 *
 *   node scripts/engagement-browser/telegram-stories.js can
 *   node scripts/engagement-browser/telegram-stories.js post <jpg> [caption]
 *   require('./telegram-stories').postStory({ file, caption, target })
 *   require('./telegram-stories').postStoryAll({ file, caption })
 *   require('./telegram-stories').resolveStoryJpgs(need, opts)
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { execFileSync } = require('child_process');
const pool = require('./pool');

const STATE = path.join(os.homedir(), 'Library/Application Support/QALab/engagement-browser');
const PROFILE = path.join(STATE, 'profiles', 'telegram');
const LOCK = path.join(STATE, 'locks', 'telegram');
const STORY_CACHE = path.join(STATE, 'story-cache');
const POSTED = path.join(STATE, 'stories-posted.json');
const CHANNEL = process.env.TELEGRAM_STORY_CHANNEL || 'qalab_live';
const PER_DAY = Number(process.env.TELEGRAM_STORIES_PER_DAY || 4);
const REPO = process.env.GITHUB_REPOSITORY || 'kaanmuar/kaanmuar.github.io';
/** @qalab_live plus its linked discussion group (#4676). */
const TARGETS = [
	{ key: 'channel', username: CHANNEL },
	{ key: 'chat', linkedOf: CHANNEL, title: 'QA-lab Live Reports Chat' },
];

// The agent's own lock (#5464): one whose process is gone is taken over.
const LOCK_STALE_MS = 30 * 60000;
const lock = () => pool.lock(LOCK, LOCK_STALE_MS);

function unlock() {
	try {
		fs.rmSync(LOCK, { recursive: true, force: true });
	} catch (error) {
		/* ignore */
	}
}

function playwright() {
	for (const name of ['playwright-core', 'playwright']) {
		try {
			return require(name);
		} catch (error) {
			/* next */
		}
	}
	throw new Error('Playwright is not installed; run: node scripts/engagement-browser/agent.js install');
}

async function withWebK(fn) {
	if (!fs.existsSync(PROFILE)) throw new Error('No Telegram engagement profile at ' + PROFILE);
	if (!lock()) throw new Error('Telegram engagement profile is busy; try again.');
	const ctx = await playwright().chromium.launchPersistentContext(PROFILE, {
		headless: false,
		channel: 'chrome',
		ignoreDefaultArgs: ['--enable-automation'],
		args: ['--disable-blink-features=AutomationControlled', '--window-size=1280,900'],
		locale: 'en-US',
		timezoneId: 'America/Bogota',
	});
	try {
		const page = ctx.pages()[0] || (await ctx.newPage());
		await page.goto('https://web.telegram.org/k/', { waitUntil: 'domcontentloaded', timeout: 60000 });
		await page.waitForTimeout(8000);
		const signed = await page.evaluate(() => {
			try {
				return String(JSON.parse(localStorage.getItem('user_auth') || '{}').id || '');
			} catch (error) {
				return '';
			}
		});
		if (!signed) throw new Error('Telegram WebK is not signed in on the engagement profile.');
		return await fn(page);
	} finally {
		await ctx.close().catch(() => {});
		unlock();
	}
}

/** Resolve a target to { key, title, username, peer, level } inside the page. */
const RESOLVE_PEER_JS = `async (target, channelDefault) => {
	const api = window.rootScope.managers.apiManager;
	const users = window.rootScope.managers.appUsersManager;
	if (target.username) {
		const chat = await users.resolveUsername(target.username);
		return {
			key: target.key || 'channel',
			title: chat.title,
			username: target.username,
			level: chat.level || 0,
			peer: { _: 'inputPeerChannel', channel_id: chat.id, access_hash: chat.access_hash },
			peerId: chat.id,
		};
	}
	const of = target.linkedOf || channelDefault || 'qalab_live';
	const parent = await users.resolveUsername(of);
	const full = await api.invokeApi('channels.getFullChannel', {
		channel: { _: 'inputChannel', channel_id: parent.id, access_hash: parent.access_hash },
	});
	const linkedId = full.full_chat && full.full_chat.linked_chat_id;
	if (!linkedId) throw new Error('No linked discussion group on @' + of);
	const sendable = await api.invokeApi('stories.getChatsToSend');
	const chat = (sendable.chats || []).find((c) => Number(c.id) === Number(linkedId));
	if (!chat) throw new Error('Linked chat ' + linkedId + ' is not in stories.getChatsToSend');
	return {
		key: target.key || 'chat',
		title: chat.title,
		username: chat.username || '',
		level: chat.level || 0,
		peer: { _: 'inputPeerChannel', channel_id: chat.id, access_hash: chat.access_hash },
		peerId: chat.id,
	};
}`;

async function canSend(page, target) {
	const t = typeof target === 'string' ? { key: 'channel', username: target } : target || TARGETS[0];
	return page.evaluate(
		async ({ target: tgt, channelDefault, resolveSrc }) => {
			const resolvePeer = eval('(' + resolveSrc + ')');
			const resolved = await resolvePeer(tgt, channelDefault);
			const api = window.rootScope.managers.apiManager;
			let remains = 0;
			let error = '';
			try {
				const can = await api.invokeApi('stories.canSendStory', { peer: resolved.peer });
				remains = can.count_remains;
			} catch (err) {
				error = String((err && (err.errorMessage || err.type || err.message)) || err).slice(0, 200);
				remains = 0;
			}
			return {
				key: resolved.key,
				channel: resolved.username || resolved.title,
				title: resolved.title,
				peerId: resolved.peerId,
				level: resolved.level,
				remains,
				premium: !!window.rootScope.premium,
				error: error || undefined,
			};
		},
		{ target: t, channelDefault: CHANNEL, resolveSrc: RESOLVE_PEER_JS }
	);
}

async function canSendAll(page) {
	const out = [];
	for (const target of TARGETS) out.push(await canSend(page, target));
	return out;
}

async function sendStoryOnPage(page, { fileBytes, fileName, caption, target }) {
	const t = typeof target === 'string' ? { key: 'channel', username: target } : target || TARGETS[0];
	return page.evaluate(
		async ({ b64, name, caption: cap, target: tgt, channelDefault, resolveSrc }) => {
			const resolvePeer = eval('(' + resolveSrc + ')');
			const resolved = await resolvePeer(tgt, channelDefault);
			const api = window.rootScope.managers.apiManager;
			const can = await api.invokeApi('stories.canSendStory', { peer: resolved.peer });
			if (!can || !(can.count_remains > 0)) {
				throw new Error(
					'No story slots left today on ' + resolved.title + ' (count_remains=' + (can && can.count_remains) + ').'
				);
			}

			const binary = atob(b64);
			const u8 = new Uint8Array(binary.length);
			for (let i = 0; i < binary.length; i++) u8[i] = binary.charCodeAt(i);

			const partSize = 512 * 1024;
			const id = String(
				BigInt(
					'0x' +
						Array.from(crypto.getRandomValues(new Uint8Array(8)))
							.map((b) => b.toString(16).padStart(2, '0'))
							.join('')
				) -
					2n ** 63n
			);
			const parts = Math.ceil(u8.length / partSize);
			for (let i = 0; i < parts; i++) {
				const part = u8.slice(i * partSize, (i + 1) * partSize);
				await api.invokeApi('upload.saveFilePart', { file_id: id, file_part: i, bytes: part });
			}
			const media = {
				_: 'inputMediaUploadedPhoto',
				file: { _: 'inputFile', id, parts, name, md5_checksum: '' },
			};
			const random_id = String(
				BigInt(
					'0x' +
						Array.from(crypto.getRandomValues(new Uint8Array(8)))
							.map((b) => b.toString(16).padStart(2, '0'))
							.join('')
				) -
					2n ** 63n
			);
			const sent = await api.invokeApi('stories.sendStory', {
				peer: resolved.peer,
				media,
				privacy_rules: [{ _: 'inputPrivacyValueAllowAll' }],
				random_id,
				period: 86400,
				caption: cap || '',
			});
			const storyUpdate = (sent.updates || []).find((u) => u._ === 'updateStoryID');
			return {
				ok: true,
				storyId: storyUpdate ? storyUpdate.id : null,
				remainsBefore: can.count_remains,
				key: resolved.key,
				channel: resolved.username || resolved.title,
				title: resolved.title,
			};
		},
		{
			b64: Buffer.from(fileBytes).toString('base64'),
			name: fileName,
			caption: caption || '',
			target: t,
			channelDefault: CHANNEL,
			resolveSrc: RESOLVE_PEER_JS,
		}
	);
}

async function postStory({ file, caption, target } = {}) {
	if (!file || !fs.existsSync(file)) throw new Error('Story image missing: ' + file);
	const fileBytes = fs.readFileSync(file);
	const fileName = path.basename(file);
	return withWebK((page) => sendStoryOnPage(page, { fileBytes, fileName, caption, target }));
}

/** Post the same JPG to every target that still has a slot today. */
async function postStoryAll({ file, caption } = {}) {
	if (!file || !fs.existsSync(file)) throw new Error('Story image missing: ' + file);
	const fileBytes = fs.readFileSync(file);
	const fileName = path.basename(file);
	return withWebK(async (page) => {
		const results = [];
		for (const target of TARGETS) {
			const status = await canSend(page, target);
			if (!(status.remains > 0)) {
				results.push({
					ok: false,
					skipped: true,
					key: status.key,
					title: status.title,
					channel: status.channel,
					reason: status.error || 'no slots',
				});
				continue;
			}
			results.push(await sendStoryOnPage(page, { fileBytes, fileName, caption, target }));
		}
		return results;
	});
}

async function remains(target) {
	return withWebK((page) => canSend(page, target));
}

async function remainsAll() {
	return withWebK((page) => canSendAll(page));
}

// --- Story JPG discovery (#5355) --------------------------------------------------------------------------------------

function readPosted(file = POSTED) {
	try {
		const json = JSON.parse(fs.readFileSync(file, 'utf8'));
		return json && typeof json === 'object' && !Array.isArray(json) ? json : {};
	} catch (error) {
		return {};
	}
}

function markPosted(basename, entry, file = POSTED) {
	const all = readPosted(file);
	all[basename] = Object.assign({ at: new Date().toISOString() }, entry || {});
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, JSON.stringify(all, null, 2) + '\n');
	return all;
}

/** Collect story/*.jpg under each media/social-posts root, newest batch first. */
function listLocalStoryJpgs(roots, { skip = new Set(), limit = Infinity } = {}) {
	const found = [];
	for (const root of roots || []) {
		const media = path.join(root, 'media/social-posts');
		if (!fs.existsSync(media)) continue;
		const batches = fs
			.readdirSync(media)
			.filter((name) => {
				try {
					return fs.statSync(path.join(media, name)).isDirectory();
				} catch (error) {
					return false;
				}
			})
			.sort()
			.reverse();
		for (const batch of batches) {
			const dir = path.join(media, batch, 'story');
			if (!fs.existsSync(dir)) continue;
			for (const name of fs
				.readdirSync(dir)
				.filter((n) => /\.jpe?g$/i.test(n))
				.sort()) {
				if (skip.has(name) || skip.has('story-' + name)) continue;
				found.push(path.join(dir, name));
				if (found.length >= limit) return found;
			}
		}
	}
	return found;
}

/** List story-*.jpg already in the Mac cache. */
function listCachedStoryJpgs(cacheDir = STORY_CACHE, { skip = new Set(), limit = Infinity } = {}) {
	if (!fs.existsSync(cacheDir)) return [];
	const found = [];
	for (const name of fs
		.readdirSync(cacheDir)
		.filter((n) => /^story-.+\.jpe?g$/i.test(n))
		.sort()
		.reverse()) {
		const key = name.replace(/^story-/i, '');
		if (skip.has(name) || skip.has(key)) continue;
		found.push(path.join(cacheDir, name));
		if (found.length >= limit) break;
	}
	return found;
}

/**
 * Pick recent auto-* / problem-seeds / blow-push release tags that carry story assets.
 * deps.listReleases() → [{ tag, assets: [{ name }] }]
 */
function pickStoryReleases(releases, { maxBatches = 4 } = {}) {
	const out = [];
	for (const rel of releases || []) {
		const tag = String(rel.tag || rel.tag_name || '');
		if (!/^(auto-|problem-seeds-|blow-push-)/.test(tag)) continue;
		const assets = (rel.assets || []).filter((a) => /^story-.+\.jpe?g$/i.test(a.name || ''));
		if (!assets.length) continue;
		out.push({ tag, assets });
		if (out.length >= maxBatches) break;
	}
	return out;
}

/**
 * Download story JPGs from GitHub releases into cacheDir. Returns absolute paths.
 * deps.exec(file, args) defaults to execFileSync with utf8; skip already-posted basenames.
 */
function downloadReleaseStories(need, opts = {}) {
	const n = Math.max(0, Number(need) || 0);
	if (!n) return [];
	const cacheDir = opts.cacheDir || STORY_CACHE;
	const skip = opts.skip instanceof Set ? opts.skip : new Set(Object.keys(opts.skip || {}));
	const repo = opts.repo || REPO;
	const exec =
		opts.exec || ((file, args) => execFileSync(file, args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }));
	const listReleases =
		opts.listReleases ||
		(() => {
			const raw = exec('gh', [
				'api',
				'repos/' + repo + '/releases?per_page=20',
				'--jq',
				'[.[] | {tag: .tag_name, assets: [.assets[] | {name: .name}]}]',
			]);
			return JSON.parse(raw);
		});
	const download =
		opts.download ||
		((tag, pattern, dest) => {
			fs.mkdirSync(dest, { recursive: true });
			exec('gh', ['release', 'download', tag, '-R', repo, '-p', pattern, '-D', dest, '--clobber']);
		});

	const got = [];
	for (const { tag, assets } of pickStoryReleases(listReleases(), { maxBatches: opts.maxBatches || 4 })) {
		const wanted = assets
			.map((a) => a.name)
			.filter((name) => {
				const key = name.replace(/^story-/i, '');
				return !skip.has(name) && !skip.has(key) && !got.some((f) => path.basename(f) === name);
			});
		if (!wanted.length) continue;
		const batchDir = path.join(cacheDir, tag);
		try {
			download(tag, 'story-*.jpg', batchDir);
		} catch (error) {
			continue;
		}
		for (const name of wanted) {
			const src = path.join(batchDir, name);
			if (!fs.existsSync(src)) continue;
			const dest = path.join(cacheDir, name);
			fs.mkdirSync(cacheDir, { recursive: true });
			fs.copyFileSync(src, dest);
			got.push(dest);
			if (got.length >= n) return got.slice(0, n);
		}
	}
	return got.slice(0, n);
}

/**
 * Resolve up to `need` story JPG paths: local media roots → cache → GitHub releases.
 * roots default to repo checkouts next to this install and cwd.
 */
function resolveStoryJpgs(need, opts = {}) {
	const n = Math.max(0, Number(need) || 0);
	if (!n) return [];
	const posted = opts.posted || readPosted(opts.postedFile || POSTED);
	const skip = new Set(Object.keys(posted));
	const cacheDir = opts.cacheDir || STORY_CACHE;
	const roots =
		opts.roots ||
		[
			path.resolve(__dirname, '../..'),
			process.env.QA_LAB_REPO || '',
			path.join(os.homedir(), 'Documents/GitHub/kaanmuar.github.io'),
		].filter(Boolean);

	const found = listLocalStoryJpgs(roots, { skip, limit: n });
	if (found.length >= n) return found.slice(0, n);

	for (const f of listCachedStoryJpgs(cacheDir, { skip, limit: n - found.length })) {
		if (!found.includes(f)) found.push(f);
	}
	if (found.length >= n) return found.slice(0, n);

	const downloaded = downloadReleaseStories(n - found.length, {
		cacheDir,
		skip,
		repo: opts.repo,
		exec: opts.exec,
		listReleases: opts.listReleases,
		download: opts.download,
		maxBatches: opts.maxBatches,
	});
	for (const f of downloaded) {
		if (!found.includes(f)) found.push(f);
	}
	return found.slice(0, n);
}

async function main() {
	const cmd = process.argv[2] || 'can';
	if (cmd === 'can') {
		console.log(JSON.stringify(await remainsAll(), null, 2));
		return;
	}
	if (cmd === 'post') {
		const file = process.argv[3];
		const caption = process.argv[4] || 'QA-lab Live Reports';
		const out = await postStoryAll({ file, caption });
		console.log(JSON.stringify(out, null, 2));
		return;
	}
	throw new Error('Usage: telegram-stories.js can | post <jpg> [caption]');
}

if (require.main === module) {
	main().catch((error) => {
		console.error(error);
		process.exit(1);
	});
}

module.exports = {
	postStory,
	postStoryAll,
	remains,
	remainsAll,
	resolveStoryJpgs,
	listLocalStoryJpgs,
	listCachedStoryJpgs,
	pickStoryReleases,
	downloadReleaseStories,
	readPosted,
	markPosted,
	PER_DAY,
	CHANNEL,
	TARGETS,
	PROFILE,
	STORY_CACHE,
	POSTED,
	STATE,
};
