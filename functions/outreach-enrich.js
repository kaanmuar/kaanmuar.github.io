'use strict';
/* Prospect enrichment when there is no Live Report yet (#4558).
   Finds a real website (two matching signals) or technologically related topics so company
   outreach can still ship heavier visual arguments (scenario cards + outreach-new landing)
   without inventing findings or claiming a failed audit on their site. */

const scenarios = require('./url-review-scenarios');
const SD = require('./site-dependency');

const ORIGIN = 'https://qalabreview.com';

/** site-dependency sector → curated scenario vertical (#4279). Unmapped sectors use generic cold_safe. */
const SECTOR_VERTICAL = {
	saas: 'saas',
	'software-dev': 'saas',
	agency: 'b2b-lead-gen',
	'travel-agency': 'b2b-lead-gen',
	'tour-operator': 'b2b-lead-gen',
	lawyer: 'legal-professional',
	notary: 'legal-professional',
	accountant: 'legal-professional',
	// Lifestyle verticals (#4560) stay on generic cold_safe until dedicated scenario seeds land.
};

/** Lightweight stack / topic cues from public page text (homepage, About, jobs). */
const TOPIC_CUES = [
	{
		re: /\bstripe\b|\bcheckout\b|\bpayment.?intent\b/i,
		topic: 'checkout',
		findingIds: ['a11y-labels', 'seo-broken-links'],
	},
	{
		re: /\breact\b|\bnext\.?js\b|\bspa\b|\bvue\b|\bangular\b/i,
		topic: 'spa',
		findingIds: ['seo-title-missing', 'a11y-labels'],
	},
	{ re: /\boauth\b|\bsso\b|\bauth0\b|\bokta\b|\blogin\b/i, topic: 'auth', findingIds: ['sec-csp', 'a11y-labels'] },
	{ re: /\bwebhook\b|\bapi\b|\bgraphql\b|\brest\b/i, topic: 'api', findingIds: ['seo-broken-links', 'sec-csp'] },
	{
		re: /\bgtm\b|\bgoogle.?tag.?manager\b|\banalytics\b|\bcookie.?consent\b/i,
		topic: 'consent',
		findingIds: ['an-consent', 'an-reject'],
	},
	{ re: /\bllms?\.txt\b|\bai.?search\b|\bgeo\b|\brag\b/i, topic: 'geo', findingIds: ['geo-llms'] },
	{ re: /\bbooking\b|\breserv/i, topic: 'booking', findingIds: ['a11y-labels', 'seo-broken-links'] },
	{
		re: /\blead.?gen|\bdemo.?request|\bcontact.?form\b/i,
		topic: 'leads',
		findingIds: ['a11y-labels', 'seo-title-missing'],
	},
	{
		re: /\bshopify\b|\bwoocommerce\b|\bmagento\b|\badd.?to.?(bag|cart)\b|\bsize.?guide\b|\bvariant\b/i,
		topic: 'checkout',
		findingIds: ['a11y-labels', 'seo-broken-links'],
	},
	{
		re: /\bbotox\b|\bfiller\b|\blaser\b|\bmed.?spa\b|\baesthetic\b|\bestética\b|\bestetica\b/i,
		topic: 'booking',
		findingIds: ['a11y-labels', 'seo-broken-links'],
	},
	{
		re: /\bjewel|joyer|watch\b|\bengrav|\bcarat\b|\bring.?size\b/i,
		topic: 'checkout',
		findingIds: ['a11y-labels', 'seo-title-missing'],
	},
];

const norm = (s) =>
	String(s || '')
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();

const bare = (host) => {
	const s = String(host || '')
		.toLowerCase()
		.replace(/^https?:\/\//, '');
	const m = s.match(/^[^/:]+/);
	return (m ? m[0] : s).replace(/^www\./, '');
};

/** Map a site-dependency sector to a scenario vertical, or ''. */
function verticalForSector(sector) {
	const key = SD.matchSector(sector) || String(sector || '');
	const v = SECTOR_VERTICAL[key] || '';
	return scenarios.VERTICALS.includes(v) ? v : '';
}

/**
 * Topics from sector + optional page text. Returns { vertical, topics, findingIds, lane }.
 * lane is "findings" when open findings already exist; "topic" when we only have sector/stack cues.
 */
function topicsAround(prospect) {
	const p = prospect || {};
	const open = (p.findings || []).filter(
		(f) => f && f.title && (!f.verdict || f.verdict === 'fail' || f.verdict === 'risk')
	);
	if (open.length) {
		return {
			lane: 'findings',
			vertical: verticalForSector(p.sector),
			topics: [],
			findingIds: open.map((f) => String(f.key || f.id || '')).filter(Boolean),
		};
	}
	const text = [p.html, p.about, p.jobs, p.meta, p.name, p.sector].filter(Boolean).join('\n');
	const topics = [];
	const findingIds = [];
	for (const cue of TOPIC_CUES) {
		if (!cue.re.test(text)) continue;
		if (!topics.includes(cue.topic)) topics.push(cue.topic);
		for (const id of cue.findingIds) if (!findingIds.includes(id)) findingIds.push(id);
	}
	const vertical = verticalForSector(p.sector);
	if (!topics.length && p.sector) {
		const areas = SD.areasOf(SD.matchSector(p.sector)) || [];
		if (areas.includes('bookings') || areas.includes('checkout')) topics.push('booking');
		else if (areas.includes('leads')) topics.push('leads');
		else topics.push('edge-cases');
	}
	return { lane: 'topic', vertical, topics, findingIds };
}

/**
 * Whether a candidate host matches the prospect with at least two signals
 * (name token, city/country, or founder). Never accepts on a single token.
 */
function websiteMatch(candidate, signals) {
	const host = bare(candidate && candidate.host);
	if (!host || host.indexOf('.') < 0) return { ok: false, score: 0, reasons: [] };
	const page = norm([candidate.title, candidate.text, candidate.url].filter(Boolean).join(' '));
	const name = norm(signals && signals.name);
	const city = norm(signals && signals.city);
	const country = norm(signals && (signals.country || signals.cc));
	const founder = norm(signals && signals.founder);
	const reasons = [];
	if (name) {
		const tokens = name.split(/\s+/).filter((t) => t.length >= 3);
		const hit = tokens.filter((t) => page.includes(t) || host.includes(t.replace(/\s/g, '')));
		if (hit.length >= 1) reasons.push('name');
	}
	if (city && page.includes(city)) reasons.push('city');
	if (country && (page.includes(country) || host.endsWith('.' + country))) reasons.push('country');
	if (founder && page.includes(founder)) reasons.push('founder');
	const uniq = [...new Set(reasons)];
	return { ok: uniq.length >= 2, score: uniq.length, reasons: uniq, host };
}

/** Pick the best verified candidate host, or null. */
function pickWebsite(candidates, signals) {
	const ranked = (candidates || [])
		.map((c) => websiteMatch(c, signals))
		.filter((r) => r.ok)
		.sort((a, b) => b.score - a.score);
	return ranked[0] || null;
}

/** Hosts that are never the company site (directories, social, mail). */
const SKIP_HOSTS = new Set([
	'linkedin.com',
	'facebook.com',
	'instagram.com',
	'twitter.com',
	'x.com',
	'youtube.com',
	'crunchbase.com',
	'wikipedia.org',
	'google.com',
	'maps.google.com',
	'yelp.com',
	'github.com',
]);

const hostOfUrl = (url) => {
	try {
		return bare(new URL(String(url || '')).hostname);
	} catch {
		return '';
	}
};

/** Build a precise search query from prospect signals (no TLD guessing). */
function searchQuery(signals) {
	const s = signals || {};
	const parts = [];
	if (s.name) parts.push('"' + String(s.name).trim() + '"');
	if (s.city) parts.push(String(s.city).trim());
	else if (s.country || s.cc) parts.push(String(s.country || s.cc).trim());
	if (s.sector) parts.push(String(s.sector).trim());
	parts.push('official website');
	return parts.filter(Boolean).join(' ');
}

/** Map Brave/Tavily rows ({ title, url, description }) into websiteMatch candidates. */
function candidatesFromSearch(results) {
	return (results || [])
		.map((row) => {
			const host = hostOfUrl(row && row.url);
			if (!host || SKIP_HOSTS.has(host) || [...SKIP_HOSTS].some((d) => host.endsWith('.' + d))) return null;
			return {
				host,
				url: String((row && row.url) || ''),
				title: String((row && row.title) || ''),
				text: String((row && (row.description || row.content)) || ''),
			};
		})
		.filter(Boolean);
}

/**
 * Discover a website for a name-only prospect via an injected search function
 * (url-review-core webSearch / Brave then Tavily). Requires ≥2 matching signals.
 * searchFn: async (query) => [{ title, url, description }]
 */
async function discoverWebsite(signals, searchFn) {
	const s = signals || {};
	if (!s.name || typeof searchFn !== 'function') return null;
	const q = searchQuery(s);
	const rows = await searchFn(q);
	if (!rows || !rows.length) return null;
	return pickWebsite(candidatesFromSearch(rows), s);
}

/** Lifestyle sectors that need transactional or booking signals before a strong offer (#4560 Phase 2). */
const SIGNAL_SECTORS = new Set(['fashion', 'jewelry', 'aesthetics', 'optical']);

const ECOM_PLATFORM =
	/cdn\.shopify\.com|shopify|woocommerce|magento|prestashop|bigcommerce|vtex|nuvemshop|tiendanube|squarespace.?commerce|"@type"\s*:\s*"Product"|og:type["']?\s+content=["']product/i;
const ECOM_PATH =
	/\/(products?|collections?|shop|store|cart|checkout|bag|basket|tienda|productos?|carrito|loja|carrinho|warenkorb|kasse|panier|boutique|carrello|negozio)(\/|$|\?)/i;
const ECOM_CTA =
	/add to (cart|bag)|añadir al carrito|agregar al carrito|adicionar ao carrinho|in den warenkorb|ajouter au panier|aggiungi al carrello/i;

const BOOK_WIDGET =
	/calendly|treatwell|fresha|booksy|mindbody|acuityscheduling|doctolib|doctoralia|janeapp|zenoti|boulevard|simplybook|planity|shore\.com|phorest/i;
const BOOK_PATH =
	/\/(book|booking|appointment|consultation|schedule|cita|reservar?|agendar?|termin|buchen|rendez-vous|prendre-rdv|prenota|appuntamento)(\/|$|\?)/i;
const BOOK_FORM = /<form\b|wa\.me\/|api\.whatsapp\.com\/send|whatsapp/i;
const OPTICAL_EXTRA =
	/eye-?exam|graduaci[oó]n|exame de vista|sehtest|examen de vue|controllo della vista|virtual-?try-?on|try.?on/i;

const SOCIAL_ONLY = /(^|\.)(instagram|facebook|tiktok|linktr|beacons|carrd|bio|linkin\.bio|wa\.me)\./i;

const matchSignals = (blob, rules) => {
	const out = [];
	for (const [name, re] of rules) if (re.test(blob)) out.push(name);
	return out;
};

/**
 * Gate fashion/jewelry/aesthetics/optical on page signals (#4560).
 * pass + tier "primary" when transactional/booking cues exist; soft-downrank to tier "fallback"
 * (leads/lookbook pitch) when contacts exist but the site is brochure-only; reject social-only hosts.
 * Other sectors always pass.
 */
function evaluateSectorSignals(input) {
	const row = input || {};
	const sector = SD.matchSector(row.sector) || String(row.sector || '');
	const url = String(row.url || '');
	const host = bare(row.host || hostOfUrl(url));
	const links = Array.isArray(row.links) ? row.links.map(String) : [];
	const blob = [row.html, row.text, row.meta, url, links.join('\n')].filter(Boolean).join('\n');
	if (host && (SOCIAL_ONLY.test(host) || SKIP_HOSTS.has(host))) {
		return { pass: false, score: 0, matchedSignals: ['social-only'], tier: '', resolvedLane: '', sector };
	}
	if (!SIGNAL_SECTORS.has(sector)) {
		return { pass: true, score: 1, matchedSignals: [], tier: 'primary', resolvedLane: '', sector };
	}
	const ecom = matchSignals(blob, [
		['ecom-platform', ECOM_PLATFORM],
		['ecom-path', ECOM_PATH],
		['ecom-cta', ECOM_CTA],
	]);
	const book = matchSignals(blob, [
		['book-widget', BOOK_WIDGET],
		['book-path', BOOK_PATH],
		['book-form', BOOK_FORM],
		['optical-extra', OPTICAL_EXTRA],
	]);
	let matched = [];
	let primary = false;
	let resolvedLane = 'leads';
	if (sector === 'fashion' || sector === 'jewelry') {
		matched = ecom;
		primary = ecom.length > 0;
		resolvedLane = primary ? 'checkout' : 'leads';
	} else if (sector === 'aesthetics') {
		matched = book.filter((n) => n !== 'optical-extra');
		primary = matched.length > 0;
		resolvedLane = primary ? 'booking' : 'leads';
	} else if (sector === 'optical') {
		matched = [...new Set(ecom.concat(book))];
		primary = matched.length > 0;
		resolvedLane = ecom.length ? 'checkout' : primary ? 'booking' : 'leads';
	}
	if (primary) {
		return {
			pass: true,
			score: matched.length,
			matchedSignals: matched,
			tier: 'primary',
			resolvedLane,
			sector,
		};
	}
	// Brochure-only: soft-downrank — still offerable when contacts exist (offerFor decides).
	return {
		pass: true,
		score: 0,
		matchedSignals: [],
		tier: 'fallback',
		resolvedLane: 'leads',
		sector,
	};
}

/**
 * Cite rows for Instantly when we have no fail/risk findings: framed as sector/stack patterns,
 * never as "we found this on your live report".
 */
function topicCites(enrich, sector) {
	const e = enrich || topicsAround({});
	const vertical = e.vertical || '';
	const pick =
		(vertical && scenarios.pickColdScenarioForVertical(vertical, e.findingIds)) ||
		scenarios.pickColdScenario(e.findingIds) ||
		scenarios.pickColdScenarioFallback(vertical);
	if (!pick) return [];
	const sectorLabel = (SD.sectorOf(SD.matchSector(sector)) || {}).label || sector || 'your sector';
	const topic = (e.topics && e.topics[0]) || 'edge-cases';
	return [
		{
			area: 'Scenario',
			severity: 'medium',
			title: ('Common in ' + sectorLabel + ': ' + pick.consequence).slice(0, 140),
			key: pick.findingIds[0] || '',
			evidence: ('Pattern for ' + topic + ' sites — not a claim that we scored your Live Report.').slice(0, 280),
			topic: true,
		},
	];
}

/**
 * qalabreview landing when there is no Live Report id yet: outreach-new with topic/stack query hooks.
 * liveId wins and uses the live-report path shape (`/{host}` → worker resolves live card).
 */
function visualLandingUrl(host, opts) {
	const h = bare(host);
	if (!h) return '';
	const o = opts || {};
	if (o.liveId) return ORIGIN + '/' + encodeURIComponent(h);
	const q = new URLSearchParams({
		utm_source: 'qalabreview',
		utm_medium: 'email',
		utm_campaign: 'outreach-new',
		utm_content: h,
		url: h,
	});
	if (o.topic) q.set('topic', String(o.topic).slice(0, 40));
	if (o.stack) q.set('stack', String(o.stack).slice(0, 40));
	if (o.scenarioId) q.set('scenario', String(o.scenarioId).slice(0, 64));
	return ORIGIN + '/' + encodeURIComponent(h) + '?' + q.toString();
}

/**
 * Full enrich package for a company prospect row.
 * input: { host, sector, name, city, cc, findings, html, about, jobs, meta, liveId, candidates }
 */
function enrichProspect(input) {
	const row = input || {};
	const host = bare(row.host);
	const around = topicsAround(row);
	let resolvedHost = host;
	let website = null;
	if (!resolvedHost && Array.isArray(row.candidates) && row.candidates.length) {
		website = pickWebsite(row.candidates, {
			name: row.name,
			city: row.city,
			cc: row.cc,
			country: row.country,
			founder: row.founder,
		});
		if (website) resolvedHost = website.host;
	}
	const cites = around.lane === 'findings' ? [] : topicCites(around, row.sector);
	const pick =
		around.lane === 'findings'
			? scenarios.pickColdScenario(around.findingIds) ||
				(around.vertical && scenarios.pickColdScenarioForVertical(around.vertical, around.findingIds))
			: (around.vertical && scenarios.pickColdScenarioForVertical(around.vertical, around.findingIds)) ||
				scenarios.pickColdScenario(around.findingIds) ||
				scenarios.pickColdScenarioFallback(around.vertical);
	const landing = visualLandingUrl(resolvedHost, {
		liveId: row.liveId || '',
		topic: around.topics[0] || '',
		stack: around.vertical || '',
		scenarioId: (pick && pick.scenarioId) || '',
	});
	return {
		ok: !!(resolvedHost || around.topics.length),
		host: resolvedHost,
		website,
		lane: around.lane,
		vertical: around.vertical,
		topics: around.topics,
		findingIds: around.findingIds,
		cites,
		scenarioId: (pick && pick.scenarioId) || '',
		liveReportUrl: landing,
		hasLiveReport: !!row.liveId,
	};
}

module.exports = {
	ORIGIN,
	SECTOR_VERTICAL,
	TOPIC_CUES,
	SKIP_HOSTS,
	SIGNAL_SECTORS,
	bare,
	verticalForSector,
	topicsAround,
	websiteMatch,
	pickWebsite,
	searchQuery,
	candidatesFromSearch,
	discoverWebsite,
	evaluateSectorSignals,
	topicCites,
	visualLandingUrl,
	enrichProspect,
};
