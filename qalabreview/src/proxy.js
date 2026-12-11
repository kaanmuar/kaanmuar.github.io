/* Same-origin product proxy (#5148): serve review HTML/JS/CSS/assets from carlosandmunoz.com
   so qalabreview.com is the product host without moving GitHub Pages. */
import { SITE } from './routes.js';

// /vendor is the Three.js hero tree (#5157 console MIME: unknown-path 302 → HTML).
const ASSET_PREFIX = /^\/(js|css|assets|presentation|vendor)\//;

export function isProductPath(pathname) {
	const path = String(pathname || '');
	if (ASSET_PREFIX.test(path)) return true;
	if (/^\/book\.html$/i.test(path)) return true;
	return /^\/qa-review[\w.-]*\.html$/i.test(path);
}

function rewriteProductHtml(html, requestUrl) {
	const origin = requestUrl.origin;
	const site = SITE.replace(/\/$/, '');
	return (
		String(html)
			.replaceAll(site + '/qa-review', origin + '/qa-review')
			.replaceAll(site + '/book.html', origin + '/book.html')
			// Discovery files are served by this Worker (#5159).
			.replaceAll(site + '/sitemap.xml', origin + '/sitemap.xml')
			.replaceAll(site + '/llms.txt', origin + '/llms.txt')
	);
}

// Pin hero readability assets until #5160 lands on Pages (origin lags the PR).
const HERO_READABILITY = new Set([
	'/css/qa-review-visual.css',
	'/js/url-review-hero/landing-boot.js',
	'/js/url-review-hero/scene.js',
	'/qa-review.html',
	'/qa-review-es.html',
	'/qa-review-pt.html',
	'/qa-review-de.html',
	'/qa-review-fr.html',
	'/qa-review-it.html',
]);
const HERO_READABILITY_SHA = '86c7cf6c02732ca6a893b50387ffcad91c10e8c3';

async function fetchUpstream(request, url) {
	const path = url.pathname;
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
		cf: { cacheTtl: 60, cacheEverything: true },
	});
	// Pages/Jekyll still 404s /vendor until main picks up _config include (#5157); keep hero modules live.
	if (res.status === 404 && path.startsWith('/vendor/')) {
		const cdn = 'https://cdn.jsdelivr.net/gh/kaanmuar/kaanmuar.github.io@main' + path + url.search;
		return fetch(cdn, { cf: { cacheTtl: 86400, cacheEverything: true } });
	}
	return res;
}

export async function proxyProduct(request, url) {
	const res = await fetchUpstream(request, url);
	if (res.status >= 300 && res.status < 400) {
		return new Response('Product origin redirected; edge-og proxy bypass missing.', { status: 502 });
	}
	const headers = new Headers(res.headers);
	headers.delete('content-security-policy');
	headers.set('Cache-Control', headers.get('Cache-Control') || 'public, max-age=60');
	headers.set('X-Product-Host', 'qalabreview.com');
	let type = headers.get('content-type') || '';
	// jsDelivr serves HTML as text/plain; browsers need text/html for the review pages.
	if (/\.html$/i.test(url.pathname) && res.status === 200) {
		type = 'text/html; charset=utf-8';
		headers.set('Content-Type', type);
	}
	if (/text\/html/i.test(type) && res.status === 200) {
		const body = rewriteProductHtml(await res.text(), url);
		headers.delete('content-length');
		return new Response(body, { status: res.status, headers });
	}
	return new Response(res.body, { status: res.status, headers });
}
