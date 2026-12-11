'use strict';

/* Subdomain takeover check (#4748). The names under the reviewed site's domain come from public Certificate
   Transparency logs (crt.sh, no key; CertSpotter only when crt.sh fails and a key is set). Each name is asked over
   DNS-over-HTTPS for a CNAME; an alias to an outside service is flagged when its target no longer exists (NXDOMAIN)
   on a service where anyone can pick that name, when the target's own domain is unregistered, or when one plain GET
   of the subdomain shows the service's "nothing set up here" page. Passive only: no name is guessed, no port is
   opened and nothing is ever claimed. PROVIDERS is our own table, written from each service's public behaviour. */

const net = require('net');
const { registrable, registryDomain } = require('./url-review-suffix');
const { ipBlocked } = require('./url-review-ip');
const resilience = require('./http-resilience');
const captureBundle = require('./url-review-capture-bundle');

function defaultFetchImpl() {
	const liveFetch = (...args) => global.fetch(...args);
	return captureBundle.outboundFetch(liveFetch) || liveFetch;
}

const LIMITS = {
	names: 30,
	concurrency: 6,
	queryMs: 2500,
	ctMs: 12000,
	ctBytes: 3 * 1024 * 1024,
	budgetMs: 22000,
	probes: 8,
	shown: 10,
};
const CACHE_MS = 6 * 3600 * 1000;
const CACHE_FAIL_MS = 15 * 60 * 1000;
const CACHE_SIZE = 200;
const CRTSH_URL = 'https://crt.sh/';
const CERTSPOTTER_URL = 'https://api.certspotter.com/v1/issuances';

/* id, name, target (the CNAME target's host), nx (a target that no longer resolves is a name anyone can create on
   that service), body (the service's own reply for a host nobody has set up). A service with nx false keeps a
   wildcard, so only the body tells; one with neither is listed to name it, and only an NXDOMAIN on it is shown. */
const PROVIDERS = [
	{
		id: 'github-pages',
		name: 'GitHub Pages',
		target: /\.github\.io$/,
		nx: false,
		body: /There isn['’]t a GitHub Pages site here/i,
	},
	{
		id: 'heroku',
		name: 'Heroku',
		target: /\.(herokuapp|herokudns|herokussl)\.com$/,
		nx: false,
		body: /herokucdn\.com\/error-pages\/no-such-app|<title>No such app<\/title>/i,
	},
	{
		id: 'aws-s3',
		name: 'Amazon S3',
		target: /(?:^|\.)s3(?:[.-][a-z0-9]{1,20}){0,4}\.amazonaws\.com(?:\.cn)?$/,
		nx: false,
		body: /<Code>NoSuchBucket<\/Code>|The specified bucket does not exist/i,
	},
	{ id: 'aws-beanstalk', name: 'AWS Elastic Beanstalk', target: /\.elasticbeanstalk\.com$/, nx: true, body: null },
	{
		id: 'azure',
		name: 'Microsoft Azure',
		target:
			/\.(azurewebsites\.net|cloudapp\.net|cloudapp\.azure\.com|trafficmanager\.net|blob\.core\.windows\.net|azure-api\.net|azureedge\.net|azurecontainer\.io)$/,
		nx: true,
		body: null,
	},
	{
		id: 'shopify',
		name: 'Shopify',
		target: /\.myshopify\.com$/,
		nx: false,
		body: /Sorry, this shop is currently unavailable/i,
	},
	{
		id: 'fastly',
		name: 'Fastly',
		target: /\.(fastly\.net|fastlylb\.net)$/,
		nx: false,
		body: /Fastly error: unknown domain/i,
	},
	{ id: 'netlify', name: 'Netlify', target: /\.netlify\.(app|com)$/, nx: false, body: null },
	{ id: 'surge', name: 'Surge', target: /(^|\.)surge\.sh$/, nx: false, body: /project not found/i },
	{ id: 'bitbucket', name: 'Bitbucket', target: /\.bitbucket\.io$/, nx: false, body: /Repository not found/i },
	{ id: 'zendesk', name: 'Zendesk', target: /\.zendesk\.com$/, nx: false, body: /Help Center Closed/i },
	{ id: 'wordpress', name: 'WordPress.com', target: /\.wordpress\.com$/, nx: false, body: /Do you want to register/i },
];

const HOST = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;
const dotless = (name) =>
	String(name || '')
		.toLowerCase()
		.trim()
		.replace(/\.$/, '');

function provider(target) {
	const host = dotless(target);
	return PROVIDERS.find((item) => item.target.test(host)) || null;
}

// The body of every double-quoted string of 1 to 2000 characters in a text, escapes kept as written. A scanner, not a
// regex, so a long run of quotes and backslashes cannot backtrack (recheck, #3965).
function* jsonStrings(text) {
	const s = String(text || '');
	let i = 0;
	while (i < s.length) {
		const open = s.indexOf('"', i);
		if (open < 0) return;
		let j = open + 1;
		let closed = false;
		while (j < s.length && j - open <= 2001) {
			if (s[j] === '\\') j += 2;
			else if (s[j] === '"') {
				closed = true;
				break;
			} else j += 1;
		}
		if (closed) {
			if (j > open + 1) yield s.slice(open + 1, j);
			i = j + 1;
		} else i = open + 1;
	}
}

// Every host name under site in a CT reply (crt.sh name_value / common_name, CertSpotter dns_names). The reply is
// read as text and every JSON string is tried, so a reply cut at the byte cap still gives the names before the cut.
function namesFromCt(text, site) {
	const out = new Set();
	const tail = '.' + site;
	for (const raw of jsonStrings(text)) {
		let value = raw;
		try {
			value = JSON.parse('"' + value + '"');
		} catch (error) {
			continue;
		}
		value.split(/\s+/).forEach((raw) => {
			const name = dotless(raw).replace(/^\*\./, '');
			if (name !== site && name.endsWith(tail) && HOST.test(name)) out.add(name);
		});
	}
	return Array.from(out);
}

// The names asked: those closest to the domain first (www, shop, blog before deep.nested.names), then by name.
function pickNames(names, cap) {
	const depth = (name) => name.split('.').length;
	return Array.from(new Set(names))
		.sort((x, y) => depth(x) - depth(y) || x.length - y.length || x.localeCompare(y))
		.slice(0, cap);
}

async function readCapped(res, maxBytes) {
	if (!res.body || typeof res.body.getReader !== 'function') {
		const text = String(await res.text());
		return { text: text.slice(0, maxBytes), truncated: text.length > maxBytes };
	}
	const reader = res.body.getReader();
	const chunks = [];
	let total = 0;
	let truncated = false;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(Buffer.from(value));
		total += value.length;
		if (total >= maxBytes) {
			truncated = true;
			reader.cancel().catch(() => {});
			break;
		}
	}
	return { text: Buffer.concat(chunks).toString('utf8').slice(0, maxBytes), truncated };
}

const CACHE = new Map();

function cached(site, now) {
	const hit = CACHE.get(site);
	if (!hit) return null;
	if (now - hit.at > (hit.value.names ? CACHE_MS : CACHE_FAIL_MS)) {
		CACHE.delete(site);
		return null;
	}
	return hit.value;
}

function remember(site, value, now) {
	CACHE.delete(site);
	CACHE.set(site, { at: now, value });
	while (CACHE.size > CACHE_SIZE) CACHE.delete(CACHE.keys().next().value);
	return value;
}

/* The CT names under site: { source, names, truncated } or { error }. deps: fetch (fetch-like), certspotterKey, now(). */
async function ctNames(site, deps, limits) {
	const cap = Object.assign({}, LIMITS, limits);
	const now = deps.now ? deps.now() : Date.now();
	const hit = cached(site, now);
	if (hit) return hit;
	const fetchImpl = deps.fetch || defaultFetchImpl();
	const sources = [
		{
			source: 'crt.sh',
			url: CRTSH_URL + '?q=' + encodeURIComponent('%.' + site) + '&output=json&deduplicate=Y',
			init: { headers: { accept: 'application/json' } },
			breaker: 'crtsh',
		},
	];
	if (deps.certspotterKey)
		sources.push({
			source: 'CertSpotter',
			url: CERTSPOTTER_URL + '?domain=' + encodeURIComponent(site) + '&include_subdomains=true&expand=dns_names',
			init: { headers: { accept: 'application/json', authorization: 'Bearer ' + deps.certspotterKey } },
			breaker: 'certspotter',
		});
	for (const item of sources) {
		try {
			const res = await resilience.resilientFetch(item.url, item.init, {
				retries: 1,
				baseMs: 500,
				maxMs: 1500,
				maxRetryAfterMs: 2000,
				timeoutMs: cap.ctMs,
				breaker: resilience.breakers[item.breaker],
				fetchImpl,
			});
			if (!res || !res.ok) continue;
			const { text, truncated } = await readCapped(res, cap.ctBytes);
			if (!truncated && !/^\s*[[{]/.test(text)) continue;
			return remember(site, { source: item.source, names: namesFromCt(text, site), truncated }, now);
		} catch (error) {
			/* the next source (incl. open breaker or timeout) */
		}
	}
	return remember(site, { error: 'source unavailable' }, now);
}

function within(job, ms) {
	let timer = null;
	return Promise.race([
		Promise.resolve().then(() => job()),
		new Promise((resolve) => {
			timer = setTimeout(() => resolve(null), ms);
		}),
	])
		.catch(() => null)
		.finally(() => clearTimeout(timer));
}

async function pool(items, limit, open, work) {
	const out = items.map(() => null);
	let next = 0;
	const lane = async () => {
		while (next < items.length && open()) {
			const at = next;
			next += 1;
			out[at] = await work(items[at]).catch(() => null);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
	return out;
}

/* One name: null when DNS did not answer; { alias: false } when it is no alias (or gone); otherwise the alias with
   { target, provider, nx, claim } where claim is 'nx' | 'unregistered' | 'unclaimed' | null. */
async function inspect(name, site, ask, probe) {
	const own = await ask(name, 'CNAME');
	if (!own || (own.status !== 0 && own.status !== 3)) return null;
	const target = dotless((own.answers || [])[0]);
	if (own.status === 3 || !target) return { name, alias: false };
	if (registrable(target) === site || registryDomain(target) === registryDomain(site)) return { name, alias: false };
	const end = await ask(target, 'A');
	if (!end || (end.status !== 0 && end.status !== 3)) return null;
	let service = provider(target);
	if (!service && end.status === 0) {
		const next = await ask(target, 'CNAME');
		const hop = dotless(next && next.status === 0 && (next.answers || [])[0]);
		if (hop) service = provider(hop);
	}
	const row = { name, alias: true, target, provider: service ? service.id : '', nx: end.status === 3, claim: null };
	if (row.nx) {
		if (service && service.nx) row.claim = 'nx';
		else if (!service) {
			const domain = registryDomain(target);
			const ns = domain && domain !== registryDomain(site) ? await ask(domain, 'NS') : null;
			if (ns && ns.status === 3) {
				row.claim = 'unregistered';
				row.domain = domain;
			}
		}
		return row;
	}
	const addresses = (end.answers || []).filter((address) => net.isIP(address));
	if (service && service.body && probe && addresses.length && !addresses.some(ipBlocked)) {
		const page = await probe(name);
		if (page && page.status && service.body.test(String(page.body || '').slice(0, 200000))) row.claim = 'unclaimed';
	}
	return row;
}

/* deps: doh(name, type, ms) (required), fetch (for the CT logs), certspotterKey, halt(), now(),
   fetchPage(url) → { status, body } (optional; one plain GET per probed subdomain, through the review's SSRF guard). */
async function find(hostname, deps, limits) {
	const cap = Object.assign({}, LIMITS, limits);
	const host = dotless(hostname);
	const site = registrable(host);
	if (!site || net.isIP(site) || !site.includes('.')) return { domain: site, skipped: 'it is not a registered domain' };
	if (site !== registryDomain(host)) return { domain: site, skipped: 'it is a site on a shared hosting domain' };
	const started = Date.now();
	const open = () => !(deps.halt && deps.halt()) && Date.now() < started + cap.budgetMs;
	const ct = await within(() => ctNames(site, deps, cap), cap.ctMs * 2 + 1000);
	if (!ct || !ct.names) return { domain: site, skipped: 'source unavailable' };
	const names = pickNames(ct.names, cap.names);
	const ask = (name, type) => within(() => deps.doh(name, type, cap.queryMs), cap.queryMs * 2 + 500);
	let probes = 0;
	const probe = deps.fetchPage
		? (name) => {
				if (probes >= cap.probes || !open()) return null;
				probes += 1;
				return within(
					() => deps.fetchPage('http://' + name + '/'),
					Math.max(1000, started + cap.budgetMs - Date.now())
				);
			}
		: null;
	const answers = await pool(names, cap.concurrency, open, (name) => inspect(name, site, ask, probe));
	const read = answers.filter(Boolean);
	const aliases = read.filter((row) => row.alias);
	const flagged = aliases
		.filter((row) => row.claim || row.nx)
		.sort((x, y) => Number(!!y.claim) - Number(!!x.claim) || x.name.localeCompare(y.name));
	return {
		domain: site,
		source: ct.source,
		listed: ct.names.length,
		checked: read.length,
		aliases: aliases.length,
		partial: !!ct.truncated || read.length < names.length,
		found: flagged.length,
		takeover: flagged.filter((row) => row.claim).length,
		rows: flagged.slice(0, cap.shown).map((row) => {
			const out = { name: row.name, target: row.target, provider: row.provider, nx: row.nx, claim: row.claim };
			if (row.domain) out.domain = row.domain;
			return out;
		}),
	};
}

const providerName = (id) => (PROVIDERS.find((item) => item.id === id) || {}).name || id;

// High when an alias can be claimed by anyone; medium when it points at a name that no longer exists.
function checks(result, add, say) {
	if (!result || result.skipped || !result.domain) return;
	const domain = result.domain;
	const rows = result.rows || [];
	const takeover = rows.filter((row) => row.claim);
	const dangling = rows.filter((row) => !row.claim);
	const note = (row) => {
		if (row.claim === 'nx') return say('sec-subdomain.note.free', { provider: providerName(row.provider) });
		if (row.claim === 'unregistered') return say('sec-subdomain.note.unregistered', { domain: row.domain });
		if (row.claim === 'unclaimed') return say('sec-subdomain.note.unclaimed', { provider: providerName(row.provider) });
		return say('sec-subdomain.note.gone');
	};
	const list = (items, total) => ({
		items: items.map((row) => say('sec-subdomain.row', { name: row.name, target: row.target, notes: note(row) })),
		more: Math.max(0, total - items.length),
	});
	const claimable = Math.max(takeover.length, result.takeover || 0);
	if (takeover.length)
		add(
			'Security',
			'fail',
			'high',
			'sec-subdomain-takeover',
			say('sec-subdomain.takeover.title', { n: claimable }),
			say('sec-subdomain.takeover.evidence', {
				list: list(takeover, claimable),
				n: claimable,
				listed: result.listed,
				checked: result.checked,
				domain,
			}),
			say('sec-subdomain.takeover.fix'),
			{ count: claimable, effort: 'minutes' }
		);
	if (dangling.length) {
		const total = Math.max(dangling.length, result.found - claimable);
		add(
			'Security',
			'risk',
			'medium',
			'sec-subdomain-dangling',
			say('sec-subdomain.dangling.title', { n: total }),
			say('sec-subdomain.dangling.evidence', {
				list: list(dangling, total),
				n: total,
				checked: result.checked,
				domain,
			}),
			say('sec-subdomain.dangling.fix'),
			{ count: total, effort: 'minutes' }
		);
	}
	if (!rows.length && !result.partial && result.checked)
		add(
			'Security',
			'pass',
			'info',
			'sec-subdomain-takeover',
			say('sec-subdomain.pass.title'),
			say('sec-subdomain.pass.evidence', { n: result.checked, domain }),
			''
		);
}

// The plain-text line the review log keeps.
function summary(result) {
	if (!result) return 'The subdomain takeover check did not finish in time.';
	if (result.skipped) return 'Subdomains were not checked: ' + result.skipped + '.';
	return (
		'Subdomains: ' +
		result.listed +
		' in certificate logs (' +
		result.source +
		'), ' +
		result.checked +
		' checked over DNS, ' +
		result.aliases +
		' aliases to other domains, ' +
		result.found +
		' pointing at a deleted or unclaimed service.'
	);
}

module.exports = {
	LIMITS,
	PROVIDERS,
	provider,
	namesFromCt,
	pickNames,
	ctNames,
	inspect,
	find,
	checks,
	summary,
	_cache: CACHE,
};
