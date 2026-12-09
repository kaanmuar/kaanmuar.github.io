'use strict';

/**
 * Client-ready agency outcome brief (#5015 / epic #4360).
 * Combines GSC cannibalMap, IndexNow content-gap deltas, and passive cyber posture
 * into a white-label HTML snapshot. Pure helpers only — callers load the report.
 */
const indexnowGap = require('./url-review-indexnow-content-gap');

const VERSION = 1;
const PASSIVE_KEYS = new Set(['sec-csp-bypass', 'sec-backdoored', 'sec-sri-gaps']);
const MAX_CANNIBAL = 10;
const MAX_GAP = 12;

function esc(value) {
	return String(value == null ? '' : value)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function hostOf(report) {
	return String((report && report.host) || '')
		.trim()
		.toLowerCase()
		.replace(/^https?:\/\//, '')
		.split(/[/?#]/)[0];
}

function scoreOf(report) {
	const s = report && report.insights && report.insights.score;
	const n = Number(s && s.overall);
	return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null;
}

function gradeOf(report) {
	const s = report && report.insights && report.insights.score;
	return String((s && s.grade) || '').slice(0, 3);
}

function hasGsc(report) {
	const g = report && report.extras && report.extras.gsc;
	return !!(g && g !== false && (g.ok === true || g.current || g.queryPages));
}

function ownerProofKind(report) {
	const proof = (report && report.ownerProof) || null;
	return proof && proof.kind ? String(proof.kind) : '';
}

function cannibalSection(report) {
	if (!hasGsc(report)) {
		return {
			status: 'locked',
			note: 'Search Console outcomes unlock after the site owner connects GSC and shares query data on a paid review.',
			queries: 0,
			rows: [],
		};
	}
	const map = (report.insights && report.insights.cannibalMap) || report.cannibalMap || null;
	if (!map || !map.byQuery || !Object.keys(map.byQuery).length) {
		return {
			status: 'clear',
			note: 'No competing pages per query in the connected Search Console window.',
			queries: 0,
			rows: [],
		};
	}
	const rows = Object.keys(map.byQuery)
		.sort()
		.slice(0, MAX_CANNIBAL)
		.map((query) => {
			const row = map.byQuery[query] || {};
			return {
				query,
				owner: row.owner || '—',
				rivals: Array.isArray(row.rivals) ? row.rivals.slice(0, 4) : [],
			};
		});
	return {
		status: 'ready',
		queries: map.queries != null ? map.queries : rows.length,
		rows,
	};
}

function contentGapSection(report) {
	const proof = ownerProofKind(report);
	if (!proof) {
		return {
			status: 'locked',
			note: 'IndexNow content-gap pings and gap deltas require verified owner proof on this review.',
			actionable: 0,
			rows: [],
			indexnow: null,
		};
	}
	const gap = indexnowGap.contentGapFromReport(report);
	const rows = (gap && gap.rows ? gap.rows : [])
		.filter((row) => row && row.path && row.action !== 'keep')
		.slice(0, MAX_GAP)
		.map((row) => ({
			path: row.path,
			action: row.action || 'review',
			title: row.title || '',
		}));
	const ping = (report.extras && report.extras.indexnowContentGap) || null;
	const indexnow =
		ping && typeof ping === 'object'
			? {
					ok: ping.ok === true,
					submitted: Number(ping.submitted) || 0,
					http: ping.indexnow != null ? ping.indexnow : null,
					reason: ping.reason || '',
				}
			: null;
	return {
		status: rows.length || indexnow ? 'ready' : 'clear',
		note: rows.length ? '' : 'No actionable content-gap URLs on this crawl.',
		ownerProof: proof,
		actionable: rows.length,
		rows,
		indexnow,
	};
}

function passiveSection(report) {
	const findings = (report && report.insights && report.insights.findings) || [];
	const items = findings
		.filter((f) => f && PASSIVE_KEYS.has(f.key))
		.map((f) => ({
			key: f.key,
			verdict: f.verdict || '',
			severity: f.severity || '',
			title: f.title || f.msg || '',
		}));
	if (!items.length) {
		return {
			status: 'clear',
			note: 'Passive CSP, SRI, and supply-chain checks found no elevated risks on crawled pages.',
			count: 0,
			items: [],
		};
	}
	return { status: 'ready', count: items.length, items };
}

function payload(report, options) {
	const opts = options || {};
	const r = report || {};
	return {
		version: VERSION,
		generatedAt: opts.generatedAt || new Date().toISOString(),
		host: hostOf(r),
		finalUrl: String(r.finalUrl || '').slice(0, 500),
		fetchedAt: r.fetchedAt || null,
		score: scoreOf(r),
		grade: gradeOf(r),
		statement: String(r.statement || (r.insights && r.insights.summary) || '').slice(0, 1200),
		sections: {
			gscCannibal: cannibalSection(r),
			indexNowGap: contentGapSection(r),
			passiveCyber: passiveSection(r),
		},
	};
}

function sectionBlock(title, section, bodyHtml) {
	const locked = section.status === 'locked';
	const note = section.note ? '<p class="note">' + esc(section.note) + '</p>' : '';
	const lock = locked ? '<p class="lock">Owner-proof required for live data in this section.</p>' : '';
	return (
		'<section class="blk"><h2>' +
		esc(title) +
		'</h2>' +
		lock +
		note +
		bodyHtml +
		'</section>'
	);
}

function html(data, brand) {
	const b = brand || null;
	const logo = b && b.logoDataUrl ? '<img class="logo" alt="" src="' + esc(b.logoDataUrl) + '">' : '';
	const eyebrow = b && b.companyName ? esc(b.companyName) : 'Agency outcome brief';
	const byline = b && b.byline ? esc(b.byline) : 'Report by QA-lab URL Review';
	const title = (b && b.companyName ? b.companyName + ' – ' : '') + data.host + ' outcome brief';

	const cannibal = data.sections.gscCannibal;
	let cannibalBody = '';
	if (cannibal.status === 'ready' && cannibal.rows.length) {
		cannibalBody =
			'<table><thead><tr><th>Query</th><th>Owner page</th><th>Rivals</th></tr></thead><tbody>' +
			cannibal.rows
				.map(
					(row) =>
						'<tr><td>' +
						esc(row.query) +
						'</td><td><code>' +
						esc(row.owner) +
						'</code></td><td>' +
						esc(row.rivals.join(', ')) +
						'</td></tr>'
				)
				.join('') +
			'</tbody></table>';
	}

	const gap = data.sections.indexNowGap;
	let gapBody = '';
	if (gap.indexnow) {
		gapBody +=
			'<p class="fact"><b>IndexNow</b> ' +
			(gap.indexnow.ok ? 'pinged ' + esc(gap.indexnow.submitted) + ' URL(s)' : 'not sent') +
			(gap.indexnow.http != null ? ' · HTTP ' + esc(gap.indexnow.http) : '') +
			'</p>';
	}
	if (gap.rows && gap.rows.length) {
		gapBody +=
			'<table><thead><tr><th>Path</th><th>Action</th></tr></thead><tbody>' +
			gap.rows
				.map((row) => '<tr><td><code>' + esc(row.path) + '</code></td><td>' + esc(row.action) + '</td></tr>')
				.join('') +
			'</tbody></table>';
	}

	const passive = data.sections.passiveCyber;
	let passiveBody = '';
	if (passive.items && passive.items.length) {
		passiveBody =
			'<ul>' +
			passive.items
				.map(
					(item) =>
						'<li><strong>' +
						esc(item.severity || item.verdict) +
						'</strong> ' +
						esc(item.title) +
						' <span class="muted">(' +
						esc(item.key) +
						')</span></li>'
				)
				.join('') +
			'</ul>';
	}

	const scoreLine =
		data.score == null ? 'Score pending' : 'Overall ' + data.score + (data.grade ? ' · grade ' + data.grade : '');

	return (
		'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
		'<title>' +
		esc(title) +
		'</title><style>' +
		'body{font:14px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#14213d;margin:28px;max-width:920px}' +
		'header{display:flex;gap:16px;align-items:center;border-bottom:2px solid #14213d;padding-bottom:14px;margin-bottom:20px}' +
		'.logo{max-height:52px;max-width:160px}.eyebrow{font-size:11px;letter-spacing:.07em;text-transform:uppercase;color:#555}' +
		'h1{font-size:22px;margin:4px 0 0}h2{font-size:15px;margin:0 0 8px;text-transform:uppercase;letter-spacing:.04em}' +
		'.lede{color:#333;margin:12px 0 18px}.facts{display:flex;flex-wrap:wrap;gap:20px;margin:0 0 16px}.facts b{display:block;font-size:18px}' +
		'.blk{margin:0 0 22px;padding:14px 0 0;border-top:1px solid #d9dde6}table{border-collapse:collapse;width:100%;font-size:13px}' +
		'th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #e6e9f0}th{font-size:11px;color:#555;text-transform:uppercase}' +
		'code{font-size:12px}.note,.lock{font-size:13px;color:#555}.lock{font-style:italic}' +
		'.muted{color:#666;font-size:12px}footer{margin-top:28px;font-size:11px;color:#666}' +
		'</style></head><body><header>' +
		logo +
		'<div><div class="eyebrow">' +
		eyebrow +
		'</div><h1>' +
		esc(data.host) +
		'</h1></div></header>' +
		'<p class="lede">' +
		esc(data.statement) +
		'</p>' +
		'<div class="facts"><div><span class="muted">Health</span><b>' +
		esc(scoreLine) +
		'</b></div><div><span class="muted">Checked</span><b>' +
		esc(data.fetchedAt ? String(data.fetchedAt).slice(0, 10) : '—') +
		'</b></div></div>' +
		sectionBlock('Search Console cannibalization', cannibal, cannibalBody) +
		sectionBlock('IndexNow content-gap deltas', gap, gapBody) +
		sectionBlock('Passive security posture', passive, passiveBody) +
		'<footer>' +
		byline +
		' · read-only executive snapshot · generated ' +
		esc(data.generatedAt.slice(0, 19).replace('T', ' ')) +
		' UTC</footer></body></html>'
	);
}

function trimHyphens(value) {
	let s = String(value || '');
	while (s.startsWith('-')) s = s.slice(1);
	while (s.endsWith('-')) s = s.slice(0, -1);
	return s;
}

function filename(host, ext) {
	const bare = hostOf({ host }) || 'site';
	const safe = trimHyphens(bare.replace(/[^a-z0-9.-]+/g, '-')) || 'site';
	return 'agency-outcome-' + safe + '.' + (ext || 'html');
}

function briefPagePath(pageBase, reportId, token) {
	const root = String(pageBase || 'https://carlosandmunoz.com/agency-outcome-brief.html').split('?')[0];
	const id = String(reportId || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
	if (!root || !id || !token) return '';
	return root + '?share=' + encodeURIComponent(id) + '&token=' + encodeURIComponent(token);
}

module.exports = {
	VERSION,
	payload,
	html,
	filename,
	briefPagePath,
	hasGsc,
	ownerProofKind,
};