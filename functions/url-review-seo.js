'use strict';

/* SEO meta findings (#4905, parent #4904). Pure helpers that read pages the review already
   crawled: titles, descriptions, canonicals. Nothing is sent and no URL is probed.
   Extracted from url-review-insights.js so the SEO lane can grow like the cyber modules
   (unit tests, watch kinds, fix-diff packs) without living only inside analyze(). */

const { say, some } = require('./url-review-findings-en');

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
			say('seo-canonical-missing.evidence', {
				list: some(
					noCanonical.map((page) => pagePath(page)),
					4
				),
			}),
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
			say('listDot', {
				list: some(
					untitled.map((page) => pagePath(page)),
					4
				),
			}),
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

module.exports = {
	TITLE_MAX,
	normal,
	pathOf,
	groupBy,
	metaFindings,
	findings,
};
