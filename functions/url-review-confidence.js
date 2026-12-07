/**
 * Finding confidence tiers and false-positive feedback for URL Review (#4694).
 *
 * A tier says how much to trust a finding. It never changes a score: scoreFindings() in url-review-insights.js
 * reads verdict and severity only.
 *   confirmed  a threat-intelligence list or a direct observation proves it (Safe Browsing, exposed files, leaked secrets)
 *   likely     a deterministic check on observed data (DNS, TLS, status codes, axe-core rules, lab metrics, a matched version)
 *   heuristic  inferred from a missing signal, a header policy gap, a pattern or a judgement call
 * Feedback rows hold the rule id, the feedback type and a hash of the host. No email, name or URL is stored.
 */
'use strict';

const crypto = require('crypto');

const TIERS = ['confirmed', 'likely', 'heuristic'];
const DEFAULT_TIER = 'heuristic';
const FEEDBACK_TYPES = ['false_positive', 'wont_fix', 'helpful', 'mute'];
const DOMAIN_SCOPED_TYPES = ['mute', 'wont_fix'];

// Rule key families. The longest family that matches the whole key, or the key up to a '-' boundary, wins, so
// 'sec-exposed-locked' (likely) beats 'sec-exposed' (confirmed) and 'sec-leak-3' falls under 'sec-leak'.
// A key that matches no family is a heuristic: a new rule never claims more certainty than it has earned.
const MAPPING = {
	confirmed: [
		'sec-safebrowsing',
		'sec-threatlists',
		'sec-linked',
		'sec-feodo',
		'sec-drop',
		'sec-blocklist',
		'sec-backdoored',
		'sec-exposed',
		'sec-leak',
	],
	likely: [
		'sec-exposed-locked',
		'sec-kev',
		'sec-osv',
		'sec-libraries',
		'sec-secrets',
		'sec-version',
		'sec-wordpress',
		'sec-seo-spam',
		'sec-breach-news',
		'sec-cert-anomaly',
		'sec-lookalike',
		'sec-tls',
		'sec-http',
		'sec-mixed',
		'sec-domain-expiry',
		'sec-domain-lock',
		'sec-dmarc',
		'sec-spf',
		'sec-dkim-revoked',
		'sec-dkim-weak',
		'sec-dkim-short',
		'sec-mta-sts',
		'sec-tlsrpt',
		'sec-caa',
		'sec-dnssec',
		'sec-bimi',
		'a11y-alt',
		'a11y-contrast',
		'a11y-frames',
		'a11y-h1',
		'a11y-lang',
		'a11y-main',
		'a11y-reflow',
		'a11y-targets',
		'a11y-labels',
		'a11y-tabindex',
		'a11y-zoom',
		'a11y-axtree',
		'ax',
		'pf-lcp',
		'pf-cls',
		'pf-tbt',
		'pf-cwv',
		'pf-field',
		'pf-lighthouse',
		'pf-weight',
		'pf-failed',
		'pf-home',
		'pf-blocking',
		'pf-cache',
		'pf-slow',
		'pf-console',
		'pf-img-format',
		'pf-img-size',
		'pf-img-lazy',
		'seo-noindex',
		'seo-canonical',
		'seo-title-missing',
		'seo-description-missing',
		'seo-duplicate-titles',
		'seo-duplicate-descriptions',
		'seo-broken-links',
		'seo-blocked-links',
		'seo-internal-redirects',
		'seo-redirect-chain',
		'seo-external-http',
		'seo-external-moved',
		'seo-sitemap',
		'seo-hreflang',
		'seo-viewport',
		'seo-title-length',
		'seo-schema-parse',
		'an-duplicate',
		'an-gtm',
		'an-ua',
		'an-pii',
	],
};

const LOOKUP = new Map();
TIERS.forEach((tier) => {
	(MAPPING[tier] || []).forEach((family) => LOOKUP.set(family, tier));
});

/** Tier of a rule key such as 'sec-leak-2' or 'sec-csp'; heuristic when no family matches. */
function tierFor(key) {
	let probe = String(key || '')
		.trim()
		.toLowerCase();
	while (probe) {
		if (LOOKUP.has(probe)) return LOOKUP.get(probe);
		const cut = probe.lastIndexOf('-');
		if (cut < 0) break;
		probe = probe.slice(0, cut);
	}
	return DEFAULT_TIER;
}

function isTier(value) {
	return TIERS.indexOf(value) !== -1;
}

/** Rule id as stored with feedback: the finding key, lowercased, letters, digits and dashes only. */
function ruleIdOf(value) {
	const id = String(value || '')
		.trim()
		.toLowerCase();
	return /^[a-z0-9][a-z0-9-]{1,63}$/.test(id) ? id : '';
}

/** Hash of the host, without a leading www., so feedback can group by site without keeping the site. */
function domainHash(host) {
	const bare = String(host || '')
		.trim()
		.toLowerCase()
		.replace(/^www\./, '')
		.replace(/\.$/, '');
	return bare ? crypto.createHash('sha256').update('url-review-feedback:' + bare).digest('hex').slice(0, 32) : '';
}

/** The three fields a request may carry. Anything else in the body is dropped. */
function readFeedback(body) {
	const input = body || {};
	const ruleId = ruleIdOf(input.ruleId || input.rule_id);
	const type = String(input.feedbackType || input.feedback_type || '')
		.trim()
		.toLowerCase();
	if (!ruleId || FEEDBACK_TYPES.indexOf(type) === -1) return null;
	return { ruleId, feedbackType: type };
}

function isDomainScoped(type) {
	return DOMAIN_SCOPED_TYPES.indexOf(type) !== -1;
}

/** Hash of the signed-in owner; never stored in plain text. */
function ownerHash(email) {
	const bare = String(email || '')
		.trim()
		.toLowerCase();
	return bare ? crypto.createHash('sha256').update('url-review-feedback-owner:' + bare).digest('hex').slice(0, 32) : '';
}

/** One vote per review and rule, so a changed mind replaces the earlier vote instead of adding a second. */
function docIdFor(reviewId, ruleId) {
	return crypto
		.createHash('sha256')
		.update('url-review-feedback:' + String(reviewId) + ':' + ruleId)
		.digest('hex')
		.slice(0, 40);
}

/** Mute and won't-fix persist per owner, rule and site (domain_hash on the row). */
function docIdForDomain(ruleId, host, email) {
	const domain = domainHash(host);
	const owner = ownerHash(email);
	if (!domain || !owner || !ruleId) return '';
	return crypto
		.createHash('sha256')
		.update('url-review-feedback-domain:' + owner + ':' + domain + ':' + ruleId)
		.digest('hex')
		.slice(0, 40);
}

function docIdForStore(parsed, context) {
	const ctx = context || {};
	if (isDomainScoped(parsed.feedbackType)) return docIdForDomain(parsed.ruleId, ctx.host, ctx.email);
	return docIdFor(ctx.reviewId, parsed.ruleId);
}

function findingRuleIds(findings) {
	const keys = [];
	const seen = new Set();
	(findings || []).forEach((item) => {
		const id = ruleIdOf(item && item.key);
		if (!id || seen.has(id)) return;
		seen.add(id);
		keys.push(id);
	});
	return keys;
}

function recordFrom(parsed, context) {
	const ctx = context || {};
	const row = {
		rule_id: parsed.ruleId,
		feedback_type: parsed.feedbackType,
		domain_hash: domainHash(ctx.host),
		confidence: isTier(ctx.confidence) ? ctx.confidence : tierFor(parsed.ruleId),
		lang: String(ctx.lang || 'en')
			.toLowerCase()
			.slice(0, 5),
		createdAt: ctx.now || new Date().toISOString(),
	};
	if (isDomainScoped(parsed.feedbackType)) row.owner_hash = ownerHash(ctx.email);
	return row;
}

/** Stub numerator for a future false-positive-rate signal; scores stay unchanged until ranking consumes it. */
function fprStubRate(entry) {
	const signal = entry.false_positive + entry.mute;
	const denom = entry.false_positive + entry.mute + entry.helpful + entry.wont_fix;
	return denom ? Math.round((signal / denom) * 1000) / 1000 : 0;
}

/** Per rule: votes, false positives and the false-positive share, to find the rules that need tuning. */
function ruleStats(rows) {
	const stats = {};
	(rows || []).forEach((row) => {
		const id = ruleIdOf(row && row.rule_id);
		if (!id || FEEDBACK_TYPES.indexOf(row.feedback_type) === -1) return;
		const entry = stats[id] || (stats[id] = { total: 0, false_positive: 0, wont_fix: 0, helpful: 0, mute: 0, rate: 0, fprStub: 0 });
		entry.total += 1;
		entry[row.feedback_type] += 1;
	});
	Object.keys(stats).forEach((id) => {
		const entry = stats[id];
		entry.rate = Math.round((entry.false_positive / entry.total) * 1000) / 1000;
		entry.fprStub = fprStubRate(entry);
	});
	return stats;
}

module.exports = {
	TIERS,
	DEFAULT_TIER,
	FEEDBACK_TYPES,
	DOMAIN_SCOPED_TYPES,
	MAPPING,
	tierFor,
	isTier,
	ruleIdOf,
	domainHash,
	ownerHash,
	isDomainScoped,
	readFeedback,
	docIdFor,
	docIdForDomain,
	docIdForStore,
	findingRuleIds,
	recordFrom,
	fprStubRate,
	ruleStats,
};
