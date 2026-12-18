'use strict';
/*
 * Instagram Destacadas / Highlights for competitor compares (#5362).
 * Official Graph API cannot create Highlights; this drives the signed-in engagement
 * Chrome profile (profiles/instagram) and calls Instagram's web /api/v1 highlight endpoints
 * with the same session the engagement agent already uses.
 *
 * One tray per language on the face that posts that language (brand-kit/faces.js):
 *   @qaurlreview: Comparar ES / Comparar PT (+ Compare EN/DE/FR/IT until @qalaburlreview has IG)
 *   @qalaburlreview: Compare EN / DE / FR / IT
 *
 *   node scripts/engagement-browser/instagram-highlights.js list
 *   node scripts/engagement-browser/instagram-highlights.js sync --lang es --media <id>[,id…]
 *   node scripts/engagement-browser/instagram-highlights.js sync-ledger [--dry-run]
 *   require('./instagram-highlights').syncCompare({ lang, mediaIds })
 */
const path = require('path');
const os = require('os');
const fs = require('fs');

const STATE = path.join(os.homedir(), 'Library/Application Support/QALab/engagement-browser');
const PROFILE = path.join(STATE, 'profiles', 'instagram');
const LOCK = path.join(STATE, 'locks', 'instagram-highlights');
const LEDGER = path.join(STATE, 'highlights-synced.json');
const IG_APP = '936619743392459';
const TITLE_MAX = 16;

/** Titles from scripts/brand-kit/faces.js (#5362). */
const TRAYS = {
	en: 'Compare EN',
	de: 'Compare DE',
	fr: 'Compare FR',
	it: 'Compare IT',
	es: 'Comparar ES',
	pt: 'Comparar PT',
};

/** Which compare langs each IG face owns (faces.js). */
const FACE_LANGS = {
	qaurlreview: ['es', 'pt'],
	qalaburlreview: ['en', 'de', 'fr', 'it'],
};

/** Canonical brand tray ids Carlos linked (#5381) — fill these, not create-only duplicates. */
const BRAND_TRAY_IDS = {
	qaurlreview: {
		'Cómo funciona': '18144734611720034',
		Sketches: '18286312120295831',
		'En directo': '18120239627088351',
		Consejos: '18077732663566703',
		'Informes en vivo': '18082594061374997',
	},
};

function lock() {
	try {
		fs.mkdirSync(LOCK);
		fs.writeFileSync(path.join(LOCK, 'pid'), String(process.pid));
		return true;
	} catch (error) {
		return false;
	}
}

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

function titleFor(lang) {
	const t = TRAYS[String(lang || '').toLowerCase()];
	if (!t) throw new Error('Unknown compare language for Destacadas: ' + lang);
	if (t.length > TITLE_MAX) throw new Error('Highlight title over ' + TITLE_MAX + ' chars: ' + t);
	return t;
}

function readSynced(file = LEDGER) {
	try {
		const json = JSON.parse(fs.readFileSync(file, 'utf8'));
		return json && typeof json === 'object' && !Array.isArray(json) ? json : {};
	} catch (error) {
		return {};
	}
}

function markSynced(key, entry, file = LEDGER) {
	const all = readSynced(file);
	all[key] = Object.assign({ at: new Date().toISOString() }, entry || {});
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, JSON.stringify(all, null, 2) + '\n');
	return all;
}

async function withInstagram(fn) {
	if (!fs.existsSync(PROFILE)) throw new Error('No Instagram engagement profile at ' + PROFILE);
	if (!lock()) throw new Error('Instagram highlights profile is busy; try again.');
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
		await page.goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
		await page.waitForTimeout(4000);
		const me = await whoami(page);
		if (!me.user || !me.pk) throw new Error('Instagram is not signed in on the engagement profile.');
		return await fn(page, me);
	} finally {
		await ctx.close().catch(() => {});
		unlock();
	}
}

async function whoami(page) {
	const cookies = await page.context().cookies('https://www.instagram.com');
	const ds = (cookies.find((c) => c.name === 'ds_user_id') || {}).value || '';
	const fromHtml = await page.evaluate(() => {
		const html = document.documentElement.innerHTML;
		const user =
			(html.match(/"username":"([^"]+)"/) || [])[1] ||
			(html.match(/"viewer":\{"user":\{"username":"([^"]+)"/) || [])[1] ||
			'';
		const pk = (html.match(/"viewerId":"(\d+)"/) || html.match(/"id":"(\d{8,})"/) || [])[1] || '';
		return { user, pk };
	});
	return { user: fromHtml.user, pk: fromHtml.pk || ds };
}

/** Normalize tray payloads from legacy /api/v1 tray or GraphQL highlights.edges. */
function trayItems(json) {
	if (json && json.data && json.data.highlights && Array.isArray(json.data.highlights.edges)) {
		return json.data.highlights.edges.map((e) => {
			const n = (e && e.node) || {};
			return {
				id: String(n.id || '').replace(/^highlight:/, ''),
				title: String((n.title || '').trim()),
				mediaCount: Number(n.media_count || 0),
			};
		});
	}
	const tray = (json && (json.tray || (json.data && json.data.tray))) || [];
	return tray.map((t) => ({
		id: String(t.id || t.pk || '').replace(/^highlight:/, ''),
		title: String((t.title || '').trim()),
		mediaCount: Number(t.media_count || (t.items && t.items.length) || 0),
	}));
}

/**
 * List Destacadas via the profile GraphQL query (web killed /api/v1/highlights_tray for fetch).
 */
async function listTrays(page, me) {
	const user = typeof me === 'string' ? me : me && me.user;
	const pk = typeof me === 'object' && me ? me.pk : '';
	if (!user) throw new Error('listTrays needs signed-in username');

	const trays = await new Promise(async (resolve, reject) => {
		const timer = setTimeout(() => {
			page.off('response', onResp);
			reject(new Error('Timed out waiting for highlights GraphQL on /' + user + '/'));
		}, 45000);
		async function onResp(res) {
			if (!/\/api\/graphql|\/graphql\/query/.test(res.url())) return;
			let text = '';
			try {
				text = await res.text();
			} catch (error) {
				return;
			}
			if (!/"highlights"\s*:\s*\{\s*"edges"/.test(text)) return;
			try {
				const json = JSON.parse(text);
				clearTimeout(timer);
				page.off('response', onResp);
				resolve(trayItems(json));
			} catch (error) {
				/* keep waiting */
			}
		}
		page.on('response', onResp);
		try {
			await page.goto('https://www.instagram.com/' + user + '/', {
				waitUntil: 'domcontentloaded',
				timeout: 60000,
			});
		} catch (error) {
			clearTimeout(timer);
			page.off('response', onResp);
			reject(error);
		}
	});
	return trays.map((t) => Object.assign({ pk }, t));
}

/** Web UI formats story media as mediaId_userPk for create/edit_reel. */
function mediaKeys(mediaIds, userPk) {
	return (mediaIds || [])
		.map(String)
		.filter(Boolean)
		.map((id) => (id.includes('_') ? id : id + '_' + userPk));
}

/** True when PolarisInstapi returned the Instagram HTML shell instead of JSON. */
function isHtmlPayload(data) {
	if (typeof data === 'string') return /^\s*</.test(data);
	if (data && typeof data === 'object' && data[0] === '<' && data[1] === '!') return true;
	return false;
}

function reelFromCreate(data) {
	const reel = (data && (data.reel || data)) || {};
	const id = String(reel.id || reel.pk || '').replace(/^highlight:/, '');
	return { id, title: String(reel.title || ''), reel };
}

/** Live Story items on the signed-in face (web media pk + Graph fbid). */
async function liveStoryItems(page, userPk) {
	const out = await page.evaluate(async (pk) => {
		const api = require('PolarisInstapi');
		try {
			const res = await api.apiPost('/api/v1/feed/reels_media/', {
				body: { user_ids: JSON.stringify([pk]) },
			});
			const data = res && res.data;
			if (!data || data[0] === '<') return { ok: false, error: 'reels_media returned HTML' };
			const items = ((data.reels || {})[pk] || {}).items || [];
			return {
				ok: true,
				items: items.map((i) => ({
					id: String(i.id || '').split('_')[0],
					fullId: String(i.id || i.strong_id__ || ''),
					fbid: String(i.fbid || ''),
					pk: String(i.pk || ''),
					taken_at: Number(i.taken_at) || 0,
				})),
			};
		} catch (error) {
			return { ok: false, error: String((error && error.message) || error) };
		}
	}, String(userPk));
	if (!out.ok) throw new Error('liveStoryItems: ' + out.error);
	return out.items;
}

/**
 * Map Graph story ids (fbid) or raw web pks to web media pks create_reel accepts.
 * Falls back to currently live Stories when the ledger id matches an fbid.
 */
async function resolveWebMediaIds(page, userPk, mediaIds) {
	const wanted = [...new Set((mediaIds || []).map(String).filter(Boolean))];
	const live = await liveStoryItems(page, userPk);
	const byFbid = new Map(live.filter((i) => i.fbid).map((i) => [i.fbid, i.id]));
	const byId = new Map(live.filter((i) => i.id).map((i) => [i.id, i.id]));
	const resolved = [];
	const missing = [];
	for (const id of wanted) {
		const bare = id.includes('_') ? id.split('_')[0] : id;
		if (byId.has(bare)) resolved.push(byId.get(bare));
		else if (byFbid.has(bare)) resolved.push(byFbid.get(bare));
		else if (/^4\d{17,}$/.test(bare))
			resolved.push(bare); // already a web media pk
		else missing.push(id);
	}
	return { resolved: [...new Set(resolved)], missing, live };
}

/**
 * Create a highlight reel through Instagram's own PolarisInstapi (same path the web UI uses).
 * media_ids must be live (or archive) Story web pks — Graph fbids alone return an HTML shell.
 */
async function createTray(page, { title, mediaIds, userPk }) {
	const raw = (mediaIds || []).map(String).filter(Boolean);
	if (!raw.length) throw new Error('createTray needs at least one media id');
	if (!userPk) throw new Error('createTray needs userPk');
	const ids = mediaKeys(raw, userPk);
	const coverId = ids[0];
	const out = await page.evaluate(
		async ({ title: t, ids: media_ids, coverId: coverMediaId }) => {
			const api = require('PolarisInstapi');
			try {
				const res = await api.apiPost('/api/v1/highlights/create_reel/', {
					body: {
						cover: JSON.stringify({
							media_id: coverMediaId,
							crop_rect: JSON.stringify([0.0, 0.21830457, 1.0, 0.78094524]),
						}),
						media_ids: JSON.stringify(media_ids),
						source: 'self_profile',
						title: t,
					},
				});
				return { ok: true, status: res && res.status, statusCode: res && res.statusCode, data: res && res.data };
			} catch (error) {
				return { ok: false, error: String((error && error.message) || error) };
			}
		},
		{ title: String(title).slice(0, TITLE_MAX), ids, coverId }
	);
	if (!out.ok) throw new Error('create_reel failed: ' + out.error);
	if (isHtmlPayload(out.data)) {
		throw new Error(
			'create_reel returned HTML (media id likely expired or not a web Story pk). Use a live Story media id.'
		);
	}
	const parsed = reelFromCreate(out.data);
	if (!parsed.id) throw new Error('create_reel ok but no reel id: ' + JSON.stringify(out.data).slice(0, 200));
	return { id: parsed.id, title: parsed.title || title };
}

/**
 * Add media ids to an existing highlight reel via PolarisInstapi.
 * Path id MUST be `highlight:<id>` — bare numeric ids return an HTML soft-fail (#5381).
 */
async function addToTray(page, highlightId, mediaIds, userPk) {
	const raw = (mediaIds || []).map(String).filter(Boolean);
	if (!raw.length) return { added: 0 };
	const bare = String(highlightId).replace(/^highlight:/, '');
	const hid = 'highlight:' + bare;
	const ids = mediaKeys(raw, userPk);
	const cover = JSON.stringify({
		media_id: ids[0],
		crop_rect: JSON.stringify([0.0, 0.21830457, 1.0, 0.78094524]),
	});
	const out = await page.evaluate(
		async ({ hid: highlight_reel_id_str, ids: added, cover: coverBody }) => {
			const api = require('PolarisInstapi');
			try {
				const res = await api.apiPost('/api/v1/highlights/{highlight_reel_id_str}/edit_reel/', {
					body: {
						added_media_ids: JSON.stringify(added),
						removed_media_ids: JSON.stringify([]),
						source: 'story_viewer',
						cover: coverBody,
					},
					path: { highlight_reel_id_str },
				});
				return { ok: true, data: res && res.data };
			} catch (error) {
				return { ok: false, error: String((error && error.message) || error) };
			}
		},
		{ hid, ids, cover }
	);
	if (!out.ok) throw new Error('edit_reel failed: ' + out.error);
	if (isHtmlPayload(out.data)) {
		throw new Error(
			'edit_reel returned HTML (need highlight:<id> path + live web Story pk; bare highlight id soft-fails).'
		);
	}
	return { added: raw.length, id: bare };
}

/**
 * Ensure the language Destacada exists and contains mediaIds (skip ones already recorded locally).
 * Pass live: true to use currently live Stories on the face (needed when ledger only has Graph fbids).
 */
async function syncCompare({ lang, mediaIds, dryRun, live } = {}) {
	const title = titleFor(lang);
	const ids = [...new Set((mediaIds || []).map(String).filter(Boolean))];
	if (!ids.length && !live) throw new Error('syncCompare needs mediaIds (or --live)');
	const synced = readSynced();
	const pending = ids.filter((id) => !synced[lang + ':' + id]);
	if (!pending.length && !live) {
		return { title, skipped: ids.length, added: 0, reason: 'already synced locally' };
	}
	if (dryRun) return { title, wouldAdd: pending.length ? pending : ['(live stories)'], dryRun: true };

	return withInstagram(async (page, me) => {
		const allowed = FACE_LANGS[me.user];
		if (allowed && !allowed.includes(String(lang).toLowerCase())) {
			return {
				title,
				skipped: pending.length,
				added: 0,
				reason: '@' + me.user + ' does not own compare lang ' + lang,
			};
		}
		let webIds = [];
		let missing = pending.slice();
		if (live || !pending.length) {
			const items = await liveStoryItems(page, me.pk);
			webIds = items.map((i) => i.id).filter(Boolean);
			missing = [];
		} else {
			const resolved = await resolveWebMediaIds(page, me.pk, pending);
			webIds = resolved.resolved;
			missing = resolved.missing;
		}
		if (!webIds.length) {
			throw new Error(
				'No usable web Story media for ' +
					title +
					(missing.length ? ' (unresolved: ' + missing.join(', ') + ')' : '') +
					'. Publish a fresh Instagram Story, then sync --live.'
			);
		}
		const trays = await listTrays(page, me);
		let tray = trays.find((t) => t.title.toLowerCase() === title.toLowerCase());
		if (!tray) {
			tray = await createTray(page, { title, mediaIds: webIds, userPk: me.pk });
		} else {
			await addToTray(page, tray.id, webIds, me.pk);
		}
		if (!tray.id) throw new Error('Destacada "' + title + '" has no highlight id after sync');
		const recordIds = pending.length ? pending : webIds;
		for (const id of recordIds) {
			markSynced(lang + ':' + id, {
				title,
				highlightId: tray.id,
				user: me.user,
				mediaId: id,
				webMediaIds: webIds,
			});
		}
		return {
			ok: true,
			user: me.user,
			title,
			highlightId: tray.id,
			added: webIds.length,
			mediaIds: webIds,
			unresolved: missing,
		};
	});
}

async function list() {
	return withInstagram(async (page, me) => {
		const trays = await listTrays(page, me);
		return { user: me.user, pk: me.pk, trays };
	});
}

/**
 * Prefer the canonical brand tray Carlos linked when titles collide (#5381).
 */
function pickTrayForTitle(trays, title, preferredIds) {
	const want = String(title || '')
		.trim()
		.toLowerCase();
	const matches = (trays || []).filter(
		(t) =>
			String(t.title || '')
				.trim()
				.toLowerCase() === want
	);
	if (!matches.length) return null;
	const prefer = new Set((preferredIds || []).map(String));
	const hit = matches.find((t) => prefer.has(String(t.id).replace(/^highlight:/, '')));
	if (hit) return hit;
	// Prefer higher ids when duplicates exist (canonical shells Carlos linked).
	return matches.slice().sort((a, b) => String(b.id).localeCompare(String(a.id)))[0];
}

/**
 * Fill brand Destacadas (reports/tips/skits/runs/guide) to ≥ perTray Stories (#5381).
 * Each tray only receives Stories queued for its theme — never the same media across trays.
 * edit_reel needs `highlight:<id>` (bare ids HTML soft-fail).
 */
async function fillBrand({ face, trays, perTray, queuePosts } = {}) {
	const target = Number(perTray) || 15;
	const wanted = (trays || []).filter((t) => t && t.title);
	if (!wanted.length) throw new Error('fillBrand needs trays');
	const queued = (queuePosts || []).filter((p) => p && p.theme && p.graphId);
	if (!queued.length) {
		throw new Error(
			'fillBrand needs themed queuePosts (destacadas-fill publish). Refusing to dump all live Stories into every tray.'
		);
	}
	return withInstagram(async (page, me) => {
		if (face && face.handle && me.user && me.user !== face.handle) {
			throw new Error(
				'Chrome is @' + me.user + ' but fill targets @' + face.handle + ' — switch the engagement profile.'
			);
		}
		let live = [];
		try {
			live = await liveStoryItems(page, me.pk);
		} catch (error) {
			live = [];
		}
		const byFbid = new Map(live.filter((i) => i.fbid).map((i) => [i.fbid, i.id]));
		const byId = new Map(live.filter((i) => i.id).map((i) => [i.id, i.id]));
		const liveSorted = live
			.filter((i) => i.id && i.taken_at)
			.slice()
			.sort((a, b) => Number(a.taken_at) - Number(b.taken_at));
		const claimed = new Set();
		function resolvePost(p) {
			if (p.webId && byId.has(String(p.webId))) return byId.get(String(p.webId));
			const g = String(p.graphId || '');
			if (byFbid.has(g)) return byFbid.get(g);
			if (byId.has(g)) return byId.get(g);
			const bare = g.includes('_') ? g.split('_')[0] : g;
			if (byId.has(bare)) return byId.get(bare);
			if (byFbid.has(bare)) return byFbid.get(bare);
			const fromPermalink = String(p.permalink || '').match(/\/stories\/[^/]+\/(\d+)/);
			if (fromPermalink && byId.has(fromPermalink[1])) return byId.get(fromPermalink[1]);
			// Graph ig media id ≠ web Story pk; match publish time to taken_at (±45s).
			const atSec = p.at ? Math.floor(Date.parse(p.at) / 1000) : 0;
			if (!atSec) return null;
			let best = null;
			let bestDelta = 46;
			for (const item of liveSorted) {
				if (claimed.has(item.id)) continue;
				const delta = Math.abs(Number(item.taken_at) - atSec);
				if (delta < bestDelta) {
					best = item.id;
					bestDelta = delta;
				}
			}
			return best;
		}
		const byTheme = new Map();
		for (const p of queued) {
			const wid = resolvePost(p);
			if (!wid) continue;
			claimed.add(wid);
			const list = byTheme.get(p.theme) || [];
			if (!list.includes(wid)) list.push(wid);
			byTheme.set(p.theme, list);
		}
		const usedElsewhere = new Set();
		for (const [theme, ids] of byTheme) {
			for (const id of ids) {
				for (const [other, oids] of byTheme) {
					if (other === theme) continue;
					if (oids.includes(id)) usedElsewhere.add(id);
				}
			}
		}
		const errors = [];
		const results = [];
		const note =
			'Each Destacada gets only its themed queue Stories (no shared media across trays). edit_reel needs highlight:<id>.';
		if (![...byTheme.values()].some((ids) => ids.length)) {
			return {
				ok: false,
				user: me.user,
				pk: me.pk,
				liveStories: live.length,
				perTray: target,
				results: wanted.map((t) => ({
					title: t.title,
					key: t.key,
					added: 0,
					reason: 'queued Graph ids not live yet',
				})),
				errors: ['Queued Stories are not in the live reel yet — wait a minute and fold again.'],
				note,
				at: new Date().toISOString(),
			};
		}
		const existing = await listTrays(page, me);
		const preferred = Object.values(BRAND_TRAY_IDS[me.user] || {});
		for (const traySpec of wanted) {
			const title = traySpec.title;
			const key = traySpec.key || title;
			const raw = byTheme.get(key) || [];
			const batch = raw.filter((id) => !usedElsewhere.has(id)).slice(0, target);
			if (!batch.length) {
				results.push({
					title,
					key,
					added: 0,
					reason: raw.length ? 'theme media collided with another tray' : 'no themed queue for tray',
				});
				continue;
			}
			try {
				const preferOne = (BRAND_TRAY_IDS[me.user] || {})[title];
				let tray = pickTrayForTitle(existing, title, preferOne ? [preferOne].concat(preferred) : preferred);
				let created = false;
				if (!tray) {
					tray = await createTray(page, { title, mediaIds: batch, userPk: me.pk });
					created = true;
					existing.push({ id: tray.id, title: tray.title || title, mediaCount: batch.length });
				} else {
					await addToTray(page, tray.id, batch, me.pk);
				}
				for (const id of batch) {
					markSynced(key + ':' + id, {
						title,
						highlightId: tray.id,
						user: me.user,
						mediaId: id,
						theme: key,
						via: created ? 'fillBrand-create' : 'fillBrand-edit',
					});
				}
				results.push({
					title,
					key,
					highlightId: tray.id,
					added: batch.length,
					mediaIds: batch,
					created,
					edited: !created,
				});
			} catch (error) {
				errors.push(title + ': ' + (error && error.message ? error.message : error));
				results.push({ title, key, added: 0, error: String((error && error.message) || error) });
			}
		}
		return {
			ok: !errors.length,
			user: me.user,
			pk: me.pk,
			liveStories: live.length,
			perTray: target,
			results,
			errors,
			note,
			at: new Date().toISOString(),
		};
	});
}

async function monitor(opts = {}) {
	return withInstagram(async (page, me) => {
		const langs = FACE_LANGS[me.user] || Object.keys(TRAYS);
		const expected = langs.map((lang) => ({ lang, title: titleFor(lang) }));
		const trays = await listTrays(page, me);
		const byTitle = new Map(trays.map((t) => [t.title.toLowerCase(), t]));
		const presentTrays = [];
		const missingTrays = [];
		for (const e of expected) {
			if (byTitle.has(e.title.toLowerCase())) presentTrays.push(e.title);
			else missingTrays.push(e.title);
		}
		let live = [];
		try {
			live = await liveStoryItems(page, me.pk);
		} catch (error) {
			live = [];
		}
		const errors = [];
		let added = 0;
		const webIds = live.map((i) => i.id).filter(Boolean);
		for (const e of expected) {
			if (byTitle.has(e.title.toLowerCase())) continue;
			if (!webIds.length) {
				errors.push('No live Story to create "' + e.title + '"');
				continue;
			}
			try {
				const tray = await createTray(page, { title: e.title, mediaIds: webIds, userPk: me.pk });
				byTitle.set(e.title.toLowerCase(), tray);
				presentTrays.push(e.title);
				missingTrays.splice(missingTrays.indexOf(e.title), 1);
				added += webIds.length;
				for (const id of webIds) {
					markSynced(e.lang + ':' + id, {
						title: e.title,
						highlightId: tray.id,
						user: me.user,
						mediaId: id,
						via: 'monitor',
					});
				}
			} catch (error) {
				errors.push(e.title + ': ' + (error && error.message ? error.message : error));
			}
		}
		// Fold resolvable ledger compare Stories into existing trays.
		let unresolved = 0;
		if (!opts.skipLedger) {
			const sends = compareStorySends(opts);
			const byLang = {};
			for (const s of sends) {
				if (!langs.includes(s.lang)) continue;
				(byLang[s.lang] || (byLang[s.lang] = [])).push(s.mediaId);
			}
			for (const [lang, mediaIds] of Object.entries(byLang)) {
				const title = titleFor(lang);
				const tray = byTitle.get(title.toLowerCase());
				if (!tray) continue;
				const synced = readSynced();
				const pending = mediaIds.filter((id) => !synced[lang + ':' + id]);
				if (!pending.length) continue;
				const resolved = await resolveWebMediaIds(page, me.pk, pending);
				unresolved += resolved.missing.length;
				if (!resolved.resolved.length) continue;
				try {
					await addToTray(page, tray.id, resolved.resolved, me.pk);
					added += resolved.resolved.length;
					for (const id of pending) {
						if (resolved.missing.includes(id)) continue;
						markSynced(lang + ':' + id, {
							title,
							highlightId: tray.id,
							user: me.user,
							mediaId: id,
							webMediaIds: resolved.resolved,
							via: 'monitor',
						});
					}
				} catch (error) {
					errors.push(title + ' ledger: ' + (error && error.message ? error.message : error));
				}
			}
		}
		const stillMissing = expected.map((e) => e.title).filter((t) => !byTitle.has(t.toLowerCase()));
		return {
			ok: !stillMissing.length && !errors.length,
			user: me.user,
			pk: me.pk,
			presentTrays: expected.map((e) => e.title).filter((t) => byTitle.has(t.toLowerCase())),
			missingTrays: stillMissing,
			liveStories: live.length,
			added,
			unresolved,
			errors,
			trays: [...byTitle.values()],
			at: new Date().toISOString(),
		};
	});
}

/**
 * Collect compare Instagram Story sends from assets/social/open-social.json (or a ledger path).
 * Returns [{ key, lang, mediaId, at }]. Lang comes from captions.json when present.
 */
function compareStorySends(opts = {}) {
	const root = opts.root || path.resolve(__dirname, '../..');
	const ledgerPath = opts.ledgerPath || path.join(root, 'assets/social/open-social.json');
	let book;
	try {
		book = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
	} catch (error) {
		return [];
	}
	const out = [];
	for (const [key, entries] of Object.entries(book.posts || {})) {
		if (!/^compare-/.test(key)) continue;
		const [batch, slug] = key.split('/');
		let lang = '';
		try {
			const caps = JSON.parse(fs.readFileSync(path.join(root, 'media/social-posts', batch, 'captions.json'), 'utf8'));
			lang = String((caps[slug] && caps[slug].lang) || '').toLowerCase();
		} catch (error) {
			lang = '';
		}
		for (const e of entries || []) {
			if (e.channel !== 'instagram-story' || e.result !== 'sent' || !e.id) continue;
			out.push({ key, lang: lang || 'es', mediaId: String(e.id), at: e.at || '' });
		}
	}
	return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

/** Sync Destacadas for every pending compare story send in the open-social ledger. */
async function syncFromLedger(opts = {}) {
	const sends = compareStorySends(opts);
	const byLang = {};
	for (const s of sends) {
		if (!TRAYS[s.lang]) continue;
		(byLang[s.lang] || (byLang[s.lang] = [])).push(s.mediaId);
	}
	const results = [];
	for (const [lang, mediaIds] of Object.entries(byLang)) {
		results.push(await syncCompare({ lang, mediaIds, dryRun: opts.dryRun }));
	}
	return { sends: sends.length, langs: Object.keys(byLang), results };
}

function parseArgs(argv) {
	const out = { cmd: argv[0] || 'list', lang: '', media: [], dryRun: false, live: false };
	for (let i = 1; i < argv.length; i += 1) {
		const a = argv[i];
		if (a === '--lang') out.lang = argv[++i] || '';
		else if (a === '--media')
			out.media = String(argv[++i] || '')
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean);
		else if (a === '--dry-run') out.dryRun = true;
		else if (a === '--live') out.live = true;
	}
	return out;
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (args.cmd === 'list') {
		console.log(JSON.stringify(await list(), null, 2));
		return;
	}
	if (args.cmd === 'sync-ledger') {
		console.log(JSON.stringify(await syncFromLedger({ dryRun: args.dryRun }), null, 2));
		return;
	}
	if (args.cmd === 'monitor') {
		console.log(JSON.stringify(await monitor({ skipLedger: args.dryRun }), null, 2));
		return;
	}
	if (args.cmd === 'ensure' || args.cmd === 'add' || args.cmd === 'sync') {
		if (!args.lang) throw new Error('Usage: ' + args.cmd + ' --lang <code> (--media <id>[,id…] | --live)');
		if (!args.media.length && !args.live) throw new Error(args.cmd + ' needs --media <id>[,id…] or --live');
		console.log(
			JSON.stringify(
				await syncCompare({
					lang: args.lang,
					mediaIds: args.media,
					dryRun: args.dryRun,
					live: args.live,
				}),
				null,
				2
			)
		);
		return;
	}
	throw new Error(
		'Usage: instagram-highlights.js list | sync --lang <code> (--media <id>[,id…] | --live) | sync-ledger | monitor'
	);
}

if (require.main === module) {
	main().catch((error) => {
		console.error(error);
		process.exit(1);
	});
}

/**
 * Publish Story JPEGs through the signed-in Chrome session (rupload + configure_to_story).
 * Used when Graph FACEBOOK_PAGE_TOKEN_ES / INSTAGRAM_USER_ID_ES are missing (#5381).
 */
async function publishStoriesWeb(files) {
	const paths = (files || []).map(String).filter((f) => f && fs.existsSync(f));
	if (!paths.length) throw new Error('publishStoriesWeb needs existing JPEG paths');
	return withInstagram(async (page, me) => {
		const posted = [];
		const errors = [];
		for (const file of paths) {
			try {
				const buf = fs.readFileSync(file);
				const b64 = buf.toString('base64');
				const out = await page.evaluate(
					async ({ b64: data, name, appId }) => {
						const binary = atob(data);
						const bytes = new Uint8Array(binary.length);
						for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
						const uploadId = String(Date.now());
						const params = JSON.stringify({
							media_type: 2,
							upload_id: uploadId,
							upload_media_height: 1920,
							upload_media_width: 1080,
						});
						const csrf = (document.cookie.match(/(?:^|; )csrftoken=([^;]+)/) || [])[1] || '';
						const up = await fetch('https://www.instagram.com/rupload_igphoto/fb_uploader_' + uploadId, {
							method: 'POST',
							credentials: 'include',
							headers: {
								'Content-Type': 'image/jpeg',
								'X-Entity-Name': 'fb_uploader_' + uploadId,
								'X-Entity-Length': String(bytes.length),
								Offset: '0',
								'X-Instagram-Rupload-Params': params,
								'X-CSRFToken': csrf,
								'X-IG-App-ID': appId,
							},
							body: bytes,
						});
						const upJson = await up.json().catch(() => ({}));
						if (!up.ok || upJson.status !== 'ok') {
							return {
								ok: false,
								error: 'rupload ' + up.status + ' ' + JSON.stringify(upJson).slice(0, 200),
							};
						}
						const uid = String(upJson.upload_id || uploadId);
						const api = require('PolarisInstapi');
						let conf;
						try {
							conf = await api.apiPost('/api/v1/media/configure_to_story/', {
								body: {
									upload_id: uid,
									source_type: '4',
									configure_mode: '1',
									caption: '',
								},
							});
						} catch (error) {
							return { ok: false, error: 'configure_to_story ' + String((error && error.message) || error) };
						}
						const confJson = conf && conf.data;
						if (!confJson || confJson[0] === '<' || confJson.message) {
							return {
								ok: false,
								error:
									'configure_to_story ' +
									JSON.stringify(confJson && confJson.message ? confJson : confJson).slice(0, 200),
							};
						}
						const media = confJson.media || {};
						return {
							ok: true,
							id: String(media.id || media.pk || uid).split('_')[0],
							fullId: String(media.id || ''),
							uploadId: uid,
						};
					},
					{ b64, name: path.basename(file), appId: IG_APP }
				);
				if (!out.ok) throw new Error(out.error || 'publish failed');
				posted.push({ file: path.basename(file), id: out.id, fullId: out.fullId, user: me.user });
				await page.waitForTimeout(1500);
			} catch (error) {
				errors.push(path.basename(file) + ': ' + ((error && error.message) || error));
			}
		}
		return { ok: !errors.length, user: me.user, pk: me.pk, posted, errors };
	});
}

module.exports = {
	TRAYS,
	FACE_LANGS,
	BRAND_TRAY_IDS,
	TITLE_MAX,
	titleFor,
	list,
	monitor,
	fillBrand,
	pickTrayForTitle,
	addToTray,
	createTray,
	publishStoriesWeb,
	syncCompare,
	syncFromLedger,
	compareStorySends,
	readSynced,
	markSynced,
	trayItems,
	mediaKeys,
	isHtmlPayload,
	liveStoryItems,
	resolveWebMediaIds,
	LEDGER,
	PROFILE,
};
