'use strict';
/*
 * Portable Playwright storageState vault for the Mac engagement agent (#4523).
 *
 * Pattern (clean-room, same idea as linkedin-browser-mcp SessionManager): the on-disk Chrome profile stays primary;
 * this layer adds a human-inspectable JSON snapshot per network so we can (a) check auth-cookie expiry without
 * launching Chrome, (b) re-inject cookies via addCookies when SQLite restore fails, and (c) harvest decrypted
 * cookies from a live browser over CDP instead of fighting Chrome's encrypted Cookies DB.
 *
 * State lives under <state>/vault/<network>.json (chmod 600).
 */
const fs = require('fs');
const path = require('path');
const { HOSTS, cookieOf } = require('./pool');

/** Cookie that proves a usable session for offline checks (name, optional domain hint). */
const AUTH = {
	x: { name: 'auth_token', hosts: HOSTS.x },
	linkedin: { name: 'li_at', hosts: HOSTS.linkedin },
	facebook: { name: 'c_user', hosts: HOSTS.facebook },
	instagram: { name: 'sessionid', hosts: HOSTS.instagram },
	threads: { name: 'sessionid', hosts: HOSTS.threads },
	tiktok: { name: 'sessionid', hosts: HOSTS.tiktok },
	reddit: { name: 'reddit_session', hosts: HOSTS.reddit, alt: ['token_v2'] },
	telegram: null, // session lives in localStorage / IndexedDB; origins in storageState still help restore
};

const vaultDir = (state) => path.join(state, 'vault');
const vaultPath = (state, k) => path.join(vaultDir(state), k + '.json');

function ensureDir(state) {
	const dir = vaultDir(state);
	fs.mkdirSync(dir, { recursive: true });
	return dir;
}

function isState(v) {
	return v && typeof v === 'object' && Array.isArray(v.cookies) && Array.isArray(v.origins);
}

function read(state, k) {
	try {
		const raw = JSON.parse(fs.readFileSync(vaultPath(state, k), 'utf8'));
		return isState(raw) ? raw : null;
	} catch (error) {
		return null;
	}
}

function write(state, k, data) {
	ensureDir(state);
	const file = vaultPath(state, k);
	fs.writeFileSync(file, JSON.stringify(data, null, 2));
	fs.chmodSync(file, 0o600);
	return file;
}

/** Drop a network's vault file (revoked session after a failed restore). */
function clear(state, k) {
	try {
		fs.rmSync(vaultPath(state, k), { force: true });
	} catch (error) {
		/* ignore */
	}
}

/** Keep only cookies (and matching origins) for network k. */
function filterState(state, k) {
	const cookies = (state.cookies || []).filter((c) => cookieOf(c.domain, k));
	const hosts = HOSTS[k] || [];
	const origins = (state.origins || []).filter((o) => {
		try {
			const host = new URL(o.origin).hostname.replace(/^www\./, '');
			return hosts.some((h) => host === h || host.endsWith('.' + h));
		} catch (error) {
			return false;
		}
	});
	return { cookies, origins };
}

/**
 * Snapshot a live BrowserContext into the vault for each of nets (or every known host when nets is empty).
 * Returns [{ network, file, cookies }].
 */
async function snapshot(ctx, state, nets) {
	const full = await ctx.storageState();
	const want = nets && nets.length ? nets : Object.keys(HOSTS);
	const out = [];
	for (const k of want) {
		const slice = filterState(full, k);
		if (!slice.cookies.length && !slice.origins.length) continue;
		const file = write(state, k, Object.assign({ savedAt: new Date().toISOString(), network: k }, slice));
		out.push({ network: k, file, cookies: slice.cookies.length });
	}
	return out;
}

/** Offline validity of network k's vault entry. Does not launch Chrome. */
function status(state, k) {
	const data = read(state, k);
	if (!data) return { network: k, valid: false, reason: 'no_file' };
	const auth = AUTH[k];
	if (!auth) {
		const hasOrigin = (data.origins || []).length > 0;
		return {
			network: k,
			valid: hasOrigin || (data.cookies || []).length > 0,
			reason: hasOrigin || (data.cookies || []).length ? undefined : 'empty',
			cookies: (data.cookies || []).length,
			savedAt: data.savedAt,
		};
	}
	const names = [auth.name].concat(auth.alt || []);
	const cookie = (data.cookies || []).find((c) => names.includes(c.name) && cookieOf(c.domain, k) && c.value);
	if (!cookie)
		return { network: k, valid: false, reason: 'no_auth_cookie', cookies: data.cookies.length, savedAt: data.savedAt };
	if (cookie.expires != null && cookie.expires !== -1) {
		const now = Math.floor(Date.now() / 1000);
		if (cookie.expires <= now)
			return { network: k, valid: false, reason: 'expired', expiresAt: cookie.expires, savedAt: data.savedAt };
		return { network: k, valid: true, expiresAt: cookie.expires, cookies: data.cookies.length, savedAt: data.savedAt };
	}
	return { network: k, valid: true, cookies: data.cookies.length, savedAt: data.savedAt };
}

/** Playwright cookie shape for addCookies: drop path when url is set; ensure path otherwise. */
function forAdd(c) {
	const next = {
		name: c.name,
		value: c.value,
		domain: c.domain,
		path: c.path || '/',
		expires: c.expires,
		httpOnly: !!c.httpOnly,
		secure: !!c.secure,
		sameSite: c.sameSite === 'None' || c.sameSite === 'Strict' || c.sameSite === 'Lax' ? c.sameSite : 'Lax',
	};
	if (c.url) {
		next.url = c.url;
		delete next.path;
		delete next.domain;
	}
	return next;
}

/** Cookies from the vault for network k, ready for context.addCookies. */
function cookiesFor(state, k) {
	const data = read(state, k);
	return data ? data.cookies.map(forAdd) : [];
}

/** GET JSON from a CDP HTTP endpoint (e.g. /json/list). */
function cdpHttp(endpoint, pathName) {
	const base = /^\d+$/.test(String(endpoint)) ? 'http://127.0.0.1:' + endpoint : String(endpoint).replace(/\/$/, '');
	return fetch(base + pathName).then(async (res) => {
		if (!res.ok) throw new Error('CDP ' + pathName + ' answered ' + res.status);
		return res.json();
	});
}

/** One CDP method over a target's webSocketDebuggerUrl (Cursor Simple Browser webviews need this). */
function cdpCall(wsUrl, method, params) {
	const WS = global.WebSocket;
	if (!WS) throw new Error('This Node has no WebSocket; upgrade Node or harvest from Playwright Chrome.');
	return new Promise((resolve, reject) => {
		const ws = new WS(wsUrl);
		const id = 1;
		const timer = setTimeout(() => {
			try {
				ws.close();
			} catch (error) {
				/* ignore */
			}
			reject(new Error('CDP timeout on ' + method));
		}, 12000);
		ws.onopen = () => ws.send(JSON.stringify({ id, method, params: params || {} }));
		ws.onerror = () => {
			clearTimeout(timer);
			reject(new Error('CDP socket error on ' + method));
		};
		ws.onmessage = (ev) => {
			const msg = JSON.parse(String(ev.data));
			if (msg.id !== id) return;
			clearTimeout(timer);
			ws.close();
			if (msg.error) reject(new Error(msg.error.message || method + ' failed'));
			else resolve(msg.result || {});
		};
	});
}

/** Map a CDP Network cookie to Playwright's cookie shape. */
function fromCdpCookie(c) {
	return {
		name: c.name,
		value: c.value,
		domain: c.domain,
		path: c.path || '/',
		expires: c.expires > 0 ? Math.floor(c.expires) : -1,
		httpOnly: !!c.httpOnly,
		secure: !!c.secure,
		sameSite: c.sameSite === 'Strict' || c.sameSite === 'Lax' || c.sameSite === 'None' ? c.sameSite : 'Lax',
	};
}

/**
 * Harvest decrypted cookies from a live browser via CDP (Chrome --remote-debugging-port=N, or Cursor's
 * Simple Browser on its debug port). Prefer Network.getAllCookies on each target so Electron webviews
 * (which Playwright connectOverCDP often cannot see) still contribute (#4523).
 * playwright may be null when only the HTTP+WebSocket path is used.
 */
async function harvest(playwright, endpoint, state, nets) {
	const url = /^\d+$/.test(String(endpoint)) ? 'http://127.0.0.1:' + endpoint : String(endpoint);
	const want = nets && nets.length ? nets : Object.keys(HOSTS);
	const hostRe = new RegExp(
		want
			.flatMap((k) => HOSTS[k] || [])
			.map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
			.join('|'),
		'i'
	);
	const byKey = new Map();
	let total = 0;

	// 1) Raw CDP targets (Cursor webviews, iframes, pages).
	try {
		const targets = await cdpHttp(url, '/json/list');
		const useful = (Array.isArray(targets) ? targets : []).filter(
			(t) => t && t.webSocketDebuggerUrl && hostRe.test(String(t.url || ''))
		);
		for (const t of useful) {
			try {
				// getAllCookies does not need Network.enable; one short-lived socket per target.
				const all = await cdpCall(t.webSocketDebuggerUrl, 'Network.getAllCookies');
				for (const c of all.cookies || []) {
					if (!hostRe.test(c.domain || '')) continue;
					const key = c.name + '|' + c.domain + '|' + (c.path || '/');
					if (byKey.has(key)) continue;
					byKey.set(key, fromCdpCookie(c));
				}
			} catch (error) {
				/* try the next target */
			}
		}
		total = byKey.size;
	} catch (error) {
		/* fall through to Playwright */
	}

	// 2) Playwright connectOverCDP (plain Chrome with a real BrowserContext).
	if (!byKey.size && playwright) {
		const browser = await playwright.chromium.connectOverCDP(url);
		try {
			const contexts = browser.contexts();
			if (!contexts.length) throw new Error('CDP browser has no contexts; open a tab first.');
			const ctx = contexts[0];
			let full;
			try {
				full = await ctx.storageState();
			} catch (error) {
				full = { cookies: await ctx.cookies(), origins: [] };
			}
			(full.cookies || []).forEach((c) => {
				const key = c.name + '|' + c.domain + '|' + (c.path || '/');
				if (!byKey.has(key)) byKey.set(key, c);
			});
			total = byKey.size;
		} finally {
			await browser.close().catch(() => null);
		}
	}

	const full = { cookies: [...byKey.values()], origins: [] };
	const saved = [];
	for (const k of want) {
		const slice = filterState(full, k);
		if (!slice.cookies.length && !slice.origins.length) continue;
		const file = write(
			state,
			k,
			Object.assign({ savedAt: new Date().toISOString(), network: k, source: 'cdp' }, slice)
		);
		saved.push({ network: k, file, cookies: slice.cookies.length });
	}
	return { endpoint: url, cookies: total || full.cookies.length, saved };
}

module.exports = {
	AUTH,
	vaultDir,
	vaultPath,
	read,
	write,
	clear,
	filterState,
	snapshot,
	status,
	cookiesFor,
	forAdd,
	harvest,
};
