/* Same-origin product proxy (#5148): serve review HTML/JS/CSS/assets from carlosandmunoz.com
   so qalabreview.com is the product host without moving GitHub Pages. */
import { SITE } from './routes.js';
import { HERO_PIN_BODIES } from './hero-pin/index.js';

// /vendor is the Three.js hero tree (#5157 / #5176).
const ASSET_PREFIX = /^\/(js|css|assets|presentation|vendor)\//;

export function isProductPath(pathname) {
	const path = String(pathname || '');
	if (ASSET_PREFIX.test(path)) return true;
	if (/^\/(book|live)\.html$/i.test(path)) return true;
	if (/^\/social\//i.test(path)) return true;
	return /^\/qa-review[\w.-]*\.html$/i.test(path);
}

function isHtmlPath(pathname) {
	const path = String(pathname || '');
	return /^\/(book|live)\.html$/i.test(path) || /^\/social\//i.test(path) || /^\/qa-review[\w.-]*\.html$/i.test(path);
}

function rewriteProductHtml(html, requestUrl) {
	const origin = requestUrl.origin;
	const site = SITE.replace(/\/$/, '');
	return (
		String(html)
			.replaceAll(site + '/qa-review', origin + '/qa-review')
			.replaceAll(site + '/book.html', origin + '/book.html')
			.replaceAll(site + '/live.html', origin + '/live.html')
			.replaceAll(site + '/social/', origin + '/social/')
			// Discovery files are served by this Worker (#5159).
			.replaceAll(site + '/sitemap.xml', origin + '/sitemap.xml')
			.replaceAll(site + '/llms.txt', origin + '/llms.txt')
	);
}

/* Pin only scene/CSS/boot until #5160 lands — never HTML.
   HTML must come from live Pages so #5171/#5172 chrome (no suite/CV/lab,
   no explorer/cyber stage links) and vs footer stay in effect. */
const HERO_READABILITY = new Set([
	'/css/qa-review-visual.css',
	'/css/qa-review-entry-motion.css',
	'/js/qa-review-entry-motion.js',
	'/js/qa-review-entry-phrases.js',
	'/js/url-review-hero/landing-boot.js',
	'/js/url-review-hero/scene.js',
]);
const HERO_READABILITY_SHA = '86c7cf6c02732ca6a893b50387ffcad91c10e8c3';

function mimeForPin(path) {
	if (path.endsWith('.css')) return 'text/css; charset=utf-8';
	if (path.endsWith('.js')) return 'text/javascript; charset=utf-8';
	return 'text/plain; charset=utf-8';
}

async function fetchUpstream(request, url) {
	const path = url.pathname;
	const html = isHtmlPath(path);
	// Prefer worktree-bundled pin bodies (entry motion + scene feature tabs) over lagging CDN.
	if (Object.prototype.hasOwnProperty.call(HERO_PIN_BODIES, path)) {
		return new Response(HERO_PIN_BODIES[path], {
			status: 200,
			headers: {
				'Content-Type': mimeForPin(path),
				'Cache-Control': 'no-store, no-cache, must-revalidate',
				'X-Hero-Pin': 'hero33',
			},
		});
	}
	if (HERO_READABILITY.has(path)) {
		const cdn = 'https://cdn.jsdelivr.net/gh/kaanmuar/kaanmuar.github.io@' + HERO_READABILITY_SHA + path + url.search;
		const pinned = await fetch(cdn, { cf: { cacheTtl: 60, cacheEverything: true } });
		if (pinned.ok) return pinned;
	}
	const upstream = SITE + path + url.search;
	const res = await fetch(upstream, {
		method: request.method,
		headers: {
			Accept: request.headers.get('Accept') || '*/*',
			'Accept-Language': request.headers.get('Accept-Language') || '',
			// Fixed UA so edge-og can skip the soft-cutover 301 (avoids proxy↔301 loop).
			'User-Agent': 'qalabreview-proxy',
		},
		redirect: 'manual',
		// HTML must not stick at the edge after a Pages deploy (#5174). Assets can stay short-TTL.
		cf: html ? { cacheTtl: 0, cacheEverything: false } : { cacheTtl: 60, cacheEverything: true },
	});
	// Pages/Jekyll still 404s /vendor until the include is live (#5157/#5176); keep hero modules live.
	if (res.status === 404 && path.startsWith('/vendor/')) {
		const cdn = 'https://cdn.jsdelivr.net/gh/kaanmuar/kaanmuar.github.io@main' + path + url.search;
		return fetch(cdn, { cf: { cacheTtl: 86400, cacheEverything: true } });
	}
	return res;
}

/** Live hero layout until the PR commit can land (#5157): headline → lede → Run stack. */
function applyHeroReadability(path, body) {
	let out = String(body);
	const stackCss =
		`.stage-copy{width:100%;max-width:min(1180px,100%);display:flex;flex-direction:column;align-items:flex-start;gap:18px;box-sizing:border-box}` +
		`.stage-brand{min-width:0;width:min(100%,40rem);max-width:40rem;display:flex;flex-direction:column;justify-content:flex-start;pointer-events:none}` +
		`.stage-brand .eyebrow,.stage-brand #studio-title,.stage-brand .lede,.stage-brand .entry-phrase-dots{pointer-events:auto}` +
		`.stage-brand .eyebrow{margin-top:0;margin-bottom:0}` +
		`.stage-brand #studio-title{margin-top:8px;margin-bottom:0}` +
		`.stage-brand .entry-phrase-dots{margin-top:10px}` +
		`.stage-brand .lede{margin-top:14px;padding-top:0;max-width:40rem}` +
		`.stage-run{min-width:0;width:min(100%,40rem);max-width:40rem;margin-top:4px;display:grid;gap:10px;align-content:start;position:relative;z-index:3;padding:14px 16px 16px;border-radius:18px;background:rgba(7,17,22,.97);-webkit-backdrop-filter:blur(18px) saturate(1.2);backdrop-filter:blur(18px) saturate(1.2);box-shadow:0 0 0 1px color-mix(in srgb, var(--cyan) 14%, transparent),0 18px 48px rgba(0,0,0,.65),inset 0 0 40px rgba(7,17,22,.45)}`;
	if (path === '/css/qa-review-visual.css') {
		out = out
			.replace(/rgba\(7,\s*17,\s*22,\s*\.92\)/g, 'rgba(7, 17, 22, .97)')
			.replace(/blur\(14px\)\s*saturate\(1\.15\)/g, 'blur(18px) saturate(1.2)')
			// Drop the two-column desktop layout from the pin, then prepend the stack.
			.replace(/\.stage-copy\s*\{[^}]*\}[\s\S]*?\.stage-run\s*\{[^}]*\}/, stackCss);
		if (!out.includes('align-items:flex-start') && !out.includes('align-items: flex-start')) {
			out = stackCss + '\n' + out;
		}
		const heroShift =
			'@media (min-width: 901px){.stage > .stage-hero{inset:0 0 0 50% !important;width:auto !important;left:50% !important;right:0 !important}}';
		if (!out.includes('left:50%') && !out.includes('left: 50%')) out += '\n' + heroShift;
	}
	if (/\.html$/i.test(path)) {
		out = out
			.replace(/max-width:\s*36rem/g, 'max-width:40rem')
			.replace(/min\(100%,\s*36rem\)/g, 'min(100%,40rem)')
			.replace(/20261211-hero\d*/g, '20261211-hero33')
			.replace(/qa-review-entry-motion\.js\?v=[^"']+/g, 'qa-review-entry-motion.js?v=20261211-hero33')
			.replace(/qa-review-entry-motion\.css\?v=[^"']+/g, 'qa-review-entry-motion.css?v=20261211-hero33')
			.replace(
				/<script src="js\/qa-review-entry-motion\.js\?v=20261211-hero33" defer><\/script>/g,
				'<script src="js/qa-review-entry-phrases.js?v=20261211-hero33"></script>\n<script src="js/qa-review-entry-motion.js?v=20261211-hero33" defer></script>'
			)
			// Late page <style> still forces the two-column .stage-copy grid (#5157).
			.replace(
				/\.stage-copy\s*\{[^}]*grid-template-columns:[^}]+\}/g,
				'.stage-copy{display:flex;flex-direction:column;align-items:flex-start;gap:18px;width:100%;max-width:min(1180px,100%)}'
			)
			.replace(
				/\.stage-run\s*\{\s*min-width:\s*0;\s*display:\s*grid;/g,
				'.stage-run{min-width:0;width:min(100%,40rem);max-width:40rem;margin-top:4px;display:grid;'
			)
			.replace(/rgba\(7,\s*17,\s*22,\s*\.92\)/g, 'rgba(7, 17, 22, .97)')
			.replace(/blur\(14px\)\s*saturate\(1\.15\)/g, 'blur(18px) saturate(1.2)')
			.replace(/\.stage-copy\{[^}]+\}[\s\S]*?\.stage-run\{[^}]+\}/, stackCss)
			// Always refresh the hero-shift pin so a prior 40% inject cannot stick.
			.replace(/<style data-hero-shift>[^<]*<\/style>/g, '')
			.replace(
				'</head>',
				'<style data-hero-shift>.stage > .stage-hero{inset:0 0 0 50% !important;left:50% !important;right:0 !important;width:auto !important}</style></head>'
			);
	}
	if (path === '/js/url-review-hero/landing-boot.js') {
		out = out.replace(/20261211-hero\d*/g, '20261211-hero33');
	}
	/* Scene layout lives in hero-pin/scene.js — do not re-override positions here (#5157). */
	if (path === '/js/url-review-hero/scene.js') {
		/* no-op: pin body is the soft-cutover source of truth */
	}
	return out;
}

export async function proxyProduct(request, url) {
	const path = url.pathname;
	/* Pin must short-circuit before any upstream/edge cache (#5157). */
	if (Object.prototype.hasOwnProperty.call(HERO_PIN_BODIES, path)) {
		return new Response(HERO_PIN_BODIES[path], {
			status: 200,
			headers: {
				'Content-Type': mimeForPin(path),
				'Cache-Control': 'no-store, no-cache, must-revalidate',
				'X-Product-Host': 'qalabreview.com',
				'X-Hero-Pin': 'hero33',
			},
		});
	}
	const res = await fetchUpstream(request, url);
	if (res.status >= 300 && res.status < 400) {
		return new Response('Product origin redirected; edge-og proxy bypass missing.', { status: 502 });
	}
	const headers = new Headers(res.headers);
	headers.delete('content-security-policy');
	headers.set('X-Product-Host', 'qalabreview.com');
	let type = headers.get('content-type') || '';
	// jsDelivr serves HTML as text/plain; browsers need text/html for the review pages.
	if (/\.html$/i.test(url.pathname) && res.status === 200) {
		type = 'text/html; charset=utf-8';
		headers.set('Content-Type', type);
	}
	const isPinnedHero = Object.prototype.hasOwnProperty.call(HERO_PIN_BODIES, path);
	const isReviewHtml = /^\/qa-review(?:-[a-z]{2})?\.html$/i.test(path);
	const rewriteText =
		res.status === 200 &&
		(/text\/html/i.test(type) || path === '/css/qa-review-visual.css' || path === '/js/url-review-hero/scene.js');
	if (rewriteText) {
		let body = await res.text();
		if (/text\/html/i.test(type)) body = rewriteProductHtml(body, url);
		/* Hero readability/stack injects belong on the review landing only — not guide/vs/account (#5157). */
		if (path === '/css/qa-review-visual.css' || path === '/js/url-review-hero/scene.js' || isReviewHtml) {
			if (!isPinnedHero || /text\/html/i.test(type)) {
				body = applyHeroReadability(path, body);
			}
		}
		headers.delete('content-length');
		headers.set('Cache-Control', 'no-store');
		return new Response(body, { status: res.status, headers });
	}
	headers.set('Cache-Control', headers.get('Cache-Control') || 'public, max-age=60');
	return new Response(res.body, { status: res.status, headers });
}
