'use strict';

/* Non-cyber fix-diff pack builders (#4946 / #4986 / parent #4904).
   Full generators for keys stable on main; CMS stubs + track hooks for wave-4 / open PR slices. */

/** High-frequency non-cyber keys with deterministic CMS packs (#4986); opt in via fixDiffEnqueue.keys. */
const HIGH_FREQUENCY_NONCYBER_KEYS = [
	'forms-label',
	'forms-submit',
	'an-origins-cookies',
	'an-origins',
];

/** Keys with desk-ready surgical packs today (same as former wire SEO slice). */
const DEFAULT_NONCYBER_KEYS = [
	'geo-llms',
	'seo-title-missing',
	'seo-description-missing',
	'seo-canonical-missing',
];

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

function findingFixSnippet(finding) {
	return String((finding && finding.fix) || '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 1200);
}

function originsSummaryFromCtx(ctx) {
	const extras = (ctx && ctx.extras) || {};
	if (extras.origins && typeof extras.origins === 'object') return extras.origins;
	const browser = extras.browser;
	if (browser && browser.origins && typeof browser.origins === 'object') return browser.origins;
	return null;
}

function hostStringsFromFinding(finding) {
	const raw = finding && finding.hosts;
	if (!Array.isArray(raw)) return [];
	return raw.map((item) => String(item || '').trim()).filter(Boolean).slice(0, 40);
}

function cookieHostStringsFromCtx(ctx) {
	const summary = originsSummaryFromCtx(ctx);
	const hosts = summary && Array.isArray(summary.hosts) ? summary.hosts : [];
	return hosts
		.filter((row) => row && row.cookies > 0)
		.map((row) => String(row.host || '').trim())
		.filter(Boolean)
		.slice(0, 40);
}

function originHostStringsFromCtx(ctx) {
	const summary = originsSummaryFromCtx(ctx);
	const hosts = summary && Array.isArray(summary.hosts) ? summary.hosts : [];
	return hosts
		.map((row) => String((row && row.host) || '').trim())
		.filter(Boolean)
		.slice(0, 40);
}

function flattenFormsUxLabelSamples(formsUx) {
	const label = formsUx && formsUx.label;
	const samples = (label && label.samples) || {};
	return []
		.concat(samples.none || [], samples.placeholder || [], samples.orphan || [])
		.map((item) => String(item || '').trim())
		.filter(Boolean)
		.slice(0, 12);
}

function packForGuidanceCms(finding, ctx, opts) {
	const key = opts.key;
	const evidence = findingEvidenceSnippet(finding);
	const fix = findingFixSnippet(finding);
	if (!evidence && !(opts.bullets && opts.bullets.length)) return null;
	const bullets = Array.isArray(opts.bullets) ? opts.bullets.filter(Boolean) : [];
	const listHtml = bullets.length
		? '<ul>' + bullets.map((item) => '<li>' + item + '</li>').join('') + '</ul>'
		: '';
	const bodyHtml =
		(evidence ? '<p>' + escapeHtml(evidence) + '</p>' : '') +
		listHtml +
		(fix ? '<p><strong>Recommended fix</strong> ' + escapeHtml(fix) + '</p>' : '');
	return {
		kind: 'cms',
		findingId: packFindingId(finding) || key,
		title: opts.title || findingTitle(finding, key),
		bodyHtml,
		host: ctx.host,
		reportId: ctx.reportId,
		url: ctx.origin,
		note: 'Queued from review finding ' + key + ' (#4986).',
	};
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

function packForSeoPages(finding, ctx, opts) {
	const pages = Array.isArray(finding.pages) ? finding.pages.filter(Boolean) : [];
	if (!pages.length) return null;
	const key = opts.key;
	const items = pages
		.slice(0, 40)
		.map((path) => '<li><code>' + escapeHtml(path) + '</code></li>')
		.join('');
	return {
		kind: 'cms',
		findingId: packFindingId(finding) || key,
		title: opts.title,
		bodyHtml: '<p>' + opts.intro + '</p><ul>' + items + '</ul><p>' + opts.outro + '</p>',
		host: ctx.host,
		reportId: ctx.reportId,
		url: ctx.origin,
		note: 'Queued from review finding ' + key + ' (#4905).',
	};
}

function packForTitleMissing(finding, ctx) {
	return packForSeoPages(finding, ctx, {
		key: 'seo-title-missing',
		title: 'Add missing page titles',
		intro: 'These indexable pages had no &lt;title&gt; in the crawl:',
		outro: 'Give each page a unique title aligned with its H1 or main heading.',
	});
}

function packForDescriptionMissing(finding, ctx) {
	return packForSeoPages(finding, ctx, {
		key: 'seo-description-missing',
		title: 'Add missing meta descriptions',
		intro: 'These pages had no meta description in the crawl:',
		outro: 'Write a unique description for each page that matches the content.',
	});
}

function packForCanonicalMissing(finding, ctx) {
	return packForSeoPages(finding, ctx, {
		key: 'seo-canonical-missing',
		title: 'Add canonical URLs',
		intro: 'These indexable pages had no absolute canonical in the crawl:',
		outro: 'Point each page at its preferred absolute URL with a rel=canonical link.',
	});
}

function packForFormsLabel(finding, ctx) {
	const samples =
		(finding.samples && finding.samples.length
			? finding.samples
			: flattenFormsUxLabelSamples(ctx.extras && ctx.extras.formsUx)) || [];
	const bullets = samples.map((item) => '<code>' + escapeHtml(item) + '</code>');
	return packForGuidanceCms(finding, ctx, {
		key: 'forms-label',
		title: 'Label form fields on the start page',
		bullets,
	});
}

function packForFormsSubmit(finding, ctx) {
	const formsUx = (ctx.extras && ctx.extras.formsUx) || {};
	const submit = formsUx.submit || {};
	const samples = (submit.samples && [].concat(submit.samples.none || [], submit.samples.dead || [])) || [];
	const bullets = samples
		.filter(Boolean)
		.slice(0, 12)
		.map((item) => '<code>' + escapeHtml(item) + '</code>');
	return packForGuidanceCms(finding, ctx, {
		key: 'forms-submit',
		title: 'Fix submit controls on the start page',
		bullets,
	});
}

function packForAnOrigins(finding, ctx) {
	const hosts = hostStringsFromFinding(finding).length
		? hostStringsFromFinding(finding)
		: originHostStringsFromCtx(ctx);
	const bullets = hosts.map((host) => '<code>' + escapeHtml(host) + '</code>');
	return packForGuidanceCms(finding, ctx, {
		key: 'an-origins',
		title: 'Review third-party hosts on the start page',
		bullets,
	});
}

function packForAnOriginsCookies(finding, ctx) {
	const hosts = hostStringsFromFinding(finding).length
		? hostStringsFromFinding(finding)
		: cookieHostStringsFromCtx(ctx);
	const bullets = hosts.map((host) => '<code>' + escapeHtml(host) + '</code>');
	return packForGuidanceCms(finding, ctx, {
		key: 'an-origins-cookies',
		title: 'Hold third-party cookies until consent',
		bullets,
	});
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
	'seo-description-missing': packForDescriptionMissing,
	'seo-canonical-missing': packForCanonicalMissing,
	'forms-label': packForFormsLabel,
	'forms-submit': packForFormsSubmit,
	'an-origins': packForAnOrigins,
	'an-origins-cookies': packForAnOriginsCookies,
};

const PACK_BUILDERS = Object.assign({}, IMPLEMENTED_PACK_BUILDERS);
for (const key of DEFERRED_PACK_KEYS) {
	PACK_BUILDERS[key] = (finding, ctx) => packDeferredStub(key, finding, ctx);
}

module.exports = {
	HIGH_FREQUENCY_NONCYBER_KEYS,
	DEFAULT_NONCYBER_KEYS,
	DEFAULT_SEO_KEYS: DEFAULT_NONCYBER_KEYS,
	DEFERRED_PACK_HOOKS,
	DEFERRED_PACK_KEYS,
	IMPLEMENTED_PACK_BUILDERS,
	PACK_BUILDERS,
	packForGeoLlms,
	packForTitleMissing,
	packForFormsLabel,
	packForAnOriginsCookies,
	packDeferredStub,
};