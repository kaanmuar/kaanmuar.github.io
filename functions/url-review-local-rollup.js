'use strict';

/* Multi-location / agency Local QA rollup (#5193, parent #5186). Pure helpers: matrix of local finding
   keys and NAP/UTM consistency across branch hosts. Keys, verdicts, and place IDs only — never Places or
   site copy from mismatch fields (Maps Platform terms; white-label exports). */

const localProfile = require('./url-review-local');

const MAX_HOSTS = 200;
const KEYS = ['local-profile', 'local-status', 'local-website', 'local-nap', 'local-hours', 'local-utm'];
const NAP_FIELDS = ['name', 'phone', 'address', 'hours'];
const VERDICT_RANK = { fail: 3, risk: 2, person: 1 };

function bareHost(host) {
	return String(host || '')
		.trim()
		.toLowerCase()
		.replace(/^https?:\/\//, '')
		.replace(/^www\./, '')
		.split(/[/?#]/)[0]
		.split(':')[0];
}

function reportOf(item) {
	if (!item || typeof item !== 'object') return null;
	if (item.insights && Array.isArray(item.insights.findings)) return item;
	if (item.report && item.report.insights) return item.report;
	return null;
}

function hostOf(item, report) {
	return bareHost(
		(report && report.host) ||
			item.host ||
			(item.report && item.report.host) ||
			(item.sweep && item.sweep.host) ||
			''
	);
}

function reportIdOf(item) {
	return String(item.id || (item.report && item.report.id) || '')
		.replace(/[^A-Za-z0-9]/g, '')
		.slice(0, 40);
}

function findingsLocal(report, stored) {
	if (stored && Array.isArray(stored.issues) && stored.issues.length) {
		return stored.issues
			.filter((row) => row && KEYS.includes(row.key))
			.map((row) => ({
				key: row.key,
				verdict: row.verdict || '',
				severity: String(row.severity || '').slice(0, 12),
			}));
	}
	const findings =
		report && report.insights && Array.isArray(report.insights.findings) ? report.insights.findings : [];
	return findings
		.filter((row) => row && /^local-/.test(row.key || ''))
		.map((row) => ({
			key: row.key,
			verdict: row.verdict || '',
			severity: String(row.severity || '').slice(0, 12),
		}));
}

function napFieldKeys(mismatch) {
	if (!mismatch || typeof mismatch !== 'object') return [];
	const out = [];
	if (mismatch.name) out.push('name');
	if (mismatch.phone) out.push('phone');
	if (mismatch.address) out.push('address');
	if (Array.isArray(mismatch.hours) && mismatch.hours.length) out.push('hours');
	return out;
}

function extrasLocal(report) {
	return report && report.extras && report.extras.local && report.extras.local.ok !== false
		? report.extras.local
		: report && report.extras && report.extras.local
			? report.extras.local
			: null;
}

function utmFromExtras(extras) {
	if (!extras || !extras.website || typeof extras.website !== 'object') return null;
	return extras.website.utm === true ? true : extras.website.utm === false ? false : null;
}

function worstVerdict(issues) {
	let worst = '';
	let rank = 0;
	(issues || []).forEach((row) => {
		const n = VERDICT_RANK[row.verdict] || 0;
		if (n > rank) {
			rank = n;
			worst = row.verdict;
		}
	});
	return worst;
}

function hostRow(item) {
	const report = reportOf(item);
	const stored = item.local && typeof item.local === 'object' ? item.local : null;
	const host = hostOf(item, report);
	if (!host) return null;
	const extras = extrasLocal(report);
	const issues = findingsLocal(report, stored);
	const profile =
		stored && typeof stored.profile === 'boolean'
			? stored.profile
			: !!(extras && extras.placeId) ||
				issues.some((row) => row.key === 'local-profile' && row.verdict === 'pass');
	const placeId = extras && extras.placeId ? String(extras.placeId).slice(0, 200) : '';
	const napFields = napFieldKeys(extras && extras.mismatch);
	const utmTag = utmFromExtras(extras);
	const utmRisk = issues.some((row) => row.key === 'local-utm' && (row.verdict === 'risk' || row.verdict === 'fail'));
	return {
		host,
		reportId: reportIdOf(item),
		placeId,
		profile,
		matchBy: extras && extras.by ? String(extras.by).slice(0, 12) : '',
		worst: worstVerdict(issues),
		issues,
		napFields,
		utm: utmTag,
		utmRisk,
	};
}

function byKeyMatrix(hosts) {
	const out = {};
	KEYS.forEach((key) => {
		out[key] = { count: 0, fail: 0, risk: 0, hosts: [] };
	});
	(hosts || []).forEach((row) => {
		if (!row || !row.host) return;
		const seen = new Set();
		(row.issues || []).forEach((issue) => {
			if (!issue || !KEYS.includes(issue.key)) return;
			if (issue.verdict !== 'fail' && issue.verdict !== 'risk' && issue.verdict !== 'person') return;
			const slot = out[issue.key];
			if (!seen.has(issue.key)) {
				seen.add(issue.key);
				slot.count += 1;
				slot.hosts.push(row.host);
			}
			if (issue.verdict === 'fail') slot.fail += 1;
			else if (issue.verdict === 'risk') slot.risk += 1;
		});
		if (!row.profile && !seen.has('local-profile')) {
			const slot = out['local-profile'];
			slot.count += 1;
			slot.hosts.push(row.host);
			slot.risk += 1;
		}
	});
	Object.keys(out).forEach((key) => {
		out[key].hosts.sort((a, b) => a.localeCompare(b));
	});
	return out;
}

function napDrift(hosts) {
	const withProfile = (hosts || []).filter((row) => row && row.profile);
	const drifted = withProfile.filter((row) => row.napFields && row.napFields.length);
	const fields = {};
	NAP_FIELDS.forEach((name) => {
		fields[name] = drifted.filter((row) => row.napFields.includes(name)).length;
	});
	return {
		locations: (hosts || []).length,
		withProfile: withProfile.length,
		withDrift: drifted.length,
		fields,
		consistent: withProfile.length > 0 && drifted.length === 0,
	};
}

function utmDrift(hosts) {
	const tagged = (hosts || []).filter((row) => row && row.utm === true);
	const missingTag = (hosts || []).filter(
		(row) => row && row.profile && (row.utm === false || row.utmRisk)
	);
	const withSignal = (hosts || []).filter((row) => row && row.profile && row.utm != null);
	const allTagged = withSignal.length > 0 && withSignal.every((row) => row.utm === true && !row.utmRisk);
	const noneTagged = withSignal.length > 0 && withSignal.every((row) => row.utm === false || row.utmRisk);
	return {
		locations: (hosts || []).length,
		tagged: tagged.length,
		missing: missingTag.length,
		consistent: allTagged || noneTagged || withSignal.length === 0,
	};
}

/** Roll up saved reports or url_review rows into a white-label Local QA matrix. */
function rollup(reports, options) {
	const max = Math.min((options && options.max) || MAX_HOSTS, MAX_HOSTS);
	const rows = (Array.isArray(reports) ? reports : [])
		.map(hostRow)
		.filter(Boolean)
		.slice(0, max)
		.sort((a, b) => a.host.localeCompare(b.host));
	return {
		hosts: rows,
		byKey: byKeyMatrix(rows),
		napDrift: napDrift(rows),
		utmDrift: utmDrift(rows),
	};
}

function wantedIds(ids) {
	return [
		...new Set(
			(Array.isArray(ids) ? ids : [])
				.map((id) =>
					String(id || '')
						.replace(/[^A-Za-z0-9]/g, '')
						.slice(0, 40)
				)
				.filter(Boolean)
		),
	];
}

/** Pick url_review records by explicit report ids or the newest paid row per host. */
function pick(records, watchedHosts, options) {
	const opts = options || {};
	const max = Math.min(opts.max || MAX_HOSTS, MAX_HOSTS);
	const reportIds = wantedIds(opts.reportIds);
	if (reportIds.length) {
		const want = new Set(reportIds);
		return (Array.isArray(records) ? records : [])
			.filter((rec) => rec && want.has(String(rec.id || '').slice(0, 40)))
			.slice(0, max);
	}
	const hosts = (Array.isArray(watchedHosts) ? watchedHosts : []).map(bareHost).filter(Boolean);
	const watchSet = new Set(hosts);
	const latest = new Map();
	(Array.isArray(records) ? records : []).forEach((rec) => {
		if (!rec || rec.paid !== true || rec.status === 'stopped' || !rec.report) return;
		const host = bareHost(rec.report.host || rec.host);
		if (!host) return;
		if (watchSet.size && !watchSet.has(host)) return;
		const at = String(rec.report.fetchedAt || rec.createdAt || '');
		const prior = latest.get(host);
		if (!prior || at > String(prior.report.fetchedAt || prior.createdAt || '')) latest.set(host, rec);
	});
	if (watchSet.size) {
		watchSet.forEach((host) => {
			if (!latest.has(host)) latest.set(host, { id: '', report: { host }, local: null });
		});
	}
	return Array.from(latest.values())
		.sort((a, b) => bareHost((a.report && a.report.host) || a.host).localeCompare(bareHost((b.report && b.report.host) || b.host)))
		.slice(0, max);
}

function sanitizeMatch(host, res) {
	if (!res) return { host, ok: false, error: 'no answer' };
	if (!res.ok)
		return {
			host,
			ok: false,
			error: String(res.error || 'lookup failed').slice(0, 120),
		};
	const website = res.website
		? {
				present: !!res.website.present,
				sameSite: !!res.website.sameSite,
				utm: !!res.website.utm,
				http: !!res.website.http,
			}
		: null;
	return {
		host,
		ok: true,
		placeId: String(res.placeId || '').slice(0, 200),
		matchBy: res.by ? String(res.by).slice(0, 12) : '',
		status: String(res.status || '').slice(0, 40),
		website,
		napFields: napFieldKeys(res.mismatch),
		profile: !!res.placeId,
	};
}

/** Batch-match branch hosts to Places (keys and field names only in the answer). */
async function batchMatch(entries, lookups, options) {
	const list = Array.isArray(entries) ? entries : [];
	const max = Math.min((options && options.max) || MAX_HOSTS, MAX_HOSTS);
	const out = [];
	for (const entry of list.slice(0, max)) {
		const host = bareHost(entry && (entry.host || entry.url));
		const inspect = entry && entry.inspect;
		if (!host || !inspect) {
			out.push({ host: host || '', ok: false, error: 'missing host or inspect' });
			continue;
		}
		try {
			const res = await localProfile.lookup(inspect, host, lookups || {});
			out.push(sanitizeMatch(host, res));
		} catch (error) {
			out.push({
				host,
				ok: false,
				error: String((error && error.message) || 'lookup failed').slice(0, 120),
			});
		}
	}
	return out;
}

/** Jarvis-ready payload wrapper (same shape as rollup; caps host list for panels). */
function jarvisPayload(result, options) {
	const shown = (options && options.shown) || 100;
	const hosts = (result && result.hosts) || [];
	return Object.assign({ ok: true, kind: 'local-rollup', since: '2026-12-12' }, result || {}, {
		hosts: hosts.slice(0, shown),
		more: Math.max(0, hosts.length - shown),
	});
}

module.exports = {
	KEYS,
	NAP_FIELDS,
	MAX_HOSTS,
	bareHost,
	hostRow,
	rollup,
	pick,
	batchMatch,
	sanitizeMatch,
	jarvisPayload,
};