'use strict';
/* Third-party origins watch (#4927 / finding wire #4932, parent #4904). Pure: it reads only what the browser pass
   already observed on the visit: start.thirdParty.{scripts,frames}, consent.before.cookies, and
   consent.before.storage (non-empty local/session storage on third-party frames). It never fetches,
   never probes, and never adds a request.

   summarizeOrigins(browser, site) -> {
     count, sites, capped, hosts: [{ host, scripts, frames, cookies, storage }]
   }
   findings(origins, add, opts) raises an-origins / an-origins-cookies / an-origins-storage from that summary. */
const { say, some, english } = require('./url-review-findings-en');
const { registrable } = require('./url-review-suffix');
const captureLane = require('./url-review-capture-lane-extract');

const ORIGINS_CAP = 20;
const HOST = /^[a-z0-9.-]{1,253}$/;
/** Outside hosts before we call the visit busy for the visitor. */
const ORIGINS_RISK_AT = 5;
/** Outside hosts that set cookies before a choice before we raise the cookie finding. */
const COOKIE_HOSTS_RISK_AT = 2;
/** Outside hosts with frame storage before a choice before we raise the storage finding. */
const STORAGE_HOSTS_RISK_AT = 2;

function summarizeOrigins(browser, site) {
	const b = browser || {};
	const start = b.start || {};
	const seen = start.thirdParty || {};
	const cookies = (b.consent && b.consent.before && b.consent.before.cookies) || [];
	const storage = (b.consent && b.consent.before && b.consent.before.storage) || [];
	const own = registrable(String(site || '').toLowerCase());
	const rows = new Map();
	const row = (raw) => {
		const host = String(raw || '')
			.replace(/^\./, '')
			.toLowerCase();
		if (!HOST.test(host) || registrable(host) === own) return null;
		if (!rows.has(host)) rows.set(host, { host, scripts: 0, frames: 0, cookies: 0, storage: 0 });
		return rows.get(host);
	};
	(seen.scripts || []).forEach((host) => {
		const r = row(host);
		if (r) r.scripts += 1;
	});
	(seen.frames || []).forEach((host) => {
		const r = row(host);
		if (r) r.frames += 1;
	});
	cookies.forEach((cookie) => {
		if (!cookie || !cookie.third) return;
		const r = row(cookie.domain);
		if (r) r.cookies += 1;
	});
	storage.forEach((entry) => {
		if (!entry || !entry.third) return;
		const r = row(entry.domain);
		if (r) r.storage += 1;
	});
	const weight = (r) => r.scripts + r.frames + r.cookies + r.storage;
	const list = [...rows.values()].sort((x, y) => weight(y) - weight(x) || x.host.localeCompare(y.host));
	const sites = new Set(list.map((r) => registrable(r.host)));
	return {
		count: list.length,
		sites: sites.size,
		capped: list.length > ORIGINS_CAP,
		hosts: list.slice(0, ORIGINS_CAP),
	};
}

function hostList(hosts) {
	return some(
		(hosts || []).map((row) => row.host),
		4
	);
}

/** Emit Analytics findings from a summarizeOrigins() result. No-op when nothing was observed. */
function findings(origins, add, opts) {
	if (typeof add !== 'function') return { keys: [] };
	const report = origins || {};
	const hosts = report.hosts || [];
	if (!report.count) return { keys: [] };
	const options = opts || {};
	const banner = options.banner || say('an.banner.none');
	const emitted = [];
	let bundleNote = captureLane.evidenceSuffix(options.captureBundle, 'privacy');
	const withBundle = (text) => {
		if (!bundleNote) return text;
		const suffix = bundleNote;
		bundleNote = '';
		return english(text) + suffix;
	};
	const sitesLabel = say(report.sites === 1 ? 'an-origins.sites_one' : 'an-origins.sites_other', {
		n: report.sites,
	});

	if (report.count >= ORIGINS_RISK_AT) {
		add(
			'Analytics',
			'risk',
			report.count >= ORIGINS_RISK_AT * 2 ? 'medium' : 'low',
			'an-origins',
			say('an-origins.title', { n: report.count }),
			withBundle(say('an-origins.evidence', { n: report.count, sites: sitesLabel, list: hostList(hosts) })),
			say('an-origins.fix'),
			{
				effort: 'hours',
				cases: ['AN-01', 'PR-03'],
				count: report.count,
				hosts: hosts.map((row) => row.host),
			}
		);
		emitted.push('an-origins');
	} else {
		add(
			'Analytics',
			'pass',
			'info',
			'an-origins',
			say('an-origins.pass.title'),
			say(report.count === 1 ? 'an-origins.pass.evidence_one' : 'an-origins.pass.evidence_other', {
				n: report.count,
				list: hostList(hosts),
			}),
			'',
			{ cases: ['AN-01', 'PR-03'], count: report.count }
		);
		emitted.push('an-origins');
	}

	const cookieHosts = hosts.filter((row) => row.cookies > 0);
	if (cookieHosts.length >= COOKIE_HOSTS_RISK_AT) {
		add(
			'Analytics',
			'risk',
			'medium',
			'an-origins-cookies',
			say('an-origins-cookies.title', { n: cookieHosts.length }),
			say('an-origins-cookies.evidence', { banner, list: hostList(cookieHosts) }),
			say('an-origins-cookies.fix'),
			{
				effort: 'hours',
				cases: ['AN-01', 'PR-03'],
				count: cookieHosts.length,
				hosts: cookieHosts.map((row) => row.host),
			}
		);
		emitted.push('an-origins-cookies');
	} else if (cookieHosts.length) {
		add(
			'Analytics',
			'pass',
			'info',
			'an-origins-cookies',
			say('an-origins-cookies.pass.title'),
			say(
				cookieHosts.length === 1 ? 'an-origins-cookies.pass.evidence_one' : 'an-origins-cookies.pass.evidence_other',
				{ banner, n: cookieHosts.length }
			),
			'',
			{ cases: ['AN-01', 'PR-03'], count: cookieHosts.length }
		);
		emitted.push('an-origins-cookies');
	}

	const storageHosts = hosts.filter((row) => row.storage > 0);
	if (storageHosts.length >= STORAGE_HOSTS_RISK_AT) {
		add(
			'Analytics',
			'risk',
			'medium',
			'an-origins-storage',
			say('an-origins-storage.title', { n: storageHosts.length }),
			say('an-origins-storage.evidence', { banner, list: hostList(storageHosts) }),
			say('an-origins-storage.fix'),
			{
				effort: 'hours',
				cases: ['AN-01', 'PR-03'],
				count: storageHosts.length,
				hosts: storageHosts.map((row) => row.host),
			}
		);
		emitted.push('an-origins-storage');
	} else if (storageHosts.length) {
		add(
			'Analytics',
			'pass',
			'info',
			'an-origins-storage',
			say('an-origins-storage.pass.title'),
			say(
				storageHosts.length === 1
					? 'an-origins-storage.pass.evidence_one'
					: 'an-origins-storage.pass.evidence_other',
				{ banner, n: storageHosts.length }
			),
			'',
			{ cases: ['AN-01', 'PR-03'], count: storageHosts.length }
		);
		emitted.push('an-origins-storage');
	}

	return { keys: emitted };
}

module.exports = {
	summarizeOrigins,
	findings,
	ORIGINS_CAP,
	ORIGINS_RISK_AT,
	COOKIE_HOSTS_RISK_AT,
	STORAGE_HOSTS_RISK_AT,
};