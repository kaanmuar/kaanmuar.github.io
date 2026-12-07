'use strict';

/* Payment-page script inventory (#4778): dated evidence toward PCI DSS 4.0.1 Req. 6.4.3 (scripts on payment pages)
   and 11.6.1 (change and tamper detection on them). Never a PCI assessment or a compliance claim.
   Passive: the start page and up to three public cart, checkout or payment pages, one GET each through the review's
   own guarded fetch. No form is submitted and nothing is sent to a payment provider.
   Static evidence only: script tags as served, their integrity attribute, the page's CSP script-src, and inline
   code that reads form fields. Scripts added at runtime (tag managers, other scripts) and the code inside each file
   are not seen. Results name hosts and paths only, never full script addresses or query strings. */

const { URL } = require('url');
const { say, some } = require('./url-review-findings-en');
const { registrable } = require('./url-review-suffix');
const { parsePolicy } = require('./url-review-cyber-passive');

const MAX_PAGES = 3;
const MAX_HTML = 600000;
const MAX_TAGS = 20000;
const MAX_HOSTS = 40;
const BUDGET_MS = 15000;

// Path or link-text words for a cart, checkout or payment page, in the review languages (a trailing "s" counts too).
const WORDS = new Set([
	'cart',
	'checkout',
	'basket',
	'payment',
	'kasse',
	'panier',
	'carrito',
	'pagamento',
	'pagamentos',
	'warenkorb',
	'paiement',
	'pago',
	'zahlung',
]);
// Links that change state when followed (add to cart, empty the cart, payment callbacks) are never requested.
const SKIP_WORDS = new Set([
	'add',
	'remove',
	'delete',
	'clear',
	'empty',
	'update',
	'logout',
	'signout',
	'cancel',
	'confirm',
	'process',
	'submit',
	'callback',
	'webhook',
	'ipn',
	'notify',
]);
const SKIP_FILE = /\.(?:js|css|png|jpe?g|gif|webp|svg|ico|pdf|zip|json|xml|txt)$/i;

// Card-form providers whose script or iframe marks a page as a payment page.
const PROVIDERS = [
	['Stripe', ['stripe.com', 'stripe.network']],
	['PayPal', ['paypal.com', 'paypalobjects.com']],
	['Adyen', ['adyen.com', 'adyenpayments.com']],
	['Braintree', ['braintreegateway.com', 'braintree-api.com']],
	['Square', ['squareup.com', 'squarecdn.com']],
];
// Known payment and analytics hosts. Exact host or a subdomain of one: a look-alike such as
// google-analytics.com.example stays unknown.
const PAYMENT_HOSTS = [].concat.apply(
	[
		'klarna.com',
		'klarnaservices.com',
		'klarnacdn.net',
		'checkout.com',
		'mollie.com',
		'worldpay.com',
		'authorize.net',
		'payments-amazon.com',
		'pay.google.com',
		'applepay.cdn-apple.com',
		'razorpay.com',
		'mercadopago.com',
		'paddle.com',
		'sumup.com',
		'recurly.com',
		'chargebee.com',
		'afterpay.com',
		'affirm.com',
		'cybersource.com',
	],
	PROVIDERS.map((row) => row[1])
);
const ANALYTICS_HOSTS = [
	'googletagmanager.com',
	'google-analytics.com',
	'analytics.google.com',
	'doubleclick.net',
	'googleadservices.com',
	'googlesyndication.com',
	'gstatic.com',
	'google.com',
	'recaptcha.net',
	'facebook.net',
	'hotjar.com',
	'clarity.ms',
	'segment.com',
	'plausible.io',
	'static.cloudflareinsights.com',
	'challenges.cloudflare.com',
	'js-agent.newrelic.com',
	'nr-data.net',
	'sentry-cdn.com',
	'datadoghq-browser-agent.com',
	'cookiebot.com',
	'cookielaw.org',
	'onetrust.com',
	'usercentrics.eu',
	'licdn.com',
	'ads-twitter.com',
	'pinimg.com',
	'bat.bing.com',
	'analytics.tiktok.com',
	'hcaptcha.com',
];

const READS_VALUE = /\.value\b|\bFormData\b|\.elements\b/;
const FIELD_LISTENER = /addEventListener\(\s*['"](?:input|change|blur|focusout|key(?:up|down|press)|submit|paste)['"]/;
const FIELD_PROPERTY = /\.on(?:input|change|blur|focusout|key(?:up|down|press)|submit|paste)\s*=[^=]/;
const FIELD_HANDLERS = new Set([
	'oninput',
	'onchange',
	'onblur',
	'onfocusout',
	'onkeyup',
	'onkeydown',
	'onkeypress',
	'onsubmit',
	'onpaste',
	'onclick',
]);
const CSP_RANK = { none: 0, open: 1, listed: 2, nonce: 3, refused: 4 };

function onList(host, list) {
	return list.some((item) => host === item || host.endsWith('.' + item));
}

function kindOf(host) {
	if (onList(host, PAYMENT_HOSTS)) return 'payment';
	if (onList(host, ANALYTICS_HOSTS)) return 'analytics';
	return '';
}

function providerOf(host) {
	const hit = PROVIDERS.find((row) => onList(host, row[1]));
	return hit ? hit[0] : '';
}

function words(text) {
	return String(text || '')
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);
}

function hasWord(text, set) {
	return words(text).some(
		(word) => set.has(word) || (word.length > 3 && set.has(word.slice(0, -1)) && word.endsWith('s'))
	);
}

function isSpace(code) {
	return code === 32 || code === 9 || code === 10 || code === 12 || code === 13;
}

// Attributes of one tag from just after its name to the closing ">"; a ">" inside quotes does not close it.
function readTag(html, from) {
	const attrs = Object.create(null);
	const n = html.length;
	let i = from;
	while (i < n) {
		const ch = html[i];
		if (ch === '>') return { attrs, end: i + 1 };
		if (ch === '/' || isSpace(html.charCodeAt(i))) {
			i += 1;
			continue;
		}
		let j = i;
		while (j < n && html[j] !== '=' && html[j] !== '>' && html[j] !== '/' && !isSpace(html.charCodeAt(j))) j += 1;
		if (j === i) {
			i += 1;
			continue;
		}
		const key = html.slice(i, j).toLowerCase();
		i = j;
		while (i < n && isSpace(html.charCodeAt(i))) i += 1;
		let value = '';
		if (html[i] === '=') {
			i += 1;
			while (i < n && isSpace(html.charCodeAt(i))) i += 1;
			const quote = html[i];
			if (quote === '"' || quote === "'") {
				const close = html.indexOf(quote, i + 1);
				const stop = close === -1 ? n : close;
				value = html.slice(i + 1, stop);
				i = stop + 1;
			} else {
				let k = i;
				while (k < n && html[k] !== '>' && !isSpace(html.charCodeAt(k))) k += 1;
				value = html.slice(i, k);
				i = k;
			}
		}
		if (!(key in attrs)) attrs[key] = value;
	}
	return { attrs, end: n };
}

function stripTags(html) {
	let out = '';
	let pos = 0;
	while (pos < html.length) {
		const open = html.indexOf('<', pos);
		if (open === -1) return out + html.slice(pos);
		out += html.slice(pos, open) + ' ';
		const close = html.indexOf('>', open + 1);
		if (close === -1) return out;
		pos = close + 1;
	}
	return out;
}

function isNameChar(code) {
	return (code >= 97 && code <= 122) || (code >= 65 && code <= 90) || (code >= 48 && code <= 57) || code === 45;
}

/* One pass over the HTML: script tags (src, integrity, nonce, inline body), iframe sources, anchors with their text,
   CSP meta tags and inline event handler values. Comments and script bodies are skipped as markup. */
function scan(html) {
	const text = String(html || '').slice(0, MAX_HTML);
	const lower = text.toLowerCase();
	const out = { scripts: [], inline: [], handlers: [], frames: [], anchors: [], metaCsp: [] };
	let pos = 0;
	let count = 0;
	while (count < MAX_TAGS) {
		const at = text.indexOf('<', pos);
		if (at === -1) break;
		if (text.startsWith('<!--', at)) {
			const close = text.indexOf('-->', at + 4);
			if (close === -1) break;
			pos = close + 3;
			continue;
		}
		let j = at + 1;
		const first = text.charCodeAt(j);
		if (!((first >= 97 && first <= 122) || (first >= 65 && first <= 90))) {
			pos = at + 1;
			continue;
		}
		while (j < text.length && isNameChar(text.charCodeAt(j))) j += 1;
		const name = lower.slice(at + 1, j);
		const tag = readTag(text, j);
		count += 1;
		pos = tag.end;
		Object.keys(tag.attrs).forEach((key) => {
			if (FIELD_HANDLERS.has(key) && tag.attrs[key]) out.handlers.push(tag.attrs[key]);
		});
		if (name === 'script') {
			const close = lower.indexOf('</script', tag.end);
			const stop = close === -1 ? text.length : close;
			const src = (tag.attrs.src || '').trim();
			if (src)
				out.scripts.push({
					src,
					integrity: (tag.attrs.integrity || '').trim(),
					nonce: 'nonce' in tag.attrs,
				});
			else {
				const type = (tag.attrs.type || '').toLowerCase();
				const body = text.slice(tag.end, stop);
				if ((!type || type.indexOf('javascript') !== -1 || type === 'module') && body.trim()) out.inline.push(body);
			}
			pos = stop;
		} else if (name === 'iframe' && tag.attrs.src) out.frames.push(tag.attrs.src.trim());
		else if (name === 'a' && tag.attrs.href) {
			const close = lower.indexOf('</a', tag.end);
			const inner = text.slice(
				tag.end,
				close === -1 ? Math.min(text.length, tag.end + 400) : Math.min(close, tag.end + 400)
			);
			out.anchors.push({
				href: tag.attrs.href.trim(),
				text: [stripTags(inner), tag.attrs['aria-label'] || '', tag.attrs.title || ''].join(' '),
			});
		} else if (name === 'meta' && String(tag.attrs['http-equiv'] || '').toLowerCase() === 'content-security-policy')
			out.metaCsp.push(tag.attrs.content || '');
	}
	return out;
}

function parse(raw, base) {
	try {
		const url = base ? new URL(raw, base) : new URL(raw);
		return /^https?:$/.test(url.protocol) ? url : null;
	} catch (error) {
		return null;
	}
}

function siteOf(host) {
	return registrable(String(host || '').toLowerCase()) || String(host || '').toLowerCase();
}

// Inline code that reads what a visitor types: a field handler attribute or listener that reads .value or FormData.
function readsFields(found) {
	if (found.handlers.some((code) => READS_VALUE.test(code))) return true;
	return found.inline.some(
		(code) => READS_VALUE.test(code) && (FIELD_LISTENER.test(code) || FIELD_PROPERTY.test(code))
	);
}

function scriptSources(policy) {
	const map = parsePolicy(policy);
	return map['script-src-elem'] || map['script-src'] || map['default-src'] || null;
}

function sourceMatches(token, host) {
	const bare = token
		.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
		.split(/[/:?#]/)[0]
		.toLowerCase();
	if (!bare) return false;
	if (bare.indexOf('*.') === 0) return host.endsWith(bare.slice(1));
	return bare === host;
}

/* How the page's CSP treats one script tag: none (no script policy), open (any https host), listed (its host is
   allowed by name), nonce (allowed by nonce or hash) or refused (the browser would block it). The strictest
   policy wins, since every enforced policy must allow a script. */
function cspState(policies, host, tag) {
	let best = 'none';
	policies.forEach((sources) => {
		const lower = sources.map((token) => token.toLowerCase());
		const trusted = lower.filter((token) => /^'(?:nonce-|sha(?:256|384|512)-)/.test(token));
		const byHash =
			tag.integrity && tag.integrity.split(/\s+/).some((hash) => lower.indexOf("'" + hash.toLowerCase() + "'") !== -1);
		const byNonce = tag.nonce && lower.some((token) => token.indexOf("'nonce-") === 0);
		let state;
		if (byHash || byNonce) state = 'nonce';
		else if (trusted.length && lower.indexOf("'strict-dynamic'") !== -1) state = 'refused';
		else if (lower.some((token) => token === '*' || token === 'https:' || token === 'http:')) state = 'open';
		else if (lower.some((token) => sourceMatches(token, host))) state = 'listed';
		else state = 'refused';
		if (CSP_RANK[state] > CSP_RANK[best]) best = state;
	});
	return best;
}

/* One payment page in, its third-party script inventory out (hosts only):
   { path, status, providers, scripts: [{ host, scripts, sri, limited, bare, csp, known, skim }], own, inline, fieldReaders } */
function inventory(input) {
	const base = parse(input.url);
	if (!base) return null;
	const site = siteOf(base.hostname);
	const found = scan(input.html);
	const policies = [input.csp].concat(found.metaCsp).filter(Boolean).map(scriptSources).filter(Boolean);
	const rows = new Map();
	const providers = [];
	const addProvider = (host) => {
		const name = providerOf(host);
		if (name && providers.indexOf(name) === -1) providers.push(name);
	};
	let own = 0;
	found.scripts.forEach((tag) => {
		const url = parse(tag.src, base);
		if (!url) return;
		const host = url.hostname.toLowerCase();
		if (siteOf(host) === site) {
			own += 1;
			return;
		}
		addProvider(host);
		const csp = cspState(policies, host, tag);
		const limited = CSP_RANK[csp] >= CSP_RANK.listed;
		if (!rows.has(host)) {
			if (rows.size >= MAX_HOSTS) return;
			rows.set(host, {
				host,
				scripts: 0,
				sri: 0,
				limited: 0,
				bare: 0,
				exposed: 0,
				csp,
				known: kindOf(host),
				skim: false,
			});
		}
		const row = rows.get(host);
		row.scripts += 1;
		if (tag.integrity) row.sri += 1;
		if (limited) row.limited += 1;
		if (!tag.integrity && !limited) row.bare += 1;
		if (!tag.integrity && ['none', 'open', 'listed'].indexOf(csp) !== -1) row.exposed += 1;
		if (CSP_RANK[csp] < CSP_RANK[row.csp]) row.csp = csp;
	});
	found.frames.forEach((src) => {
		const url = parse(src, base);
		if (url) addProvider(url.hostname.toLowerCase());
	});
	const fieldReaders = readsFields(found);
	const scripts = [...rows.values()];
	scripts.forEach((row) => {
		// Pinned (integrity) or CSP-blocked scripts never count: only an unpinned script the CSP does not block does.
		row.skim = !row.known && fieldReaders && row.exposed > 0;
	});
	return {
		path: base.pathname.slice(0, 120),
		status: input.status || 0,
		providers,
		scripts,
		own,
		inline: found.inline.length,
		fieldReaders,
	};
}

/* Up to MAX_PAGES payment pages to read: the start page when it embeds a card-form provider, crawled pages that load
   one or whose path names a cart or checkout, then same-site links whose path or text does. Query strings and
   fragments are dropped, so no session value or add-to-cart action is requested.
   input: { url, html, pages: [{ url, path, inspect: { scriptUrls } }] } -> [{ url, path, self }] */
function candidates(input) {
	const base = parse(input.url);
	if (!base) return [];
	const site = siteOf(base.hostname);
	const out = [];
	const push = (url, self) => {
		if (out.length >= MAX_PAGES || out.some((item) => item.path === url.pathname)) return;
		out.push({ url: url.origin + url.pathname, path: url.pathname, self: !!self });
	};
	const usable = (url) =>
		url && siteOf(url.hostname) === site && !SKIP_FILE.test(url.pathname) && !hasWord(url.pathname, SKIP_WORDS);
	const found = scan(input.html);
	const homeProviders = found.scripts
		.map((tag) => tag.src)
		.concat(found.frames)
		.some((src) => {
			const url = parse(src, base);
			return url && providerOf(url.hostname.toLowerCase());
		});
	if (homeProviders) push(base, true);
	const crawled = (input.pages || []).filter((page) => page && page.url && page.inspect);
	crawled.forEach((page) => {
		const url = parse(page.url);
		const scripts = (page.inspect && page.inspect.scriptUrls) || [];
		if (
			usable(url) &&
			scripts.some((src) => {
				const s = parse(src);
				return s && providerOf(s.hostname.toLowerCase());
			})
		)
			push(url);
	});
	crawled.forEach((page) => {
		const url = parse(page.url);
		if (usable(url) && hasWord(url.pathname, WORDS)) push(url);
	});
	const links = found.anchors
		.map((anchor) => ({ url: parse(anchor.href, base), text: anchor.text }))
		.filter((link) => usable(link.url));
	links.filter((link) => hasWord(link.url.pathname, WORDS)).forEach((link) => push(link.url));
	links.filter((link) => hasWord(link.text, WORDS)).forEach((link) => push(link.url));
	return out;
}

/* input: { url, html, csp, pages, fetch(url) -> { url, status, body, csp, html }, allowed(url) }
   -> { pages: [inventory], candidates, failed } or null when the site links no payment page. */
async function look(input) {
	const picked = candidates(input);
	if (!picked.length) return null;
	const started = Date.now();
	const base = parse(input.url);
	const site = base ? siteOf(base.hostname) : '';
	const pages = [];
	let failed = 0;
	for (const item of picked) {
		if (item.self) {
			const page = inventory({ url: input.url, html: input.html, csp: input.csp, status: 200 });
			if (page) pages.push(page);
			continue;
		}
		if (typeof input.allowed === 'function' && !input.allowed(item.url)) continue;
		if (typeof input.fetch !== 'function' || Date.now() - started > BUDGET_MS) break;
		let res = null;
		try {
			res = await input.fetch(item.url);
		} catch (error) {
			if (error && error.code === 'STOPPED') throw error;
			res = null;
		}
		const final = res && parse(res.url || item.url);
		if (!res || !final || res.status < 200 || res.status >= 300 || !res.body || res.html === false) {
			failed += 1;
			continue;
		}
		if (siteOf(final.hostname) !== site || pages.some((page) => page.path === final.pathname.slice(0, 120))) continue;
		const page = inventory({ url: final.href, html: res.body, csp: res.csp, status: res.status });
		if (page) pages.push(page);
	}
	return { pages, candidates: picked.length, failed };
}

function summary(result) {
	const pages = ((result && result.pages) || []).filter(Boolean);
	if (!pages.length) return null;
	const hosts = [];
	const unknown = [];
	const skim = [];
	const bareUnknown = [];
	let scripts = 0;
	let noSri = 0;
	let open = 0;
	let bare = 0;
	const addTo = (list, host) => {
		if (list.indexOf(host) === -1) list.push(host);
	};
	pages.forEach((page) =>
		(page.scripts || []).forEach((row) => {
			addTo(hosts, row.host);
			if (!row.known) addTo(unknown, row.host);
			if (row.skim) addTo(skim, row.host);
			if (!row.known && row.bare) addTo(bareUnknown, row.host);
			scripts += row.scripts;
			noSri += row.scripts - row.sri;
			open += row.scripts - row.limited;
			bare += row.bare;
		})
	);
	return {
		paths: pages.map((page) => page.path),
		scripts,
		hosts,
		noSri,
		open,
		bare,
		unknown,
		skim,
		bareUnknown,
	};
}

function findings(result, add) {
	const sum = summary(result);
	if (!sum) return null;
	const items = [
		sum.scripts
			? say('sec-payment-scripts.evidence', {
					pages: some(sum.paths, 3),
					scripts: sum.scripts,
					hosts: sum.hosts.length,
					list: some(sum.hosts, 6),
					noSri: sum.noSri,
					open: sum.open,
					unknown: sum.unknown.length,
					skim: sum.skim.length,
				})
			: say('sec-payment-scripts.evidenceNone', { pages: some(sum.paths, 3) }),
	];
	if (sum.skim.length) items.push(say('sec-payment-scripts.skim', { list: some(sum.skim, 4) }));
	items.push(say('sec-payment-scripts.unseen'), say('sec-payment-scripts.notPci'));
	const evidence = { items, sep: ' ' };
	const meta = { pages: sum.paths, count: sum.skim.length || sum.bare, effort: 'hours' };
	if (sum.skim.length)
		add(
			'Security',
			'risk',
			'medium',
			'sec-payment-scripts',
			say('sec-payment-scripts.skim.title', { n: sum.skim.length }),
			evidence,
			say('sec-payment-scripts.fix'),
			meta
		);
	else if (sum.bare)
		add(
			'Security',
			'risk',
			sum.bareUnknown.length ? 'medium' : 'low',
			'sec-payment-scripts',
			say('sec-payment-scripts.title', { n: sum.bare }),
			evidence,
			say('sec-payment-scripts.fix'),
			meta
		);
	else
		add(
			'Security',
			'pass',
			'info',
			'sec-payment-scripts',
			say(sum.scripts ? 'sec-payment-scripts.pass.title' : 'sec-payment-scripts.none.title'),
			evidence,
			'',
			{ pages: sum.paths }
		);
	return sum;
}

// One English log line for the review's progress notes.
function line(result) {
	const sum = summary(result);
	if (!sum) return '';
	return (
		'Read ' +
		sum.paths.length +
		' payment page' +
		(sum.paths.length === 1 ? '' : 's') +
		' (' +
		sum.paths.join(', ') +
		'): ' +
		sum.scripts +
		' third-party script' +
		(sum.scripts === 1 ? '' : 's') +
		' from ' +
		sum.hosts.length +
		' host' +
		(sum.hosts.length === 1 ? '' : 's') +
		(sum.skim.length ? ', ' + sum.skim.length + ' with skimming indicators' : '') +
		'.'
	);
}

module.exports = {
	MAX_PAGES,
	MAX_HTML,
	BUDGET_MS,
	PROVIDERS,
	scan,
	candidates,
	inventory,
	cspState,
	readsFields,
	look,
	summary,
	findings,
	line,
};
