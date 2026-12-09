'use strict';

/* Cyber/security fix-diff pack builders (#4854 / #4868). Wired from url-review-fix-diff-wire. */

const hstsFixDiff = require('./url-review-fix-diff-hsts');

const DEFAULT_CYBER_KEYS = ['sec-hsts', 'sec-dmarc'];

function packFindingId(finding) {
	if (!finding || typeof finding !== 'object') return '';
	const id = String(finding.id || '').trim();
	if (id) return id;
	return String(finding.key || finding.id || '').trim();
}

function dmarcDnsRow(fixkit, host) {
	const dns = Array.isArray(fixkit && fixkit.dns) ? fixkit.dns : [];
	const name = '_dmarc.' + String(host || '').replace(/^www\./, '');
	const direct = dns.find((item) => String(item.name || '').toLowerCase() === name.toLowerCase());
	if (direct && direct.value) return direct;
	return dns.find((item) => /^_dmarc\./i.test(String(item.name || '')) && item.value);
}

function packForSecHsts(finding, ctx) {
	const fixkit = (ctx && ctx.fixkit) || {};
	const built = hstsFixDiff.buildHstsFixDiff(fixkit, { technologies: ctx.technologies });
	if (!built.after || !built.after.trim()) return null;
	const note =
		'Queued from review finding sec-hsts (#4854 / #4868). ' +
		built.confidenceNote.slice(0, 180);
	return {
		kind: 'git',
		findingId: packFindingId(finding) || 'sec-hsts',
		path: built.path,
		before: '',
		after: built.after,
		host: ctx.host,
		reportId: ctx.reportId,
		url: ctx.origin,
		note,
	};
}

function packForSecDmarc(finding, ctx) {
	const row = dmarcDnsRow(ctx.fixkit, ctx.host);
	if (!row || !String(row.value || '').trim()) return null;
	const after =
		'; Add or replace this TXT at your DNS host (not in the web repo).\n' +
		row.name +
		' ' +
		(row.type || 'TXT') +
		' "' +
		String(row.value).trim() +
		'"\n';
	return {
		kind: 'git',
		findingId: packFindingId(finding) || 'sec-dmarc',
		path: 'dns/dmarc.txt',
		before: '',
		after,
		host: ctx.host,
		reportId: ctx.reportId,
		url: ctx.origin,
		note: 'Queued from review finding sec-dmarc (#4854).',
	};
}

const PACK_BUILDERS = {
	'sec-hsts': packForSecHsts,
	'sec-dmarc': packForSecDmarc,
};

module.exports = {
	DEFAULT_CYBER_KEYS,
	PACK_BUILDERS,
	packForSecHsts,
	packForSecDmarc,
};