'use strict';

/* Non-cyber fix-diff pack builders (#4946 / parent #4904).
   Full generators for keys stable on main; CMS stubs + track hooks for wave-4 / open PR slices. */

/** Keys with desk-ready surgical packs today (same as former wire SEO slice). */
const DEFAULT_NONCYBER_KEYS = ['geo-llms', 'seo-title-missing'];

/**
 * Deferred tracks — wire `buildPack` when origins/forms/media/seo waves land.
 * @type {Record<string, { track: string, todo: string }>}
 */
const DEFERRED_PACK_HOOKS = {
	'geo-entity': {
		track: 'seo',
		todo: 'TODO(#4905+): entity JSON-LD / NAP git patch from fixkit.entity.',
	},
	'geo-rendered': {
		track: 'seo',
		todo: 'TODO(#4905+): rendered vs raw parity diff once SEO extract consumers ship.',
	},
	'seo-broken-links': {
		track: 'seo',
		todo: 'TODO(#4910+): redirect or href fixes from crawl link graph.',
	},
	'seo-links-js': {
		track: 'seo',
		todo: 'TODO(#4910+): static fallback links for JS-only href surfaces.',
	},
	'pf-lcp': {
		track: 'perf',
		todo: 'TODO(#4946+): LCP image/preload hints from lab + fixkit perf slice.',
	},
	'pf-cwv': {
		track: 'perf',
		todo: 'TODO(#4946+): field CWV remediation pack when pf extract stabilizes.',
	},
	'an-banner-choice': {
		track: 'analytics',
		todo: 'TODO(#4946+): consent banner CMP config draft from an-banner findings.',
	},
	'an-banner-prechecked': {
		track: 'analytics',
		todo: 'TODO(#4946+): prechecked toggle remediation (CMP / markup).',
	},
	'a11y-labels': {
		track: 'forms',
		todo: 'TODO(#4946+): associate labels with form controls (HTML/CMS).',
	},
	'slow-origin': {
		track: 'origins',
		todo: 'TODO(open PR): CDN/cache/origin tuning pack from rescue + TTFB signals.',
	},
	'seo-social': {
		track: 'media',
		todo: 'TODO(#4910+): og:image / twitter card meta from social extract.',
	},
};

const DEFERRED_PACK_KEYS = Object.keys(DEFERRED_PACK_HOOKS);

function packFindingId(finding) {
	if (!finding || typeof finding !== 'object') return '';
	const id = String(finding.id || '').trim();
	if (id) return id;
	return String(finding.key || finding.id || '').trim();
}

function escapeHtml(text) {
	return String(text || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function findingTitle(finding, key) {
	const title = String((finding && finding.title) || '').trim();
	return title || key;
}

function findingEvidenceSnippet(finding) {
	const raw =
		(finding && (finding.evidence || finding.detail || finding.fix)) ||
		'';
	return String(raw)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 1200);
}

function packForGeoLlms(finding, ctx) {
	const after = String((ctx.fixkit && ctx.fixkit.llmsTxt) || '').trim();
	if (!after) return null;
	const llms = (ctx.extras && ctx.extras.llms) || {};
	const before = llms.html ? '' : String(llms.body || '');
	return {
		kind: 'git',
		findingId: packFindingId(finding) || 'geo-llms',
		path: 'llms.txt',
		before,
		after,
		host: ctx.host,
		reportId: ctx.reportId,
		url: ctx.origin,
		note: 'Queued from review finding geo-llms (#4391).',
	};
}

function packForTitleMissing(finding, ctx) {
	const pages = Array.isArray(finding.pages) ? finding.pages.filter(Boolean) : [];
	if (!pages.length) return null;
	const items = pages
		.slice(0, 40)
		.map((path) => '<li><code>' + escapeHtml(path) + '</code></li>')
		.join('');
	const bodyHtml =
		'<p>These indexable pages had no &lt;title&gt; in the crawl:</p><ul>' +
		items +
		'</ul><p>Give each page a unique title aligned with its H1 or main heading.</p>';
	return {
		kind: 'cms',
		findingId: packFindingId(finding) || 'seo-title-missing',
		title: 'Add missing page titles',
		bodyHtml,
		host: ctx.host,
		reportId: ctx.reportId,
		url: ctx.origin,
		note: 'Queued from review finding seo-title-missing (#4391).',
	};
}

/** CMS stub so desk can queue intent before a full git/CMS generator lands. */
function packDeferredStub(key, finding, ctx) {
	const hook = DEFERRED_PACK_HOOKS[key];
	if (!hook) return null;
	const evidence = findingEvidenceSnippet(finding);
	const bodyHtml =
		'<p><strong>Fix-diff stub</strong> (' +
		escapeHtml(hook.track) +
		' track, #4946). Operator desk preview only — not auto-published.</p>' +
		(evidence ? '<p>' + escapeHtml(evidence) + '</p>' : '') +
		'<p><em>' +
		escapeHtml(hook.todo) +
		'</em></p>';
	return {
		kind: 'cms',
		findingId: packFindingId(finding) || key,
		title: 'Stub: ' + findingTitle(finding, key),
		bodyHtml,
		host: ctx.host,
		reportId: ctx.reportId,
		url: ctx.origin,
		note: 'Deferred non-cyber fix-diff stub for ' + key + ' (' + hook.track + ').',
		stub: true,
		track: hook.track,
	};
}

const IMPLEMENTED_PACK_BUILDERS = {
	'geo-llms': packForGeoLlms,
	'seo-title-missing': packForTitleMissing,
};

const PACK_BUILDERS = Object.assign({}, IMPLEMENTED_PACK_BUILDERS);
for (const key of DEFERRED_PACK_KEYS) {
	PACK_BUILDERS[key] = (finding, ctx) => packDeferredStub(key, finding, ctx);
}

module.exports = {
	DEFAULT_NONCYBER_KEYS,
	DEFAULT_SEO_KEYS: DEFAULT_NONCYBER_KEYS,
	DEFERRED_PACK_HOOKS,
	DEFERRED_PACK_KEYS,
	IMPLEMENTED_PACK_BUILDERS,
	PACK_BUILDERS,
	packForGeoLlms,
	packForTitleMissing,
	packDeferredStub,
};