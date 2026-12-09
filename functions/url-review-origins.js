'use strict';
/* Third-party origins watch (#4927, parent #4904). Pure: it reads only what the browser pass already observed on the
   visit: start.thirdParty.{scripts,frames} (hostnames the recorder saw load) and consent.before.cookies (cookies that
   were set before any choice, each with its domain). It never fetches, never probes, and never adds a request.

   summarizeOrigins(browser, site) -> {
     count,      distinct third-party hosts seen
     sites,      distinct registrable domains behind those hosts
     capped,     true when more hosts were seen than ORIGINS_CAP
     hosts: [{ host, scripts, frames, cookies }]   sorted by total seen, then host
   }
   A missing or empty browser pass gives count 0; the watch just has nothing to read yet. */
const { registrable } = require('./url-review-suffix');

const ORIGINS_CAP = 20;
const HOST = /^[a-z0-9.-]{1,253}$/;

function summarizeOrigins(browser, site) {
	const b = browser || {};
	const start = b.start || {};
	const seen = start.thirdParty || {};
	const cookies = (b.consent && b.consent.before && b.consent.before.cookies) || [];
	const own = registrable(String(site || '').toLowerCase());
	const rows = new Map();
	const row = (raw) => {
		const host = String(raw || '')
			.replace(/^\./, '')
			.toLowerCase();
		if (!HOST.test(host) || registrable(host) === own) return null;
		if (!rows.has(host)) rows.set(host, { host, scripts: 0, frames: 0, cookies: 0 });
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
	const list = [...rows.values()].sort(
		(x, y) => y.scripts + y.frames + y.cookies - (x.scripts + x.frames + x.cookies) || x.host.localeCompare(y.host)
	);
	const sites = new Set(list.map((r) => registrable(r.host)));
	return {
		count: list.length,
		sites: sites.size,
		capped: list.length > ORIGINS_CAP,
		hosts: list.slice(0, ORIGINS_CAP),
	};
}

module.exports = { summarizeOrigins, ORIGINS_CAP };
