'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const seo = require('../../functions/url-review-seo');

const HREFLANG_GOLDEN = path.join(__dirname, 'fixtures/seo-hreflang');

function collect(pages, opts) {
	const findings = [];
	const add = (area, verdict, severity, key, title, evidence, fix, extra) => {
		findings.push(Object.assign({ area, verdict, severity, key, title, evidence, fix }, extra || {}));
	};
	seo.metaFindings(pages, add, opts);
	return findings;
}

function page(path, fields) {
	const inspect = Object.assign({ title: '', description: '', seo: {} }, fields || {});
	return { path, url: 'https://acme.test' + path, inspect };
}

test('metaFindings appends capture bundle DOM note when the SEO lane is ready', () => {
	const findings = collect(
		[page('/', { title: '', description: 'Welcome.', seo: { canonicalAbs: 'https://acme.test/' } })],
		{
			captureBundle: {
				ok: true,
				lanes: { seo: { ready: true, parts: ['dom'], missing: [] } },
				counts: { domHtmlChars: 1200 },
			},
		}
	);
	const row = findings.find((f) => f.key === 'seo-title-missing' && f.verdict === 'fail');
	assert.ok(row);
	const { english } = require('../../functions/url-review-findings-en');
	const evidence = english(row.evidence);
	assert.match(evidence, /capture bundle/i);
	assert.match(evidence, /1200/);
});

test('metaFindings flags missing titles and descriptions', () => {
	const findings = collect([
		page('/', { title: '', description: '' }),
		page('/about', { title: 'About', description: 'We build widgets.' }),
	]);
	const missingTitle = findings.find((f) => f.key === 'seo-title-missing' && f.verdict === 'fail');
	const missingDesc = findings.find((f) => f.key === 'seo-description-missing' && f.verdict === 'risk');
	assert.ok(missingTitle);
	assert.deepEqual(missingTitle.pages, ['/']);
	assert.ok(missingDesc);
	assert.ok(missingDesc.pages.includes('/'));
});

test('metaFindings passes when every page has title and description', () => {
	const findings = collect([
		page('/', { title: 'Home', description: 'Welcome.' }),
		page('/about', { title: 'About', description: 'About us.' }),
	]);
	assert.equal(findings.find((f) => f.key === 'seo-title-missing').verdict, 'pass');
	assert.equal(findings.find((f) => f.key === 'seo-description-missing').verdict, 'pass');
});

test('metaFindings reports duplicate titles across indexable URLs', () => {
	const findings = collect(
		[page('/', { title: 'Same', description: 'A' }), page('/b', { title: 'Same', description: 'B' })],
		{ indexablePaths: new Set(['/', '/b']) }
	);
	const dup = findings.find((f) => f.key === 'seo-duplicate-titles');
	assert.ok(dup);
	assert.equal(dup.verdict, 'risk');
	assert.ok(dup.pages.includes('/') && dup.pages.includes('/b'));
});

test('metaFindings skips canonical on noindex paths', () => {
	const findings = collect([page('/private', { title: 'Private', description: 'Hidden', seo: {} })], {
		indexablePaths: new Set(),
		noindexPaths: new Set(['/private']),
	});
	assert.equal(
		findings.find((f) => f.key === 'seo-canonical-missing'),
		undefined
	);
});

test('metaFindings flags long titles', () => {
	const long = 'A'.repeat(seo.TITLE_MAX + 1);
	const findings = collect([
		page('/', { title: long, description: 'ok', seo: { canonicalAbs: 'https://acme.test/' } }),
	]);
	const row = findings.find((f) => f.key === 'seo-title-length');
	assert.ok(row);
	assert.equal(row.severity, 'low');
});

test('groupBy ignores non-indexable pages', () => {
	const pages = [page('/', { title: 'Same' }), page('/hidden', { title: 'Same' })];
	const groups = seo.groupBy(pages, new Set(['/']), (page) => page.inspect.title);
	assert.equal(groups.length, 0);
});

// Links, sitemap, viewport (#4910, parent #4904)
function sink() {
	const findings = [];
	const add = (area, verdict, severity, key, title, evidence, fix, extra) => {
		findings.push(Object.assign({ area, verdict, severity, key, title, evidence, fix }, extra || {}));
	};
	return { findings, add };
}

function crawled(path, fields) {
	return Object.assign({ path, url: 'https://acme.test' + path, depth: 1, status: 200 }, fields || {});
}

test('blockedAnswer treats bot checks, 403, 429 and 503 with Retry-After as blocked', () => {
	assert.equal(seo.blockedAnswer({ challenge: 'Cloudflare' }), true);
	assert.equal(seo.blockedAnswer({ status: 403 }), true);
	assert.equal(seo.blockedAnswer({ status: 429 }), true);
	assert.equal(seo.blockedAnswer({ status: 503, retryAfter: '10' }), true);
	assert.equal(seo.blockedAnswer({ status: 503 }), false);
	assert.equal(seo.blockedAnswer({ status: 404 }), false);
});

test('hostOf, normalLink and pathQuery keep the insights URL semantics', () => {
	assert.equal(seo.hostOf('https://WWW.Acme.test/x'), 'www.acme.test');
	assert.equal(seo.hostOf('not a url'), '');
	assert.equal(seo.normalLink('https://Acme.test/about/index.html#top'), 'https://acme.test/about');
	assert.equal(seo.normalLink('https://acme.test/a/?q=1'), 'https://acme.test/a?q=1');
	assert.equal(seo.pathQuery('https://acme.test/a?q=1'), '/a?q=1');
});

test('linkFindings emits unanswered, blocked and broken in order and returns the groups', () => {
	const { findings, add } = sink();
	const pages = [
		crawled('/', { depth: 0 }),
		crawled('/down', { status: 0, error: 'timeout' }),
		crawled('/wall', { status: 403 }),
		crawled('/gone', { status: 404 }),
	];
	const sources = new Map([[3, ['/']]]);
	const out = seo.linkFindings({ pages, sources }, add);
	assert.deepEqual(
		findings.map((f) => f.key),
		['seo-unanswered-links', 'seo-blocked-links', 'seo-broken-links']
	);
	assert.equal(findings[2].verdict, 'fail');
	assert.deepEqual(findings[2].pages, ['/gone']);
	assert.equal(out.linked.length, 3);
	assert.equal(out.blocked.length, 1);
	assert.equal(out.broken.length, 1);
	assert.equal(out.unanswered.length, 1);
});

test('linkFindings passes broken-links when every linked page answers', () => {
	const { findings, add } = sink();
	seo.linkFindings({ pages: [crawled('/', { depth: 0 }), crawled('/a')] }, add);
	assert.deepEqual(
		findings.map((f) => [f.key, f.verdict]),
		[['seo-broken-links', 'pass']]
	);
});

test('linkFindings reports external family from outbound rows', () => {
	const { findings, add } = sink();
	const outbound = {
		checked: 4,
		found: 4,
		ok: 0,
		httpCount: 1,
		http: [{ url: 'http://old.test/', from: ['/'] }],
		rows: [
			{ kind: 'broken', url: 'https://dead.test/', status: 404, from: ['/'] },
			{ kind: 'moved', url: 'https://moved.test/', final: 'https://new.test/', from: ['/'] },
			{ kind: 'blocked', url: 'https://wall.test/', status: 403, from: ['/'] },
		],
	};
	seo.linkFindings({ pages: [crawled('/', { depth: 0 })], outbound }, add);
	assert.deepEqual(
		findings.map((f) => f.key),
		['seo-external-links', 'seo-external-moved', 'seo-external-blocked', 'seo-external-http']
	);
	assert.equal(findings[0].verdict, 'risk');
	assert.equal(findings[2].verdict, 'person');
});

test('linkFindings flags internal redirects then a home redirect chain', () => {
	const { findings, add } = sink();
	const pages = [
		crawled('/', { depth: 0, hops: 2 }),
		crawled('/new', { hops: 1, requested: 'https://acme.test/old' }),
		crawled('/wall', { hops: 1, status: 403 }),
	];
	seo.linkFindings({ pages }, add);
	const keys = findings.map((f) => f.key);
	assert.ok(keys.indexOf('seo-internal-redirects') < keys.indexOf('seo-redirect-chain'));
	const internal = findings.find((f) => f.key === 'seo-internal-redirects');
	assert.deepEqual(internal.pages, ['/new']);
});

function sitemapInput(sitemap, rows, extra) {
	const pages = [crawled('/', { depth: 0, inspect: { links: ['https://acme.test/a'] } }), crawled('/a')];
	const indexability = rows || [
		{ path: '/', indexable: true, reason: 'Indexable' },
		{ path: '/a', indexable: true, reason: 'Indexable' },
	];
	return Object.assign(
		{
			pages,
			home: pages[0],
			indexability,
			indexable: indexability.filter((row) => row.indexable),
			origin: 'https://acme.test',
			host: 'acme.test',
			robots: { sitemaps: [] },
			sitemap,
		},
		extra || {}
	);
}

test('sitemapFindings passes a clean complete sitemap and fills the report', () => {
	const { findings, add } = sink();
	const report = seo.sitemapFindings(
		sitemapInput({ urls: ['https://acme.test/', 'https://acme.test/a'], source: 'https://acme.test/sitemap.xml' }),
		add
	);
	assert.deepEqual(
		findings.map((f) => [f.key, f.verdict]),
		[['seo-sitemap', 'pass']]
	);
	assert.equal(report.found, true);
	assert.equal(report.count, 2);
	assert.deepEqual(report.notListed, []);
});

test('sitemapFindings reports dirty, missing and off-host entries in order', () => {
	const { findings, add } = sink();
	const rows = [
		{ path: '/', indexable: true, reason: 'Indexable' },
		{ path: '/a', indexable: true, reason: 'Indexable' },
		{ path: '/hidden', indexable: false, reason: 'noindex', reasonMsg: 'noindex' },
	];
	const report = seo.sitemapFindings(
		sitemapInput(
			{
				urls: ['https://acme.test/', 'https://acme.test/hidden', 'https://other.test/x'],
				source: 'https://acme.test/sitemap.xml',
			},
			rows
		),
		add
	);
	assert.deepEqual(
		findings.map((f) => f.key),
		['seo-sitemap-dirty', 'seo-sitemap-missing-pages', 'seo-sitemap-offhost']
	);
	assert.deepEqual(report.notListed, ['/a']);
	assert.equal(report.offHost, 1);
	assert.deepEqual(report.listedNotIndexable, ['/hidden (noindex)']);
});

test('sitemapFindings does not claim missing pages from a partial read', () => {
	const { findings, add } = sink();
	const report = seo.sitemapFindings(
		sitemapInput({ urls: ['https://acme.test/'], source: 'https://acme.test/sitemap.xml', partial: true }),
		add
	);
	assert.deepEqual(report.notListed, []);
	assert.deepEqual(
		findings.map((f) => [f.key, f.verdict]),
		[['seo-sitemap', 'pass']]
	);
});

test('sitemapFindings flags a missing sitemap', () => {
	const { findings, add } = sink();
	const report = seo.sitemapFindings(sitemapInput({}), add);
	assert.equal(report.found, false);
	assert.deepEqual(
		findings.map((f) => [f.key, f.verdict, f.severity]),
		[['seo-sitemap', 'risk', 'medium']]
	);
});

test('viewportFindings fails without a viewport signal and passes with one', () => {
	const missing = sink();
	seo.viewportFindings({ signals: {} }, missing.add);
	assert.deepEqual(
		missing.findings.map((f) => [f.key, f.verdict, f.severity]),
		[['seo-viewport', 'fail', 'high']]
	);
	const ok = sink();
	seo.viewportFindings({ signals: { viewport: true } }, ok.add);
	assert.deepEqual(
		ok.findings.map((f) => [f.key, f.verdict]),
		[['seo-viewport', 'pass']]
	);
});

function schemaPage(path, schema) {
	return { path, url: 'https://acme.test' + path, inspect: { schema } };
}

test('schemaFindings reports parse errors and missing required props in order', () => {
	const { findings, add } = sink();
	seo.schemaFindings(
		[
			schemaPage('/', { errors: 1, items: [{ types: ['Organization'], props: ['name'] }] }),
			schemaPage('/p', { errors: 0, items: [{ types: ['Product'], props: ['name', 'offers'] }] }),
		],
		add
	);
	assert.deepEqual(
		findings.map((f) => [f.key, f.verdict, f.severity]),
		[
			['seo-schema-parse', 'fail', 'medium'],
			['seo-schema-props', 'risk', 'medium'],
		]
	);
	assert.deepEqual(findings[0].pages, ['/']);
	assert.equal(findings[1].count, 1);
});

test('schemaFindings flags absent markup and passes clean markup', () => {
	const none = sink();
	seo.schemaFindings([schemaPage('/', { errors: 0, items: [] })], none.add);
	assert.deepEqual(
		none.findings.map((f) => [f.key, f.verdict, f.severity]),
		[['seo-schema', 'risk', 'low']]
	);
	const ok = sink();
	seo.schemaFindings(
		[schemaPage('/', { errors: 0, items: [{ types: ['Organization'], props: ['name', 'url'] }] })],
		ok.add
	);
	assert.deepEqual(
		ok.findings.map((f) => [f.key, f.verdict]),
		[['seo-schema', 'pass']]
	);
});

test('schemaFindings treats local business subtypes as LocalBusiness', () => {
	const { findings, add } = sink();
	seo.schemaFindings([schemaPage('/', { errors: 0, items: [{ types: ['Dentist'], props: ['name'] }] })], add);
	assert.deepEqual(
		findings.map((f) => f.key),
		['seo-schema-props']
	);
});

const FULL_SOCIAL = {
	ogTitle: 't',
	ogDescription: 'd',
	ogImage: 'https://acme.test/og.png',
	ogUrl: 'https://acme.test/',
	twitterCard: 'summary',
};

function socialInput(face, extras) {
	return { face, home: { url: 'https://acme.test/' }, extras: extras || {} };
}

test('socialFindings passes with full tags and an icon', () => {
	const { findings, add } = sink();
	seo.socialFindings(
		socialInput({
			social: FULL_SOCIAL,
			icon: 'https://acme.test/favicon.ico',
			seo: { canonicalAbs: 'https://acme.test/' },
		}),
		add
	);
	assert.deepEqual(
		findings.map((f) => [f.key, f.verdict]),
		[['seo-social', 'pass']]
	);
});

test('socialFindings lists missing tags, severity follows og:image, and flags the favicon', () => {
	const { findings, add } = sink();
	seo.socialFindings(socialInput({ social: { ogTitle: 't' } }), add);
	assert.deepEqual(
		findings.map((f) => [f.key, f.verdict, f.severity]),
		[
			['seo-social', 'risk', 'medium'],
			['seo-favicon', 'risk', 'low'],
		]
	);
	const low = sink();
	seo.socialFindings(
		socialInput({ social: Object.assign({}, FULL_SOCIAL, { ogDescription: '' }), icon: 'x' }),
		low.add
	);
	assert.deepEqual(
		low.findings.map((f) => [f.key, f.severity]),
		[['seo-social', 'low']]
	);
});

test('socialFindings flags og:url away from canonical and a broken or heavy share image', () => {
	const away = sink();
	seo.socialFindings(
		socialInput(
			{
				social: Object.assign({}, FULL_SOCIAL, { ogUrl: 'https://acme.test/other' }),
				icon: 'x',
				seo: { canonicalAbs: 'https://acme.test/' },
			},
			{ shareImage: { status: 404 } }
		),
		away.add
	);
	assert.deepEqual(
		away.findings.map((f) => [f.key, f.verdict, f.severity]),
		[
			['seo-social', 'pass', 'info'],
			['seo-social-url', 'risk', 'low'],
			['seo-social-image', 'fail', 'medium'],
		]
	);
	const heavy = sink();
	seo.socialFindings(
		socialInput(
			{ social: FULL_SOCIAL, icon: 'x' },
			{ shareImage: { status: 200, contentType: 'image/png', bytes: 400 * 1024 } }
		),
		heavy.add
	);
	assert.deepEqual(
		heavy.findings.map((f) => [f.key, f.verdict, f.severity]),
		[
			['seo-social', 'pass', 'info'],
			['seo-social-image', 'risk', 'low'],
		]
	);
});

/* hreflang (#4934) */

function alt(lang, path) {
	return { lang, href: 'https://acme.test' + path };
}

function hreflangRun(pages, opts) {
	const findings = [];
	const add = (area, verdict, severity, key, title, evidence, fix, extra) => {
		findings.push(Object.assign({ area, verdict, severity, key, title, evidence, fix }, extra || {}));
	};
	const out = seo.hreflangFindings(
		{ read: pages, indexablePaths: new Set((opts && opts.indexable) || pages.map((p) => p.path)), byUrl: opts && opts.byUrl },
		add
	);
	return { findings, issues: out.issues, finding: findings.find((f) => f.key === 'seo-hreflang') };
}

function hpage(path, alts, extra) {
	return Object.assign(page(path, { seo: { hreflang: alts } }), extra || {});
}

test('hreflang: complete bidirectional cluster passes', () => {
	const en = hpage('/en', [alt('en', '/en'), alt('de', '/de'), alt('x-default', '/en')]);
	const de = hpage('/de', [alt('en', '/en'), alt('de', '/de')]);
	const { finding, issues } = hreflangRun([en, de]);
	assert.equal(issues.length, 0);
	assert.equal(finding.verdict, 'pass');
	assert.deepEqual(finding.cases, ['SEO-02']);
});

test('hreflang: no alternates anywhere emits nothing', () => {
	const { findings } = hreflangRun([hpage('/a', []), hpage('/b', [])]);
	assert.equal(findings.length, 0);
});

test('hreflang: missing return link names the target and the source', () => {
	const en = hpage('/en', [alt('en', '/en'), alt('de', '/de')]);
	const de = hpage('/de', [alt('de', '/de')]);
	const { finding, issues } = hreflangRun([en, de]);
	assert.equal(finding.verdict, 'risk');
	assert.equal(finding.count, 1);
	assert.equal(issues[0].id, 'seo-hreflang.noBack');
	assert.deepEqual(issues[0].vars, { target: '/de', path: '/en' });
});

test('hreflang: target without any hreflang counts as a missing return', () => {
	const en = hpage('/en', [alt('en', '/en'), alt('de', '/de')]);
	const de = page('/de', {});
	const { issues } = hreflangRun([en, de]);
	assert.equal(issues.filter((i) => i.id === 'seo-hreflang.noBack').length, 1);
});

test('hreflang: both sides missing the return is reported once per direction that links', () => {
	const en = hpage('/en', [alt('en', '/en'), alt('de', '/de')]);
	const de = hpage('/de', [alt('de', '/de'), alt('fr', '/fr')]);
	const fr = hpage('/fr', [alt('fr', '/fr')]);
	const { issues } = hreflangRun([en, de, fr]);
	const back = issues.filter((i) => i.id === 'seo-hreflang.noBack').map((i) => i.vars.target + '<-' + i.vars.path);
	assert.deepEqual(back.sort(), ['/de<-/en', '/fr<-/de']);
});

test('hreflang: repeated alternate tags are one alternate and report once', () => {
	const en = hpage('/en', [alt('en', '/en'), alt('de', '/de'), alt('de', '/de'), alt('DE', '/de/'), alt('xx_YY', '/de'), alt('xx_YY', '/de')]);
	const de = hpage('/de', [alt('de', '/de')]);
	const { issues } = hreflangRun([en, de]);
	assert.equal(issues.filter((i) => i.id === 'seo-hreflang.noBack').length, 1);
	assert.equal(issues.filter((i) => i.id === 'seo-hreflang.badCode').length, 1);
	assert.equal(issues.find((i) => i.id === 'seo-hreflang.badCode').vars.code, 'xx_yy');
});

test('hreflang: missing self reference and invalid codes are flagged', () => {
	const en = hpage('/en', [alt('de', '/de'), alt('english', '/en-x')]);
	const de = hpage('/de', [alt('en', '/en'), alt('de', '/de')]);
	const { issues } = hreflangRun([en, de]);
	const ids = issues.map((i) => i.id);
	assert.ok(ids.includes('seo-hreflang.noSelf'));
	assert.ok(ids.includes('seo-hreflang.badCode'));
});

test('hreflang: valid codes accepted (language, script, region, x-default)', () => {
	['en', 'en-gb', 'zh-hant', 'zh-hant-tw', 'pt-br', 'x-default', 'EN-US'].forEach((code) => {
		assert.ok(seo.HREFLANG_CODE.test(code), code);
	});
	['en_us', 'english', 'e', 'en-', ''].forEach((code) => {
		assert.ok(!seo.HREFLANG_CODE.test(code), code);
	});
});

test('hreflang: return link through the requested (pre-redirect) address is honoured', () => {
	const en = hpage('/en', [alt('en', '/en'), alt('de', '/de')], { url: 'https://acme.test/en', requested: 'https://acme.test/start' });
	const de = hpage('/de', [alt('en', '/start'), alt('de', '/de')]);
	const { issues, finding } = hreflangRun([en, de]);
	assert.equal(issues.length, 0);
	assert.equal(finding.verdict, 'pass');
});

test('hreflang: self reference through trailing slash and index.html variants', () => {
	const en = hpage('/en', [
		{ lang: 'en', href: 'https://acme.test/en/index.html' },
		{ lang: 'de', href: 'https://acme.test/de/' },
	]);
	const de = hpage('/de', [alt('en', '/en/'), alt('de', '/de')]);
	const { issues } = hreflangRun([en, de]);
	assert.equal(issues.length, 0);
});

test('hreflang: un-crawled and non-indexable targets are not checked for a return link', () => {
	const en = hpage('/en', [alt('en', '/en'), alt('de', '/de'), alt('fr', '/fr')]);
	const fr = hpage('/fr', []);
	const { issues } = hreflangRun([en, fr], { indexable: ['/en'] });
	assert.equal(issues.length, 0);
});

test('hreflang: pages that are not indexable do not raise findings', () => {
	const en = hpage('/en', [alt('de', '/de')]);
	const { findings } = hreflangRun([en], { indexable: [] });
	assert.equal(findings.find((f) => f.key === 'seo-hreflang').verdict, 'pass');
});

test('hreflang: a supplied byUrl map resolves targets the page list does not name', () => {
	const en = hpage('/en', [alt('en', '/en'), alt('de', '/de-old')]);
	const de = hpage('/de', [alt('de', '/de')]);
	const byUrl = new Map([
		['https://acme.test/en', en],
		['https://acme.test/de-old', de],
		['https://acme.test/de', de],
	]);
	const { issues } = hreflangRun([en, de], { byUrl });
	assert.equal(issues.length, 1);
	assert.equal(issues[0].id, 'seo-hreflang.noBack');
});

test('hreflang: title count carries the issue total and the evidence lists the first three', () => {
	const en = hpage('/en', [alt('de', '/de'), alt('a_b', '/en'), alt('c_d', '/en'), alt('e_f', '/en')]);
	const de = hpage('/de', []);
	const { finding, issues } = hreflangRun([en, de]);
	assert.equal(finding.count, issues.length);
	assert.equal(finding.title.vars.n, issues.length);
	assert.equal(finding.evidence.vars.list.items.length, 3);
	assert.equal(finding.evidence.vars.list.more, issues.length - 3);
});

function pagesFromHreflangGolden(spec) {
	return (spec.pages || []).map((row) => {
		const alts = (row.hreflang || []).map((item) => alt(item.lang, item.path));
		return hpage(row.path, alts, row.extra || {});
	});
}

function loadHreflangGoldenCases() {
	return fs
		.readdirSync(HREFLANG_GOLDEN)
		.filter((name) => name.endsWith('.json'))
		.sort()
		.map((name) => {
			const row = JSON.parse(fs.readFileSync(path.join(HREFLANG_GOLDEN, name), 'utf8'));
			return { file: name, ...row };
		});
}

for (const fx of loadHreflangGoldenCases()) {
	test(`golden seo-hreflang fixture: ${fx.id} (#4974)`, () => {
		const pages = pagesFromHreflangGolden(fx);
		const { finding, issues } = hreflangRun(pages, fx.opts);
		assert.ok(finding, 'seo-hreflang finding');
		assert.equal(finding.verdict, fx.finding.verdict);
		assert.equal(finding.severity, fx.finding.severity);
		assert.equal(finding.key, fx.finding.key);
		assert.equal(issues.length, fx.finding.issueCount);
		if (fx.issues) {
			assert.deepEqual(
				issues.map((row) => ({ id: row.id, vars: row.vars })),
				fx.issues
			);
		}
	});
}
