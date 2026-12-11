import { SITE, liveIdOf, metaForLive } from './og.js';

const PRODUCT = 'https://qalabreview.com';
const TTL_MS = 5 * 60 * 1000;
let indexCache = { at: 0, data: null };
let feedCache = { at: 0, data: null };

function isOAuthCallback(url) {
	return url.searchParams.has('code') || url.searchParams.has('state') || url.searchParams.has('error');
}

/** qalabreview Worker proxies product HTML from this host; do not 301 those fetches (#5148). */
function isProductProxy(request) {
	return (request.headers.get('User-Agent') || '') === 'qalabreview-proxy';
}

/** Rollback: set PRODUCT_SOFT_CUTOVER=0 or false on the Worker to serve legacy URLs (#5164). */
export function productSoftCutoverOn(env = {}) {
	const v = String(env.PRODUCT_SOFT_CUTOVER ?? '')
		.trim()
		.toLowerCase();
	return v !== '0' && v !== 'false';
}

function productRedirectTarget(url) {
	return PRODUCT + url.pathname + url.search + url.hash;
}

async function loadJson(url, cacheBox) {
	if (cacheBox.data && Date.now() - cacheBox.at < TTL_MS) return cacheBox.data;
	try {
		const res = await fetch(url, { cf: { cacheTtl: 300, cacheEverything: true } });
		if (!res.ok) return cacheBox.data;
		const data = await res.json();
		cacheBox.data = data;
		cacheBox.at = Date.now();
		return data;
	} catch (error) {
		return cacheBox.data;
	}
}

export default {
	async fetch(request, env = {}) {
		const url = new URL(request.url);
		// Soft cutover (#5148): send people to the product home, but keep OAuth callbacks
		// on this host when providers still redirect to carlosandmunoz.com.
		if (
			productSoftCutoverOn(env) &&
			request.method === 'GET' &&
			(/\/qa-review[\w.-]*\.html$/i.test(url.pathname) || /^\/book\.html$/i.test(url.pathname)) &&
			!isOAuthCallback(url) &&
			!isProductProxy(request)
		) {
			return Response.redirect(productRedirectTarget(url), 301);
		}
		const originRes = await fetch(request);
		const headers = new Headers(originRes.headers);
		headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
		const response = new Response(originRes.body, {
			status: originRes.status,
			statusText: originRes.statusText,
			headers,
		});
		if (request.method !== 'GET' || originRes.status !== 200) return response;
		const contentType = headers.get('content-type') || '';
		if (!/text\/html/i.test(contentType)) return response;
		if (!liveIdOf(url)) return response;
		const [indexData, feedData] = await Promise.all([
			loadJson(SITE + '/assets/live-reports/index.json', indexCache),
			loadJson(SITE + '/assets/social/feed.json', feedCache),
		]);
		const meta = metaForLive(url, indexData, feedData);
		if (!meta) return response;

		const map = {
			description: meta.description,
			'og:title': meta.title,
			'og:description': meta.description,
			'og:url': meta.url,
			'og:image': meta.image,
			'og:image:alt': meta.imageAlt,
			'twitter:title': meta.title,
			'twitter:description': meta.description,
			'twitter:image': meta.image,
			'twitter:image:alt': meta.imageAlt,
		};

		return new HTMLRewriter()
			.on('title', {
				element(el) {
					el.setInnerContent(meta.title);
				},
			})
			.on('meta[name], meta[property]', {
				element(el) {
					const key = (el.getAttribute('property') || el.getAttribute('name') || '').toLowerCase();
					if (Object.prototype.hasOwnProperty.call(map, key)) el.setAttribute('content', map[key]);
				},
			})
			.transform(response);
	},
};
