/* Same-origin product proxy (#5148): serve review HTML/JS/CSS/assets from carlosandmunoz.com
   so qalabreview.com is the product host without moving GitHub Pages. */
import { SITE } from './routes.js';

const ASSET_PREFIX = /^\/(js|css|assets|presentation)\//;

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

export async function proxyProduct(request, url) {
	const upstream = SITE + url.pathname + url.search;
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
	if (res.status >= 300 && res.status < 400) {
		return new Response('Product origin redirected; edge-og proxy bypass missing.', { status: 502 });
	}
	const headers = new Headers(res.headers);
	headers.delete('content-security-policy');
	headers.set('Cache-Control', headers.get('Cache-Control') || 'public, max-age=60');
	headers.set('X-Product-Host', 'qalabreview.com');
	const type = headers.get('content-type') || '';
	if (/text\/html/i.test(type) && res.status === 200) {
		const body = rewriteProductHtml(await res.text(), url);
		headers.delete('content-length');
		return new Response(body, { status: res.status, headers });
	}
	return new Response(res.body, { status: res.status, headers });
}
