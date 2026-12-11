'use strict';

/* SEO meta findings (#4905, parent #4904). Pure helpers that read pages the review already
   crawled: titles, descriptions, canonicals. Nothing is sent and no URL is probed.
   Extracted from url-review-insights.js so the SEO lane can grow like the cyber modules
   (unit tests, watch kinds, fix-diff packs) without living only inside analyze(). */

const { say, some, english } = require('./url-review-findings-en');
const localProfile = require('./url-review-local');
const captureLane = require('./url-review-capture-lane-extract');

const TITLE_MAX = 65;

function normal(url) {
	try {
		const u = new URL(url);
		u.hash = '';
		if (u.pathname !== '/' && u.pathname.endsWith('/')) u.pathname = u.pathname.slice(0, -1);
		return u.href;
	} catch (error) {
		return String(url || '');
	}
}

function pathOf(url) {
	try {
		return new URL(url).pathname || '/';
	} catch (error) {
		return '/';
	}
}

function pagePath(page) {
	return page && (page.path || pathOf(page.url));
}

function groupBy(pages, indexablePaths, getter) {
	const map = new Map();
	(pages || []).forEach((page) => {
		const path = pagePath(page);
		if (indexablePaths && !indexablePaths.has(path)) return;
		const value = getter(page);
		if (!value) return;
		if (!map.has(value)) map.set(value, { paths: [], urls: new Set() });
		const entry = map.get(value);
		entry.paths.push(path);
		entry.urls.add(normal(page.url));
	});
	return [...map.entries()]
		.filter((pair) => pair[1].urls.size > 1)
		.map(([value, entry]) => ({ value, paths: entry.paths }));
}

/** Titles, descriptions, canonicals, duplicate meta. Call with the same `add` closure as insights. */
function metaFindings(pages, add, opts) {
	const options = opts || {};
	const read = (pages || []).filter((page) => page && page.inspect);
	if (!read.length || typeof add !== 'function') return { keys: [] };
	const indexablePaths = options.indexablePaths || new Set(read.map(pagePath));
	const noindexPaths = options.noindexPaths || new Set();
	const emitted = [];
	let bundleNote = captureLane.evidenceSuffix(options.captureBundle, 'seo');
	const withBundle = (text) => {
		if (!bundleNote) return text;
		const suffix = bundleNote;
		bundleNote = '';
		return english(text) + suffix;
	};

	const noCanonical = read.filter(
		(page) => !(page.inspect.seo && page.inspect.seo.canonicalAbs) && !noindexPaths.has(pagePath(page))
	);
	if (noCanonical.length) {
		add(
			'SEO',
			'risk',
			'low',
			'seo-canonical-missing',
			say('seo-canonical-missing.title', { n: noCanonical.length }),
			withBundle(
				say('seo-canonical-missing.evidence', {
					list: some(
						noCanonical.map((page) => pagePath(page)),
						4
					),
				})
			),
			say('seo-canonical-missing.fix'),
			{ pages: noCanonical.map(pagePath), effort: 'minutes', cases: ['CT-02'] }
		);
		emitted.push('seo-canonical-missing');
	}

	const untitled = read.filter((page) => !page.inspect.title);
	if (untitled.length) {
		add(
			'SEO',
			'fail',
			'high',
			'seo-title-missing',
			say('seo-title-missing.title', { n: untitled.length }),
			withBundle(
				say('listDot', {
					list: some(
						untitled.map((page) => pagePath(page)),
						4
					),
				})
			),
			say('seo-title-missing.fix'),
			{ pages: untitled.map(pagePath), effort: 'minutes', cases: ['FN-02', 'FN-07'] }
		);
		emitted.push('seo-title-missing');
	} else {
		add(
			'SEO',
			'pass',
			'info',
			'seo-title-missing',
			say('seo-title-missing.pass.title'),
			say('pagesChecked', { n: read.length }),
			'',
			{ cases: ['FN-02', 'FN-07'] }
		);
		emitted.push('seo-title-missing');
	}

	const dupTitles = groupBy(read, indexablePaths, (page) => page.inspect.title);
	if (dupTitles.length) {
		add(
			'SEO',
			'risk',
			'medium',
			'seo-duplicate-titles',
			say('seo-duplicate-titles.title', { n: dupTitles.length }),
			say('listDot', {
				list: {
					items: dupTitles
						.slice(0, 3)
						.map((item) => say('seo-duplicate.row', { value: item.value.slice(0, 70), pages: some(item.paths, 3) })),
					sep: '. ',
				},
			}),
			say('seo-duplicate-titles.fix'),
			{
				pages: [].concat.apply(
					[],
					dupTitles.map((item) => item.paths)
				),
				effort: 'hours',
				cases: ['FN-08'],
			}
		);
		emitted.push('seo-duplicate-titles');
	}

	const noDescription = read.filter((page) => !page.inspect.description);
	if (noDescription.length) {
		add(
			'SEO',
			'risk',
			'medium',
			'seo-description-missing',
			say('seo-description-missing.title', { n: noDescription.length }),
			say('seo-description-missing.evidence', {
				list: some(
					noDescription.map((page) => pagePath(page)),
					4
				),
			}),
			say('seo-description-missing.fix'),
			{ pages: noDescription.map(pagePath), effort: 'hours', cases: ['CT-01'] }
		);
		emitted.push('seo-description-missing');
	} else {
		add(
			'SEO',
			'pass',
			'info',
			'seo-description-missing',
			say('seo-description-missing.pass.title'),
			say('pagesChecked', { n: read.length }),
			'',
			{ cases: ['CT-01'] }
		);
		emitted.push('seo-description-missing');
	}

	const dupDescriptions = groupBy(read, indexablePaths, (page) => page.inspect.description);
	if (dupDescriptions.length) {
		add(
			'SEO',
			'risk',
			'low',
			'seo-duplicate-descriptions',
			say('seo-duplicate-descriptions.title', { n: dupDescriptions.length }),
			say('listDot', {
				list: {
					items: dupDescriptions
						.slice(0, 2)
						.map((item) => say('seo-duplicate.rowCut', { value: item.value.slice(0, 70), pages: some(item.paths, 3) })),
					sep: '. ',
				},
			}),
			say('seo-duplicate-descriptions.fix'),
			{
				pages: [].concat.apply(
					[],
					dupDescriptions.map((item) => item.paths)
				),
				effort: 'hours',
				cases: ['CT-01'],
			}
		);
		emitted.push('seo-duplicate-descriptions');
	}

	const longTitles = read.filter((page) => (page.inspect.title || '').length > TITLE_MAX);
	if (longTitles.length) {
		add(
			'SEO',
			'risk',
			'low',
			'seo-title-length',
			say('seo-title-length.title', { n: longTitles.length }),
			say('seo-title-length.evidence', {
				list: some(
					longTitles.map((page) => say('pathNote', { path: pagePath(page), note: page.inspect.title.length })),
					4
				),
			}),
			say('seo-title-length.fix'),
			{ pages: longTitles.map(pagePath), effort: 'minutes' }
		);
		emitted.push('seo-title-length');
	}

	return { keys: emitted, dupTitles, dupDescriptions };
}

function findings(input, add) {
	const pages = (input && input.pages) || [];
	return metaFindings(pages, add, {
		indexablePaths: input && input.indexablePaths,
		noindexPaths: input && input.noindexPaths,
	});
}

/* Links, sitemap and viewport findings (#4910, parent #4904). The URL helpers here keep the
   insights semantics (query kept, index.html folded, host lowercased); the meta helpers above
   keep theirs, so the two families do not share normal()/pathOf(). */

function hostOf(value) {
	try {
		return new URL(value).hostname.toLowerCase();
	} catch (error) {
		return '';
	}
}

function normalLink(value) {
	try {
		const url = new URL(value);
		url.hash = '';
		let path = url.pathname.replace(/\/index\.html?$/i, '/');
		if (path.length > 1) path = path.replace(/(?<!\/)\/+$/, '');
		return url.protocol + '//' + url.host.toLowerCase() + path + url.search;
	} catch (error) {
		return String(value || '');
	}
}

function pathQuery(value) {
	try {
		const url = new URL(value);
		return url.pathname + url.search;
	} catch (error) {
		return String(value || '');
	}
}

// Answers aimed at automated readers: a bot check, a refusal, or a rate limit. They say nothing about the page.
function blockedAnswer(page) {
	return !!page.challenge || page.status === 403 || page.status === 429 || (page.status === 503 && !!page.retryAfter);
}

function botCheckSaid(vendor) {
	return say(/^[aeiou]/i.test(vendor) ? 'botCheck.an' : 'botCheck.a', { vendor });
}

function blockedReasonSaid(page) {
	if (page.challenge) return botCheckSaid(page.challenge);
	if (page.status === 429) return say('blocked.429');
	if (page.status === 503) return say('blocked.503');
	return say('blocked.refused', { status: page.status });
}

/** Unanswered, blocked, broken, external and redirect findings. Returns the groups insights also needs for warnings. */
function linkFindings(input, add) {
	const pages = (input && input.pages) || [];
	const home = pages[0] || {};
	const sources = (input && input.sources) || new Map();
	const linked = pages.filter((page) => page.depth > 0);
	const blocked = linked.filter(blockedAnswer);
	const broken = pages
		.map((page, index) => ({ page, index }))
		.filter(({ page }) => page.depth > 0 && page.status >= 400 && !blockedAnswer(page));
	const unanswered = pages.filter((page) => page.depth > 0 && !page.status && !page.challenge);
	if (typeof add !== 'function') return { linked, blocked, broken, unanswered };
	if (unanswered.length) {
		add(
			'SEO',
			'person',
			'info',
			'seo-unanswered-links',
			say('seo-unanswered-links.title', { n: unanswered.length }),
			say('seo-unanswered-links.evidence', {
				list: {
					items: unanswered
						.slice(0, 5)
						.map((page) => say('pathError', { path: page.path || page.url, error: page.error || say('noAnswer') })),
					sep: '. ',
				},
			}),
			say('seo-unanswered-links.fix'),
			{ pages: unanswered.map((page) => page.path || page.url), cases: ['FN-06', 'LK-01'] }
		);
	}
	if (blocked.length) {
		add(
			'SEO',
			'person',
			'info',
			'seo-blocked-links',
			say('seo-blocked-links.title', { n: blocked.length }),
			say('seo-blocked-links.evidence', {
				list: some(
					blocked.map((page) => say('pathNote', { path: page.path || page.url, note: blockedReasonSaid(page) })),
					4
				),
			}),
			say('seo-blocked-links.fix'),
			{ pages: blocked.map((page) => page.path || page.url), cases: ['FN-06', 'LK-01'] }
		);
	}
	if (broken.length) {
		add(
			'SEO',
			'fail',
			'high',
			'seo-broken-links',
			say('seo-broken-links.title', { n: broken.length }),
			say('listDot', {
				list: {
					items: broken.slice(0, 5).map(({ page, index }) =>
						say('seo-broken-links.row', {
							path: page.path || page.url,
							status: page.status || page.error || say('nothing'),
							from: sources.get(index) ? say('linkedFrom', { list: some(sources.get(index), 2) }) : '',
						})
					),
					sep: '. ',
				},
			}),
			say('seo-broken-links.fix'),
			{ pages: broken.map(({ page }) => page.path || page.url), effort: 'hours', cases: ['FN-06', 'LK-01'] }
		);
	} else if (pages.length > 1 && !unanswered.length && !blocked.length) {
		add(
			'SEO',
			'pass',
			'info',
			'seo-broken-links',
			say('seo-broken-links.pass.title'),
			say('seo-broken-links.pass.evidence', { n: pages.length - 1 }),
			'',
			{ cases: ['FN-06', 'LK-01'] }
		);
	}
	const outbound = input.outbound;
	if (outbound && (outbound.checked || outbound.httpCount)) {
		const ofKind = (kind) => (outbound.rows || []).filter((row) => row.kind === kind);
		const linkedFrom = (row) => (row.from && row.from.length ? say('linkedFrom', { list: some(row.from, 2) }) : '');
		const fromPages = (list) => [
			...new Set(
				[].concat.apply(
					[],
					list.map((row) => row.from || [])
				)
			),
		];
		const checked = say('seo-external.checked', {
			n: outbound.checked,
			of: outbound.found > outbound.checked ? say('seo-external.of', { found: outbound.found }) : '',
		});
		const dead = ofKind('broken');
		if (dead.length)
			add(
				'SEO',
				'risk',
				'medium',
				'seo-external-links',
				say('seo-external-links.title', { n: dead.length }),
				say('seo-external-links.evidence', {
					list: {
						items: dead
							.slice(0, 5)
							.map((row) =>
								row.error
									? say('seo-external.gave', { url: row.url, error: row.error, from: linkedFrom(row) })
									: say('seo-external.answered', { url: row.url, status: row.status, from: linkedFrom(row) })
							),
						sep: '. ',
					},
					checked,
				}),
				say('seo-external-links.fix'),
				{ pages: fromPages(dead), count: dead.length, effort: 'hours' }
			);
		else if (outbound.checked)
			add(
				'SEO',
				'pass',
				'info',
				'seo-external-links',
				say('seo-external-links.pass.title'),
				say('seo-external-links.pass.evidence', { n: outbound.ok || 0, checked }),
				''
			);
		const moved = ofKind('moved');
		if (moved.length)
			add(
				'SEO',
				'risk',
				'low',
				'seo-external-moved',
				say('seo-external-moved.title', { n: moved.length }),
				say('seo-external-moved.evidence', {
					list: some(
						moved.map((row) =>
							say('seo-external-moved.row', {
								url: row.url,
								final: row.final || say('seo-external-moved.http'),
								from: linkedFrom(row),
							})
						),
						4
					),
				}),
				say('seo-external-moved.fix'),
				{ pages: fromPages(moved), count: moved.length, effort: 'hours' }
			);
		const refused = ofKind('blocked');
		if (refused.length)
			add(
				'SEO',
				'person',
				'info',
				'seo-external-blocked',
				say('seo-external-blocked.title', { n: refused.length }),
				say('seo-external-blocked.evidence', {
					list: some(
						refused.map((row) => say('seo-external.answered', { url: row.url, status: row.status, from: '' })),
						4
					),
				}),
				say('seo-external-blocked.fix'),
				{ pages: fromPages(refused), count: refused.length }
			);
		if (outbound.httpCount)
			add(
				'SEO',
				'risk',
				'low',
				'seo-external-http',
				say('seo-external-http.title', { n: outbound.httpCount }),
				say('seo-external-http.evidence', {
					list: some(
						(outbound.http || []).map((row) => say('urlFrom', { url: row.url, from: linkedFrom(row) })),
						4
					),
				}),
				say('seo-external-http.fix'),
				{ pages: fromPages(outbound.http || []), count: outbound.httpCount, effort: 'minutes' }
			);
	}

	const redirected = pages.filter((page) => page.depth > 0 && page.hops > 0 && !blockedAnswer(page));
	if (redirected.length) {
		add(
			'SEO',
			'risk',
			'low',
			'seo-internal-redirects',
			say('seo-internal-redirects.title', { n: redirected.length }),
			say('seo-internal-redirects.evidence', {
				list: {
					items: redirected
						.slice(0, 4)
						.map((page) => say('pathArrow', { from: pathQuery(page.requested || ''), to: page.path })),
				},
			}),
			say('seo-internal-redirects.fix'),
			{ pages: redirected.map((page) => page.path), effort: 'minutes' }
		);
	}

	if ((home.hops || 0) >= 2) {
		add(
			'SEO',
			'risk',
			'low',
			'seo-redirect-chain',
			say('seo-redirect-chain.title', { hops: home.hops }),
			say('seo-redirect-chain.evidence', { hops: home.hops, path: home.path }),
			say('seo-redirect-chain.fix'),
			{ effort: 'minutes' }
		);
	}
	return { linked, blocked, broken, unanswered };
}

/** Sitemap compared with the crawl. Returns the sitemap report insights puts on the result. */
function sitemapFindings(input, add) {
	const { pages, home, indexable, indexability, origin, host, robots } = input;
	const sitemap = input.sitemap || {};
	const sitemapSet = new Set((sitemap.urls || []).map(normal));
	const sitemapReport = {
		found: !!(sitemap.urls && sitemap.urls.length),
		source: sitemap.source || '',
		count: (sitemap.urls || []).length,
		status: sitemap.status || 0,
		partial: !!sitemap.partial,
		notListed: [],
		listedNotIndexable: [],
		notLinked: [],
		offHost: 0,
	};
	if (sitemapReport.found) {
		sitemapReport.offHost = (sitemap.urls || []).filter((url) => hostOf(url) !== host).length;
		// A partial read cannot prove a page is absent from the rest of the sitemap.
		if (!sitemapReport.partial)
			sitemapReport.notListed = indexable
				.filter((row) => !sitemapSet.has(normalLink(origin + row.path)))
				.map((row) => row.path)
				.slice(0, 40);
		const listedRows = indexability
			.filter((row) => !row.indexable && sitemapSet.has(normalLink(origin + row.path)))
			.slice(0, 40);
		sitemapReport.listedNotIndexable = listedRows.map((row) => row.path + ' (' + row.reason + ')');
		const linked = new Set();
		pages.forEach((page) =>
			((page.inspect && page.inspect.links) || []).forEach((link) => linked.add(normalLink(link)))
		);
		linked.add(normalLink(home.url));
		sitemapReport.notLinked = (sitemap.urls || [])
			.filter((url) => hostOf(url) === host && !linked.has(normalLink(url)))
			.map(pathOf)
			.slice(0, 40);
		if (sitemapReport.listedNotIndexable.length) {
			add(
				'SEO',
				'risk',
				'medium',
				'seo-sitemap-dirty',
				say('seo-sitemap-dirty.title', { n: listedRows.length }),
				say('listDot', {
					list: some(
						listedRows.map((row) => say('pathNote', { path: row.path, note: row.reasonMsg || row.reason })),
						4
					),
				}),
				say('seo-sitemap-dirty.fix'),
				{ pages: sitemapReport.listedNotIndexable, effort: 'minutes', cases: ['SEO-03'] }
			);
		}
		if (sitemapReport.notListed.length) {
			add(
				'SEO',
				'risk',
				'low',
				'seo-sitemap-missing-pages',
				say('seo-sitemap-missing-pages.title', { n: sitemapReport.notListed.length }),
				say('listDot', { list: some(sitemapReport.notListed, 4) }),
				say('seo-sitemap-missing-pages.fix'),
				{ pages: sitemapReport.notListed, effort: 'minutes', cases: ['SEO-03'] }
			);
		}
		if (sitemapReport.offHost) {
			const offHosts = {};
			(sitemap.urls || [])
				.map(hostOf)
				.filter((name) => name !== host)
				.forEach((name) => {
					offHosts[name] = (offHosts[name] || 0) + 1;
				});
			const offRows = Object.keys(offHosts)
				.sort((a, b) => offHosts[b] - offHosts[a])
				.map((name) => say('pathNote', { path: name || say('seo-sitemap-offhost.unreadable'), note: offHosts[name] }));
			add(
				'SEO',
				'risk',
				'medium',
				'seo-sitemap-offhost',
				say('seo-sitemap-offhost.title', { n: sitemapReport.offHost }),
				say('seo-sitemap-offhost.evidence', { source: pathQuery(sitemapReport.source), list: some(offRows, 3), host }),
				say('seo-sitemap-offhost.fix'),
				{ count: sitemapReport.offHost, effort: 'minutes', cases: ['SEO-03'] }
			);
		}
		if (!sitemapReport.listedNotIndexable.length && !sitemapReport.notListed.length && !sitemapReport.offHost) {
			if (sitemapReport.partial)
				add(
					'SEO',
					'pass',
					'info',
					'seo-sitemap',
					say('seo-sitemap.partial.title'),
					say('seo-sitemap.partial.evidence', { n: sitemapReport.count, source: pathQuery(sitemapReport.source) }),
					'',
					{ cases: ['SEO-03'] }
				);
			else
				add(
					'SEO',
					'pass',
					'info',
					'seo-sitemap',
					say('seo-sitemap.pass.title'),
					say('seo-sitemap.pass.evidence', { n: sitemapReport.count, source: pathQuery(sitemapReport.source) }),
					'',
					{ cases: ['SEO-03'] }
				);
		}
	} else {
		add(
			'SEO',
			'risk',
			'medium',
			'seo-sitemap',
			say('seo-sitemap.title'),
			robots.sitemaps.length ? say('seo-sitemap.named', { url: robots.sitemaps[0] }) : say('seo-sitemap.none'),
			say('seo-sitemap.fix'),
			{ effort: 'hours', cases: ['SEO-03'] }
		);
	}
	return sitemapReport;
}

/** The viewport meta check. `face` is the home page's inspect object. */
function viewportFindings(face, add) {
	if (!(face.signals && face.signals.viewport)) {
		add(
			'SEO',
			'fail',
			'high',
			'seo-viewport',
			say('seo-viewport.title'),
			say('seo-viewport.evidence'),
			say('seo-viewport.fix'),
			{ effort: 'minutes', cases: ['MB-01', 'VIS-02'] }
		);
	} else {
		add('SEO', 'pass', 'info', 'seo-viewport', say('seo-viewport.pass.title'), say('seo-viewport.pass.evidence'), '', {
			cases: ['MB-01', 'VIS-02'],
		});
	}
}

/* Structured data, social previews, and favicon (#4924, parent #4904). Same findings and emit order the
   inline blocks in analyze() had: schema first, then social/share-image/favicon after the local-business check. */

const REQUIRED_PROPS = {
	Organization: ['name', 'url'],
	LocalBusiness: ['name', 'address'],
	Person: ['name'],
	WebSite: ['name', 'url'],
	Article: ['headline', 'author', 'datePublished'],
	BlogPosting: ['headline', 'author', 'datePublished'],
	NewsArticle: ['headline', 'author', 'datePublished'],
	Product: ['name', ['offers', 'review', 'aggregateRating']],
	BreadcrumbList: ['itemListElement'],
	FAQPage: ['mainEntity'],
	Event: ['name', 'startDate', 'location'],
	Recipe: ['name', 'image'],
	JobPosting: ['title', 'datePosted', 'hiringOrganization'],
	SoftwareApplication: ['name', ['offers', 'aggregateRating']],
	VideoObject: ['name', 'thumbnailUrl', 'uploadDate'],
};

// The path alone when the address stays on the page's scheme, host, and port; otherwise the whole URL.
function shownAgainst(value, base) {
	try {
		const url = new URL(value);
		return url.origin === new URL(base).origin ? url.pathname + url.search : url.toString();
	} catch (error) {
		return pathQuery(value);
	}
}

function schemaFindings(read, add) {
	const schemaErrors = read.reduce((sum, page) => sum + ((page.inspect.schema && page.inspect.schema.errors) || 0), 0);
	const schemaGaps = [];
	const schemaTypes = new Set();
	read.forEach((page) => {
		((page.inspect.schema && page.inspect.schema.items) || []).forEach((item) => {
			(item.types || []).forEach((type) => schemaTypes.add(type));
			(item.types || []).forEach((type) => {
				const need = REQUIRED_PROPS[type] || (localProfile.isLocalType(type) ? REQUIRED_PROPS.LocalBusiness : null);
				if (!need) return;
				const missing = need
					.filter((prop) =>
						Array.isArray(prop) ? !prop.some((one) => item.props.indexOf(one) !== -1) : item.props.indexOf(prop) === -1
					)
					.map((prop) => (Array.isArray(prop) ? { items: prop, join: 'or' } : prop));
				if (missing.length)
					schemaGaps.push(say('seo-schema.gap', { path: page.path, type, props: { items: missing } }));
			});
		});
	});
	if (schemaErrors) {
		const brokenOn = read.filter((page) => page.inspect.schema && page.inspect.schema.errors).map((page) => page.path);
		add(
			'SEO',
			'fail',
			'medium',
			'seo-schema-parse',
			say('seo-schema-parse.title', { n: schemaErrors }),
			say('seo-schema-parse.evidence', { list: some(brokenOn, 4) }),
			say('seo-schema-parse.fix'),
			{ pages: brokenOn, count: schemaErrors, effort: 'minutes', cases: ['CT-04'] }
		);
	}
	if (schemaGaps.length) {
		add(
			'SEO',
			'risk',
			'medium',
			'seo-schema-props',
			say('seo-schema-props.title', { n: schemaGaps.length }),
			say('listDot', { list: some(schemaGaps, 3) }),
			say('seo-schema-props.fix'),
			{ count: schemaGaps.length, effort: 'hours', cases: ['CT-04'] }
		);
	}
	if (!schemaTypes.size) {
		add(
			'SEO',
			'risk',
			'low',
			'seo-schema',
			say('seo-schema.title'),
			say('seo-schema.evidence'),
			say('seo-schema.fix'),
			{ effort: 'hours', cases: ['CT-04'] }
		);
	} else if (!schemaErrors && !schemaGaps.length) {
		add(
			'SEO',
			'pass',
			'info',
			'seo-schema',
			say('seo-schema.pass.title'),
			say('seo-schema.pass.evidence', { list: some([...schemaTypes], 6) }),
			'',
			{ cases: ['CT-04'] }
		);
	}
	return { schemaTypes, schemaErrors, schemaGaps };
}

function socialFindings(input, add) {
	const { face, home, extras } = input;
	const social = face.social || {};
	const socialMissing = [];
	if (!social.ogTitle) socialMissing.push('og:title');
	if (!social.ogDescription) socialMissing.push('og:description');
	if (!social.ogImage) socialMissing.push('og:image');
	if (!social.ogUrl) socialMissing.push('og:url');
	if (!social.twitterCard) socialMissing.push('twitter:card');
	if (social.ogImage && !/^https:\/\//i.test(social.ogImage)) socialMissing.push(say('seo-social.httpsImage'));
	if (socialMissing.length) {
		add(
			'SEO',
			'risk',
			socialMissing.indexOf('og:image') !== -1 ? 'medium' : 'low',
			'seo-social',
			say('seo-social.title', { list: some(socialMissing, 5) }),
			say('seo-social.evidence'),
			say('seo-social.fix'),
			{ effort: 'minutes', cases: ['CT-03'] }
		);
	} else {
		add('SEO', 'pass', 'info', 'seo-social', say('seo-social.pass.title'), say('seo-social.pass.evidence'), '', {
			cases: ['CT-03'],
		});
	}
	if (
		social.ogUrl &&
		face.seo &&
		face.seo.canonicalAbs &&
		normalLink(social.ogUrl) !== normalLink(face.seo.canonicalAbs)
	) {
		add(
			'SEO',
			'risk',
			'low',
			'seo-social-url',
			say('seo-social-url.title'),
			say('seo-social-url.evidence', {
				ogUrl: shownAgainst(social.ogUrl, home.url),
				canonical: shownAgainst(face.seo.canonicalAbs, home.url),
			}),
			say('seo-social-url.fix'),
			{ effort: 'minutes', cases: ['CT-03'] }
		);
	}
	const shareImage = extras.shareImage || null;
	if (shareImage && social.ogImage) {
		const notImage = shareImage.contentType && !/^image\//i.test(shareImage.contentType);
		if (!shareImage.status || shareImage.status >= 400 || notImage) {
			add(
				'SEO',
				'fail',
				'medium',
				'seo-social-image',
				say('seo-social-image.broken.title'),
				say('seo-social-image.broken.evidence', {
					url: shownAgainst(social.ogImage, home.url),
					detail: notImage
						? say('seo-social-image.broken.notImage', { type: shareImage.contentType })
						: say('seo-social-image.broken.status', { status: shareImage.status || say('noAnswer') }),
				}),
				say('seo-social-image.broken.fix'),
				{ effort: 'minutes', cases: ['CT-03'] }
			);
		} else if (shareImage.overLimit || shareImage.bytes > 300 * 1024) {
			add(
				'SEO',
				'risk',
				'low',
				'seo-social-image',
				say('seo-social-image.large.title'),
				say('seo-social-image.large.evidence', {
					url: shownAgainst(social.ogImage, home.url),
					kb: Math.max(301, Math.round((shareImage.bytes || 307200) / 1024)),
				}),
				say('seo-social-image.large.fix'),
				{ effort: 'minutes', cases: ['CT-03'] }
			);
		}
	}
	if (!face.icon)
		add(
			'SEO',
			'risk',
			'low',
			'seo-favicon',
			say('seo-favicon.title'),
			say('seo-favicon.evidence'),
			say('seo-favicon.fix'),
			{ effort: 'minutes' }
		);
}

/* Language alternates (#4934, parent #4904). Moved out of insights.js with the same messages
   and the same verdicts, and hardened in how the three checks resolve URLs:
   - self reference and return link match through every address a page was reached by
     (final URL and the requested one), so a redirect or a trailing-slash/index.html
     variant is not reported as a missing link;
   - the return link is resolved to a crawled page before comparing, so the target may
     point back through any of the source page's aliases;
   - a repeated <link> is one alternate, and one pair or one bad code is reported once
     per page however often the tag is repeated;
   - codes are compared case-insensitively and trimmed.
   A target that was not crawled, is not indexable, or has no inspect data cannot be
   checked for a return link and is not reported (nothing was observed). */
const HREFLANG_CODE = /^(x-default|[a-z]{2,3}(-[a-z]{4})?(-[a-z0-9]{2,4})?)$/i;

function pageAddresses(page) {
	const set = new Set();
	if (page && page.url) set.add(normalLink(page.url));
	if (page && page.requested) set.add(normalLink(page.requested));
	return set;
}

function hreflangOf(page) {
	const alts = (page && page.inspect && page.inspect.seo && page.inspect.seo.hreflang) || [];
	const seen = new Set();
	const out = [];
	alts.forEach((alt) => {
		if (!alt) return;
		const lang = String(alt.lang || '')
			.trim()
			.toLowerCase();
		const href = String(alt.href || '');
		const key = lang + '|' + normalLink(href);
		if (seen.has(key)) return;
		seen.add(key);
		out.push({ lang, href });
	});
	return out;
}

function linksBack(from, to, byUrl) {
	const mine = pageAddresses(to);
	return hreflangOf(from).some((alt) => {
		const key = normalLink(alt.href);
		return mine.has(key) || byUrl.get(key) === to;
	});
}

function hreflangFindings(input, add) {
	const read = (input && input.read) || [];
	const indexablePaths = (input && input.indexablePaths) || new Set();
	let byUrl = input && input.byUrl;
	if (!byUrl) {
		byUrl = new Map();
		read.forEach((page) => {
			pageAddresses(page).forEach((key) => byUrl.set(key, page));
		});
	}
	const issues = [];
	read.forEach((page) => {
		const alts = hreflangOf(page);
		if (!alts.length || !indexablePaths.has(page.path)) return;
		const mine = pageAddresses(page);
		if (!alts.some((alt) => mine.has(normalLink(alt.href)) || byUrl.get(normalLink(alt.href)) === page))
			issues.push(say('seo-hreflang.noSelf', { path: page.path }));
		const badCodes = new Set();
		const noBack = new Set();
		alts.forEach((alt) => {
			if (!HREFLANG_CODE.test(alt.lang) && !badCodes.has(alt.lang)) {
				badCodes.add(alt.lang);
				issues.push(say('seo-hreflang.badCode', { path: page.path, code: alt.lang }));
			}
			const target = byUrl.get(normalLink(alt.href));
			if (!target || !target.inspect || target === page || !indexablePaths.has(target.path)) return;
			if (noBack.has(target.path) || linksBack(target, page, byUrl)) return;
			noBack.add(target.path);
			issues.push(say('seo-hreflang.noBack', { target: target.path, path: page.path }));
		});
	});
	if (issues.length) {
		add(
			'SEO',
			'risk',
			'medium',
			'seo-hreflang',
			say('seo-hreflang.title', { n: issues.length }),
			say('listDot', { list: some(issues, 3) }),
			say('seo-hreflang.fix'),
			{ count: issues.length, effort: 'hours', cases: ['SEO-02'] }
		);
	} else if (read.some((page) => hreflangOf(page).length)) {
		add('SEO', 'pass', 'info', 'seo-hreflang', say('seo-hreflang.pass.title'), say('seo-hreflang.pass.evidence'), '', {
			cases: ['SEO-02'],
		});
	}
	return { issues };
}

module.exports = {
	TITLE_MAX,
	normal,
	pathOf,
	groupBy,
	metaFindings,
	findings,
	hostOf,
	normalLink,
	pathQuery,
	blockedAnswer,
	botCheckSaid,
	blockedReasonSaid,
	linkFindings,
	sitemapFindings,
	viewportFindings,
	REQUIRED_PROPS,
	shownAgainst,
	schemaFindings,
	socialFindings,
	HREFLANG_CODE,
	hreflangOf,
	hreflangFindings,
};
