'use strict';

/**
 * Client-ready agency outcome brief (#5015 / epic #4360).
 * Combines GSC cannibalMap, IndexNow content-gap deltas, and passive cyber posture
 * into a white-label HTML snapshot. Pure helpers only — callers load the report.
 */
const indexnowGap = require('./url-review-indexnow-content-gap');
const fixDiff = require('./url-review-fix-diff');
const fixDiffWire = require('./url-review-fix-diff-wire');
const briefView = require('./url-review-agency-outcome-brief-view');

const VERSION = 1;
const PASSIVE_KEYS = new Set(['sec-csp-bypass', 'sec-backdoored', 'sec-sri-gaps']);
const MAX_CANNIBAL = 10;
const MAX_GAP = 12;
const MAX_FIX_DIFF = 8;
const ACTIVE_PROBE_KEY = /^(sec-cors|sec-open-redirect|talk-ai-)/;

const PROOF_LABELS = {
	site: 'Site DNS verified',
	own: 'Mailbox on domain',
	credentials: 'Operator verified',
};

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

function proofBadgeLabel(kind) {
	const k = String(kind || '').trim();
	if (!k) return '';
	return PROOF_LABELS[k] || 'Owner verified';
}

function ownerProofHeaderLabel(report) {
	const proof = (report && report.ownerProof) || null;
	if (!proof || !proof.kind) return '';
	let label = proofBadgeLabel(proof.kind);
	if (proof.kind === 'site') {
		label += proof.checked ? ' · verified this run' : ' · on file';
	}
	return label;
}

function probeScopeState(report) {
	if (!report || report.softPreview || report.preview) return null;
	const findings = (report.insights && Array.isArray(report.insights.findings) ? report.insights.findings : []) || [];
	const hasActiveFindings = findings.some((row) => row && ACTIVE_PROBE_KEY.test(String(row.key || '')));
	const proof = report.ownerProof && report.ownerProof.kind ? report.ownerProof : null;
	const gated = !!(report.chatTalk && report.chatTalk.status === 'needs-proof');
	if (!hasActiveFindings && !proof && !gated) return null;
	return { proof: proof, gated: gated && !proof, hasActiveFindings: hasActiveFindings };
}

function probeScopeChipLabels(state) {
	if (!state) return [];
	const chips = ['Passive checks ran'];
	if (state.proof && state.proof.kind === 'site') {
		chips.push(state.hasActiveFindings ? 'Active probes ran' : 'Active probes allowed');
	} else if (state.proof) {
		chips.push('Active probes partial');
	} else if (state.gated) {
		chips.push('Active probes skipped');
	} else if (state.hasActiveFindings) {
		chips.push('Active probes ran');
	}
	return chips;
}

function feedbackDemoteSummary(report) {
	const findings = (report && report.insights && report.insights.findings) || [];
	const demoted = findings.filter(
		(row) => row && typeof row.feedbackDemote === 'number' && row.feedbackDemote < 1
	);
	if (!demoted.length) return null;
	return {
		count: demoted.length,
		floor: Math.min(...demoted.map((row) => row.feedbackDemote)),
	};
}

function feedbackDemoteNote(summary) {
	if (!summary || !summary.count) return '';
	const n = summary.count;
	const floorPct = Math.round((summary.floor || 0.35) * 100);
	return (
		'Desk rule feedback (ruleStats) soft-demoted priority for ' +
		n +
		' finding' +
		(n === 1 ? '' : 's') +
		' on this report (floor ~' +
		floorPct +
		'% of scored priority). Findings were not removed.'
	);
}

function reportContextMeta(report) {
	const probe = probeScopeState(report);
	const demote = feedbackDemoteSummary(report);
	const ownerProofLabel = ownerProofHeaderLabel(report);
	const probeChips = probeScopeChipLabels(probe);
	const note = feedbackDemoteNote(demote);
	if (!ownerProofLabel && !probeChips.length && !note) return null;
	return {
		ownerProofLabel: ownerProofLabel,
		probeChips: probeChips,
		feedbackDemoteCount: demote ? demote.count : 0,
		feedbackDemoteNote: note,
	};
}

function reportContextHtml(meta) {
	if (!meta) return '';
	const chips = [];
	if (meta.ownerProofLabel) {
		chips.push('<span class="badge badge-proof" data-brief-chip="proof">' + esc(meta.ownerProofLabel) + '</span>');
	}
	(meta.probeChips || []).forEach((label) => {
		chips.push('<span class="badge badge-scope" data-brief-chip="probe">' + esc(label) + '</span>');
	});
	let out = '';
	if (chips.length) out += '<div class="report-chips" role="list">' + chips.join('') + '</div>';
	if (meta.feedbackDemoteNote) {
		out += '<p class="note demote-note" data-brief-chip="demote">' + esc(meta.feedbackDemoteNote) + '</p>';
	}
	return out;
}

function briefViewToggleButton(key, kind, label) {
	return (
		'<button type="button" class="brief-view-toggle" data-brief-view="' +
		esc(key) +
		'" data-brief-view-kind="' +
		esc(kind) +
		'" aria-pressed="true">' +
		esc(label) +
		'</button>'
	);
}

function briefViewToolbarHtml(data) {
	const ctx = (data && data.reportContext) || null;
	const snippets = (data && data.fixDiffSnippets) || [];
	let body = '<div class="brief-view-bar no-print" id="agency-brief-view" role="toolbar" aria-label="Brief view filters">';
	body += '<span class="brief-view-label">Sections</span>';
	body += briefViewToggleButton('gsc', 'section', 'GSC');
	body += briefViewToggleButton('gap', 'section', 'IndexNow');
	body += briefViewToggleButton('passive', 'section', 'Passive');
	if (snippets.length) body += briefViewToggleButton('fixes', 'section', 'Fix diffs');
	if (ctx && (ctx.ownerProofLabel || (ctx.probeChips && ctx.probeChips.length) || ctx.feedbackDemoteNote)) {
		body += '<span class="brief-view-label">Chips</span>';
		if (ctx.ownerProofLabel) body += briefViewToggleButton('proof', 'chip', 'Owner proof');
		if (ctx.probeChips && ctx.probeChips.length) body += briefViewToggleButton('probe', 'chip', 'Probe scope');
		if (ctx.feedbackDemoteNote) body += briefViewToggleButton('demote', 'chip', 'Demote note');
	}
	body += '</div>';
	return body;
}

function clientSummaryMarkdown(data, brand) {
	const b = brand || {};
	const company = b.companyName ? String(b.companyName).trim() : 'Agency outcome brief';
	const host = String((data && data.host) || '').trim() || 'site';
	const lines = [company + ' — ' + host, ''];
	if (data && data.statement) {
		lines.push(String(data.statement).trim());
		lines.push('');
	}
	const scoreLine =
		data && data.score == null
			? 'Health: score pending'
			: 'Health: overall ' + data.score + (data.grade ? ' (grade ' + data.grade + ')' : '');
	lines.push(scoreLine);
	if (data && data.fetchedAt) lines.push('Checked: ' + String(data.fetchedAt).slice(0, 10));
	lines.push('');

	const ctx = data && data.reportContext;
	if (ctx && (ctx.ownerProofLabel || (ctx.probeChips && ctx.probeChips.length) || ctx.feedbackDemoteNote)) {
		lines.push('Scope & verification');
		if (ctx.ownerProofLabel) lines.push('- ' + ctx.ownerProofLabel);
		(ctx.probeChips || []).forEach((chip) => lines.push('- ' + chip));
		if (ctx.feedbackDemoteNote) {
			lines.push('');
			lines.push(ctx.feedbackDemoteNote);
		}
		lines.push('');
	}

	const sections = (data && data.sections) || {};
	lines.push('Key findings', '');

	const cannibal = sections.gscCannibal || {};
	lines.push('Search Console cannibalization');
	if (cannibal.status === 'ready' && cannibal.rows && cannibal.rows.length) {
		cannibal.rows.forEach((row) => {
			const rivals = row.rivals && row.rivals.length ? ', rivals ' + row.rivals.join(', ') : '';
			lines.push('- Query "' + row.query + '": owner ' + row.owner + rivals);
		});
	} else if (cannibal.note) {
		lines.push(cannibal.note);
	}
	lines.push('');

	const gap = sections.indexNowGap || {};
	lines.push('IndexNow content-gap deltas');
	if (gap.status === 'locked' && gap.note) {
		lines.push(gap.note);
	} else {
		if (gap.indexnow) {
			lines.push(
				gap.indexnow.ok
					? 'IndexNow pinged ' + (Number(gap.indexnow.submitted) || 0) + ' URL(s).'
					: 'IndexNow ping was not sent.'
			);
		}
		if (gap.rows && gap.rows.length) {
			gap.rows.forEach((row) => lines.push('- ' + row.path + ': ' + row.action));
		} else if (gap.note) {
			lines.push(gap.note);
		}
	}
	lines.push('');

	const passive = sections.passiveCyber || {};
	lines.push('Passive security posture');
	if (passive.items && passive.items.length) {
		passive.items.forEach((item) => {
			const tag = String(item.severity || item.verdict || 'finding').trim();
			lines.push('- ' + tag + ': ' + String(item.title || '').trim());
		});
	} else if (passive.note) {
		lines.push(passive.note);
	}
	lines.push('');

	return lines.join('\n').trim();
}

function fixDiffSnippets(report) {
	const findings = (report && report.insights && report.insights.findings) || [];
	const hooks = { fixDiffEnqueue: { enabled: true, keys: fixDiffWire.DEFAULT_ENQUEUE_KEYS } };
	const bodies = fixDiffWire.packBodiesFromReport(report || {}, hooks);
	const out = [];
	bodies.forEach((body) => {
		const patch = fixDiff.buildFixPatch({
			findingId: '',
			path: body.path,
			before: body.before,
			after: body.after,
		});
		if (!patch || !patch.trim()) return;
		out.push({ title: String(body.path || 'Suggested patch').slice(0, 160), patch });
	});
	findings
		.filter((f) => f && PASSIVE_KEYS.has(f.key) && f.verdict !== 'pass')
		.forEach((f) => {
			const patch = String(f.fix || '').trim();
			if (!patch) return;
			if (out.some((row) => row.patch === patch)) return;
			out.push({ title: String(f.title || 'Remediation').slice(0, 160), patch });
		});
	return out.slice(0, MAX_FIX_DIFF);
}

function passiveSection(report) {
	const findings = (report && report.insights && report.insights.findings) || [];
	const items = findings
		.filter((f) => f && PASSIVE_KEYS.has(f.key))
		.map((f) => ({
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
		reportContext: reportContextMeta(r),
		sections: {
			gscCannibal: cannibalSection(r),
			indexNowGap: contentGapSection(r),
			passiveCyber: passiveSection(r),
		},
		fixDiffSnippets: fixDiffSnippets(r),
	};
}

function sectionScopeBadge(section, readyLabel) {
	if (section.status === 'locked') {
		return '<span class="badge badge-lock">Owner proof required</span>';
	}
	if (section.ownerProof) {
		return '<span class="badge badge-proof">' + esc(proofBadgeLabel(section.ownerProof)) + '</span>';
	}
	if (section.status === 'ready' && readyLabel) {
		return '<span class="badge badge-ready">' + esc(readyLabel) + '</span>';
	}
	if (section.status === 'clear') {
		return '<span class="badge badge-clear">Clear</span>';
	}
	return '';
}

function sectionBlock(title, section, bodyHtml, badgeHtml, sectionKey) {
	const locked = section.status === 'locked';
	const note = section.note ? '<p class="note">' + esc(section.note) + '</p>' : '';
	const lock = locked ? '<p class="lock">Owner-proof required for live data in this section.</p>' : '';
	const badge = badgeHtml || sectionScopeBadge(section);
	const secAttr = sectionKey ? ' data-brief-section="' + esc(sectionKey) + '"' : '';
	return (
		'<section class="blk"' +
		secAttr +
		'><div class="blk-head"><h2>' +
		esc(title) +
		'</h2>' +
		(badge || '') +
		'</div>' +
		lock +
		note +
		bodyHtml +
		'</section>'
	);
}

function fixDiffBlock(snippets) {
	if (!snippets || !snippets.length) return '';
	const body =
		'<div class="fix-diff-list">' +
		snippets
			.map(
				(row) =>
					'<article class="fix-snippet"><h3>' +
					esc(row.title) +
					'</h3><pre class="fix-diff">' +
					esc(row.patch) +
					'</pre></article>'
			)
			.join('') +
		'</div>';
	return sectionBlock(
		'Suggested fix diffs',
		{ status: 'ready', note: 'Review-only snippets; nothing is applied automatically.' },
		body,
		'<span class="badge badge-ready">FIX_DIFF</span>',
		'fixes'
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
						'</li>'
				)
				.join('') +
			'</ul>';
	}

	const scoreLine =
		data.score == null ? 'Score pending' : 'Overall ' + data.score + (data.grade ? ' · grade ' + data.grade : '');
	const summaryText = clientSummaryMarkdown(data, b);

	return (
		'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
		'<title>' +
		esc(title) +
		'</title><style>' +
		'body{font:14px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#14213d;margin:28px;max-width:920px}' +
		'header{display:flex;gap:16px;align-items:center;border-bottom:2px solid #14213d;padding-bottom:14px;margin-bottom:20px}' +
		'.logo{max-height:52px;max-width:160px}.eyebrow{font-size:11px;letter-spacing:.07em;text-transform:uppercase;color:#555}' +
		'h1{font-size:22px;margin:4px 0 0}.blk-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 8px}' +
		'h2{font-size:15px;margin:0;text-transform:uppercase;letter-spacing:.04em}h3{font-size:13px;margin:0 0 6px}' +
		'.badge{font-size:10px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;border-radius:4px;padding:3px 7px;border:1px solid #c5cad6;color:#445}' +
		'.badge-lock{background:#fff4e5;border-color:#e8c98e}.badge-proof{background:#eef7f2;border-color:#9fd4b8}.badge-ready{background:#eef2fb;border-color:#b8c5e8}' +
		'.badge-clear{background:#f4f6f9;border-color:#d9dde6}.badge-scope{background:#f4f6fa;border-color:#c8d0df}' +
		'.report-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 14px}.demote-note{margin:0 0 14px}.no-print{margin:0 0 18px;display:flex;flex-wrap:wrap;gap:8px}.no-print button{font:inherit;padding:8px 14px;cursor:pointer;border:1px solid #14213d;background:#fff;border-radius:6px}.brief-view-bar{margin:0 0 16px;gap:6px 8px}.brief-view-label{font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#555;margin-right:2px}.brief-view-toggle{font:inherit;font-size:12px;padding:5px 10px;border-radius:999px;border:1px solid #c5cad6;background:#f8f9fc;cursor:pointer}.brief-view-toggle.is-off{opacity:.45;background:#fff}.brief-view-off{display:none!important}.client-summary-src{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:pre-wrap;border:0}' +
		'.lede{color:#333;margin:12px 0 18px}.facts{display:flex;flex-wrap:wrap;gap:20px;margin:0 0 16px}.facts b{display:block;font-size:18px}' +
		'.blk{margin:0 0 22px;padding:14px 0 0;border-top:1px solid #d9dde6}table{border-collapse:collapse;width:100%;font-size:13px}' +
		'th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #e6e9f0}th{font-size:11px;color:#555;text-transform:uppercase}' +
		'code{font-size:12px}.note,.lock{font-size:13px;color:#555}.lock{font-style:italic}' +
		'.fix-snippet{margin:0 0 12px}.fix-diff{margin:0;padding:10px 12px;background:#f6f8fc;border:1px solid #e0e5ef;border-radius:6px;font:12px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap;word-break:break-word;overflow-x:auto}' +
		'.muted{color:#666;font-size:12px}.internal,.debug{display:none!important}footer{margin-top:28px;font-size:11px;color:#666}' +
		'@media print{body{margin:0;max-width:none;color:#12181f}.no-print{display:none!important}a{color:inherit;text-decoration:none}' +
		'.blk,.fix-snippet,header{break-inside:avoid}.badge,.fix-diff{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{margin:14mm 12mm 18mm}}' +
		'</style></head><body><div class="no-print brief-actions"><button type="button" onclick="window.print()">Print or save as PDF</button><button type="button" id="agency-brief-copy">Copy client summary</button><button type="button" id="agency-brief-link">Copy link with view</button></div>' +
		briefViewToolbarHtml(data) +
		'<textarea id="agency-client-summary" class="client-summary-src" readonly aria-hidden="true" tabindex="-1">' +
		esc(summaryText) +
		'</textarea><header>' +
		logo +
		'<div><div class="eyebrow">' +
		eyebrow +
		'</div><h1>' +
		esc(data.host) +
		'</h1></div></header>' +
		'<p class="lede">' +
		esc(data.statement) +
		'</p>' +
		reportContextHtml(data.reportContext) +
		'<div class="facts"><div><span class="muted">Health</span><b>' +
		esc(scoreLine) +
		'</b></div><div><span class="muted">Checked</span><b>' +
		esc(data.fetchedAt ? String(data.fetchedAt).slice(0, 10) : '—') +
		'</b></div></div>' +
		sectionBlock(
			'Search Console cannibalization',
			cannibal,
			cannibalBody,
			sectionScopeBadge(cannibal, 'GSC connected'),
			'gsc'
		) +
		sectionBlock('IndexNow content-gap deltas', gap, gapBody, '', 'gap') +
		sectionBlock(
			'Passive security posture',
			passive,
			passiveBody,
			'<span class="badge badge-scope badge-clear">Passive crawl</span>',
			'passive'
		) +
		fixDiffBlock(data.fixDiffSnippets) +
		'<footer>' +
		byline +
		' · read-only executive snapshot · generated ' +
		esc(data.generatedAt.slice(0, 19).replace('T', ' ')) +
		' UTC</footer><script src="js/agency-outcome-brief-view.js?v=20261209-5068"></script><script src="js/agency-outcome-brief-page.js?v=20261209-5068"></script></body></html>'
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

function briefPagePath(pageBase, reportId, token, viewState, presentSections, presentChips) {
	const root = String(pageBase || 'https://carlosandmunoz.com/agency-outcome-brief.html').split('?')[0];
	const id = String(reportId || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
	if (!root || !id || !token) return '';
	let url =
		root + '?share=' + encodeURIComponent(id) + '&token=' + encodeURIComponent(token);
	if (viewState) {
		url = briefView.appendViewToShareUrl(url, viewState, presentSections, presentChips);
	}
	return url;
}

module.exports = {
	VERSION,
	payload,
	html,
	filename,
	briefPagePath,
	hasGsc,
	ownerProofKind,
	fixDiffSnippets,
	proofBadgeLabel,
	probeScopeState,
	probeScopeChipLabels,
	feedbackDemoteSummary,
	reportContextMeta,
	reportContextHtml,
	clientSummaryMarkdown,
};