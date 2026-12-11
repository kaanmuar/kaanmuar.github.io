'use strict';

/**
 * Finding-level watch alerts beyond the overall score (#4811). Pure helpers, no I/O.
 *
 * deltaGate in url-review-watch-schedule.js merges these reasons with the score and area drops:
 *   - { code: 'key', group, key, title, verdict, was }  a high-value finding newly fails or is at risk (or went
 *     risk -> fail): new secrets, subdomain takeover or dangling DNS, TLS regressions.
 *   - { code: 'payment', before, now }  the payment-script inventory finding changed. The signature is a short
 *     hash of the finding's pages and its evidence, which lists the script count, hosts and SRI/CSP counts, so a
 *     new or removed script host or a dropped integrity hash changes it even when the verdict stays "pass".
 */

const crypto = require('crypto');

const MAX_KEY_REASONS = 5;

// Order matters only for readability. `test` runs against the finding key.
const GROUPS = [
	{ group: 'secrets', test: /^sec-secrets$/ },
	{ group: 'secrets', test: /^sec-leak(?:-\d+)?$/ },
	{ group: 'takeover', test: /^sec-subdomain-(?:takeover|dangling)$/ },
	{ group: 'tls', test: /^sec-(?:tls|tls-protocol|tls-legacy|tls-cipher|tls-chain|cert-anomaly)$/ },
];

const PAYMENT_KEY = 'sec-payment-scripts';

function groupOf(key) {
	const k = String(key || '');
	const hit = GROUPS.find((entry) => entry.test.test(k));
	return hit ? hit.group : '';
}

function findingsOf(report) {
	const list = report && report.insights && report.insights.findings;
	return Array.isArray(list) ? list : [];
}

function isOpen(item) {
	return !!item && (item.verdict === 'fail' || item.verdict === 'risk');
}

/** Open (fail or risk) findings by key; when a key repeats, the worse verdict wins. */
function openByKey(report) {
	const map = new Map();
	findingsOf(report).forEach((item) => {
		if (!item || !item.key || !isOpen(item)) return;
		const old = map.get(item.key);
		if (!old || (old.verdict === 'risk' && item.verdict === 'fail')) map.set(item.key, item);
	});
	return map;
}

/**
 * High-value findings that are new or worse since `before`. `before` and `after` are stored reports (the
 * `report` of a url_reviews record). Returns [] when either side has no findings.
 */
function keyReasons(before, after) {
	if (!findingsOf(before).length && !findingsOf(after).length) return [];
	const was = openByKey(before);
	const is = openByKey(after);
	const out = [];
	is.forEach((item, key) => {
		const group = groupOf(key);
		if (!group) return;
		const old = was.get(key);
		if (old && !(old.verdict === 'risk' && item.verdict === 'fail')) return;
		out.push({
			code: 'key',
			group,
			key,
			title: String(item.title || key),
			verdict: item.verdict,
			was: old ? old.verdict : '',
		});
	});
	return out.slice(0, MAX_KEY_REASONS);
}

function paymentFinding(report) {
	return findingsOf(report).find((item) => item && item.key === PAYMENT_KEY) || null;
}

/**
 * Short signature of the payment-script inventory in a report, or '' when the report has no such finding.
 * Same pages and same evidence give the same signature; page order does not matter.
 */
function paymentSignature(report) {
	const item = paymentFinding(report);
	if (!item) return '';
	const evidence = typeof item.evidence === 'string' ? item.evidence : JSON.stringify(item.evidence || '');
	const pages = (Array.isArray(item.pages) ? item.pages : []).map(String).sort();
	return crypto
		.createHash('sha1')
		.update(pages.join('\n') + '\n--\n' + evidence.replace(/\s+/g, ' ').trim())
		.digest('hex')
		.slice(0, 12);
}

/**
 * A payment-script change reason when both reports carry the inventory finding and its signature differs.
 * A first sighting of the finding is left to the "fresh" reason (it only fires when the finding is risky).
 */
function paymentReason(before, after) {
	const was = paymentSignature(before);
	const now = paymentSignature(after);
	if (!was || !now || was === now) return null;
	return { code: 'payment', before: was, now };
}

/** All finding-level reasons for one watch comparison. */
function findingReasons(before, after) {
	const reasons = keyReasons(before, after);
	const payment = paymentReason(before, after);
	if (payment) reasons.push(payment);
	return reasons;
}

module.exports = {
	GROUPS,
	PAYMENT_KEY,
	MAX_KEY_REASONS,
	groupOf,
	keyReasons,
	paymentSignature,
	paymentReason,
	findingReasons,
};
