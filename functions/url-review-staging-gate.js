'use strict';

/* What a staging / pre-prod review leaves out or tones down (#4713, spec .cursor/handoffs/4695-staging-credentials-spec.md).
   A staging review is never published to Live Reports, never starts owner outreach, never feeds the threat map, the
   fix-diff desk or IndexNow, and is kept 72 hours instead of a year. Preview hosts are noisy for reputation checks, so
   lookalike and Google Business Profile findings are dropped, threat and block lists are never a critical verdict, and
   mail authentication is information only. Every deliverable carries the STAGING / PRE-PROD mark. */

const WATERMARK = 'STAGING / PRE-PROD';
const RETAIN_MS = 72 * 60 * 60 * 1000;

const DROP = /^(sec-lookalike|local-[a-z0-9-]+)$/;
const THREAT = /^(sec-safebrowsing|sec-threatlists|sec-feodo|sec-drop|sec-linked-script|sec-blocklist(-[a-z0-9-]+)?)$/;
const MAIL = /^sec-(spf|dmarc|dkim|mta-sts|tlsrpt|bimi)(-[a-z0-9-]+)?$/;
const RANK = ['info', 'low', 'medium', 'high', 'critical'];

function isStaging(record) {
	const row = record || {};
	return row.staging === true || !!(row.report && row.report.staging);
}

// 'drop', the highest severity a staging finding keeps ('low' or 'info'), or '' when the finding is unchanged.
function findingRule(key) {
	const name = String(key || '');
	if (DROP.test(name)) return 'drop';
	if (THREAT.test(name)) return 'low';
	if (MAIL.test(name)) return 'info';
	return '';
}

function capSeverity(severity, cap) {
	const at = RANK.indexOf(String(severity || ''));
	const top = RANK.indexOf(cap);
	return at === -1 || top === -1 || at <= top ? severity : cap;
}

// The severity a staging finding is added with, or null when it is left out.
function stagingSeverity(key, severity) {
	const rule = findingRule(key);
	if (rule === 'drop') return null;
	return rule ? capSeverity(severity, rule) : severity;
}

function retainMs(record, defaultMs) {
	return isStaging(record) ? Math.min(RETAIN_MS, defaultMs) : defaultMs;
}

module.exports = {
	WATERMARK,
	RETAIN_MS,
	isStaging,
	findingRule,
	capSeverity,
	stagingSeverity,
	retainMs,
};
