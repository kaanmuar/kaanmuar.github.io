'use strict';
/* Agency lite rollup (#4814): one CSV and one print-ready HTML page (for the PDF printer) that sum up several sites for a
   Team/Pro account. No portal and no billing: the account endpoint in index.js picks the records, this file only
   shapes them. Everything here is pure, so the tests need no Firestore.

   A summary is { host, score, grade, fetchedAt, reportId, fail, risk, critical, high, medium, low, watched }.
   Branding comes from url-review-agency.pdfBrand(); with no brand the page uses a plain "Agency report" eyebrow and
   the QA-lab byline. */
const MAX_ROWS = 200;
const CSV_COLUMNS = [
	'host',
	'score',
	'grade',
	'checked_at',
	'failing_checks',
	'at_risk_checks',
	'critical',
	'high',
	'medium',
	'low',
	'watched',
	'report_id',
];

function bareOf(host) {
	return String(host || '')
		.trim()
		.toLowerCase()
		.replace(/^https?:\/\//, '')
		.replace(/^www\./, '')
		.split(/[/?#]/)[0]
		.split(':')[0];
}

function count(value) {
	const n = Number(value);
	return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function scoreOf(value) {
	const n = Number(value);
	return value !== '' && value != null && Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null;
}

function isoOf(value) {
	if (!value) return '';
	const ms = typeof value === 'number' ? value : Date.parse(value);
	return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
}

// One saved report record (url_reviews row) to a summary. Counts come from the saved score block; a record without
// scores still gets a row (blank score) so the host is not silently dropped.
function summarize(record, options) {
	const rec = record || {};
	const report = rec.report || {};
	const score = (report.insights && report.insights.score) || {};
	const severities = score.severities || {};
	const totals = score.totals || {};
	const host = bareOf(report.host || rec.host);
	const watched = !!(options && options.watched);
	return {
		host,
		score: scoreOf(score.overall),
		grade: String(score.grade || '').slice(0, 3),
		fetchedAt: isoOf(report.fetchedAt || rec.createdAt),
		reportId: String(rec.id || report.id || '').slice(0, 40),
		fail: count(totals.fail),
		risk: count(totals.risk),
		critical: count(severities.critical),
		high: count(severities.high),
		medium: count(severities.medium),
		low: count(severities.low),
		watched,
	};
}

// Newest paid report per host. With watched hosts, only those hosts are listed (a watched host with no paid report
// gets a blank row, so the sheet shows the gap). With none, every host with a paid report is listed.
function pick(records, watchedHosts, options) {
	const opts = options || {};
	const max = Math.min(opts.max || MAX_ROWS, MAX_ROWS);
	const reportIds = (Array.isArray(opts.reportIds) ? opts.reportIds : [])
		.map((id) =>
			String(id || '')
				.replace(/[^A-Za-z0-9]/g, '')
				.slice(0, 40)
		)
		.filter(Boolean);
	if (reportIds.length) {
		const want = new Set(reportIds);
		return clean(
			(Array.isArray(records) ? records : [])
				.filter((rec) => rec && want.has(String(rec.id || '').slice(0, 40)))
				.map((rec) => summarize(rec, { watched: false }))
		).slice(0, max);
	}
	const watched = (Array.isArray(watchedHosts) ? watchedHosts : []).map(bareOf).filter(Boolean);
	const watchSet = new Set(watched);
	const latest = new Map();
	(Array.isArray(records) ? records : []).forEach((rec) => {
		if (!rec || rec.paid !== true || rec.status === 'stopped' || !rec.report) return;
		const row = summarize(rec, { watched: false });
		if (!row.host) return;
		if (watchSet.size && !watchSet.has(row.host)) return;
		const prior = latest.get(row.host);
		if (!prior || row.fetchedAt > prior.fetchedAt) latest.set(row.host, row);
	});
	watchSet.forEach((host) => {
		if (!latest.has(host)) latest.set(host, Object.assign(summarize({}, {}), { host }));
		latest.get(host).watched = true;
	});
	return Array.from(latest.values())
		.sort((a, b) => (a.score == null) - (b.score == null) || (a.score || 0) - (b.score || 0) || a.host.localeCompare(b.host))
		.slice(0, max);
}

function clean(list) {
	return (Array.isArray(list) ? list : [])
		.filter((row) => row && bareOf(row.host))
		.slice(0, MAX_ROWS)
		.map((row) => ({
			host: bareOf(row.host),
			score: scoreOf(row.score),
			grade: String(row.grade || '').slice(0, 3),
			fetchedAt: isoOf(row.fetchedAt),
			reportId: String(row.reportId || '').slice(0, 40),
			fail: count(row.fail),
			risk: count(row.risk),
			critical: count(row.critical),
			high: count(row.high),
			medium: count(row.medium),
			low: count(row.low),
			watched: row.watched === true,
		}));
}

// A cell that starts with = + - @ tab or CR runs as a formula in a spreadsheet; a leading apostrophe keeps it text.
function cell(value) {
	let text = value == null ? '' : String(value);
	if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
	return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

function csv(list) {
	const lines = [CSV_COLUMNS.join(',')];
	clean(list).forEach((row) => {
		lines.push(
			[
				row.host,
				row.score,
				row.grade,
				row.fetchedAt,
				row.fail,
				row.risk,
				row.critical,
				row.high,
				row.medium,
				row.low,
				row.watched ? 'yes' : 'no',
				row.reportId,
			]
				.map(cell)
				.join(',')
		);
	});
	return lines.join('\r\n') + '\r\n';
}

function esc(value) {
	return String(value == null ? '' : value)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

const show = (n) => (n == null ? '–' : String(n));

function summaryOf(rows) {
	const scored = rows.filter((row) => row.score != null);
	return {
		sites: rows.length,
		scored: scored.length,
		average: scored.length ? Math.round(scored.reduce((sum, row) => sum + row.score, 0) / scored.length) : null,
		lowest: scored.length ? scored.reduce((a, b) => (b.score < a.score ? b : a)) : null,
		critical: rows.reduce((sum, row) => sum + (row.critical || 0), 0),
		high: rows.reduce((sum, row) => sum + (row.high || 0), 0),
	};
}

// A full HTML page for the PDF printer. `brand` is the result of url-review-agency.pdfBrand() (or null); its logo is a
// validated data: image URL, and every other value is escaped.
function html(list, options) {
	const opts = options || {};
	const rows = clean(list);
	const brand = opts.brand || null;
	const sum = summaryOf(rows);
	const when = isoOf(opts.generatedAt || Date.now()).slice(0, 10);
	const title = (brand && brand.companyName ? brand.companyName + ' – ' : '') + 'Multi-site summary';
	const logo = brand && brand.logoDataUrl ? '<img class="logo" alt="" src="' + esc(brand.logoDataUrl) + '">' : '';
	const body = rows
		.map(
			(row) =>
				'<tr><td class="host">' +
				esc(row.host) +
				(row.watched ? ' <span class="tag">watched</span>' : '') +
				'</td><td class="num">' +
				esc(row.score == null ? 'no report' : row.score + (row.grade ? ' (' + row.grade + ')' : '')) +
				'</td><td>' +
				esc(row.fetchedAt ? row.fetchedAt.slice(0, 10) : '–') +
				'</td><td class="num">' +
				esc(show(row.fail)) +
				'</td><td class="num">' +
				esc(show(row.risk)) +
				'</td><td class="num">' +
				esc(show(row.critical)) +
				'</td><td class="num">' +
				esc(show(row.high)) +
				'</td></tr>'
		)
		.join('');
	return (
		'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' +
		esc(title) +
		'</title><style>' +
		'body{font:13px/1.45 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#14213d;margin:32px}' +
		'header{display:flex;align-items:center;gap:16px;border-bottom:2px solid #14213d;padding-bottom:12px;margin-bottom:18px}' +
		'.logo{max-height:56px;max-width:180px}.eyebrow{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#555}' +
		'h1{font-size:22px;margin:2px 0 0}.facts{display:flex;gap:24px;margin:0 0 16px}.facts b{display:block;font-size:20px}' +
		'table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #d9dde6}' +
		'th{font-size:11px;text-transform:uppercase;color:#555}.num{text-align:right}.host{font-weight:600}' +
		'.tag{font-size:10px;font-weight:400;background:#eef1f7;border-radius:3px;padding:1px 4px}' +
		'footer{margin-top:20px;font-size:11px;color:#555}' +
		'</style></head><body><header>' +
		logo +
		'<div><div class="eyebrow">' +
		esc(brand ? brand.eyebrow : 'Agency report') +
		'</div><h1>Multi-site summary</h1></div></header>' +
		'<div class="facts"><div><b>' +
		esc(sum.sites) +
		'</b>sites</div><div><b>' +
		esc(show(sum.average)) +
		'</b>average score</div><div><b>' +
		esc(sum.critical) +
		'</b>critical findings</div><div><b>' +
		esc(sum.high) +
		'</b>high findings</div></div>' +
		(sum.lowest ? '<p>Lowest score: <strong>' + esc(sum.lowest.host) + '</strong> at ' + esc(sum.lowest.score) + '.</p>' : '') +
		'<table><thead><tr><th>Site</th><th class="num">Score</th><th>Checked</th><th class="num">Failing</th>' +
		'<th class="num">At risk</th><th class="num">Critical</th><th class="num">High</th></tr></thead><tbody>' +
		(body || '<tr><td colspan="7">No paid reports or watched sites yet.</td></tr>') +
		'</tbody></table><footer>' +
		esc(brand ? brand.byline : 'Report by QA-lab URL Review') +
		' · ' +
		esc(when) +
		'</footer></body></html>'
	);
}

function filename(brand, ext, now) {
	const day = isoOf(now || Date.now()).slice(0, 10);
	const name = String((brand && brand.companyName) || 'qa-lab')
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter(Boolean)
		.join('-')
		.slice(0, 40);
	return (name || 'qa-lab') + '-multi-site-summary-' + day + '.' + ext;
}

module.exports = { summarize, pick, csv, html, filename, summaryOf, CSV_COLUMNS, MAX_ROWS };
