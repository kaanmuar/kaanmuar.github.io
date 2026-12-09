const test = require('node:test');
const assert = require('node:assert/strict');
const ask = require('../../js/qa-review-ask.js');
const sample = require('./fixtures/review-carlosandmunoz.json');

function report(changes) {
	return Object.assign(JSON.parse(JSON.stringify(sample)), changes || {});
}

function words(result) {
	return result.parts.map((part) => (part.kind === 'list' ? part.items.join(' ') : part.text)).join(' ');
}

const KEYS = [
	'askSeo',
	'seoTitle',
	'seoNone',
	'seoClear',
	'seoFound',
	'askGeo',
	'geoTitle',
	'geoNone',
	'geoClear',
	'geoFound',
	'askForms',
	'formsTitle',
	'formsNone',
	'formsClear',
	'formsFound',
];

// A report the watch card wrote seo and geo cases for (functions/url-review-watch.js).
function watched(rep) {
	rep.watch = {
		host: rep.host,
		cases: [
			{ id: 'WT-01', kind: 'seo', verdict: 'risk', keys: ['seo-title-length'] },
			{ id: 'WT-02', kind: 'geo', verdict: 'risk', keys: ['geo-rendered'] },
			{ id: 'WT-03', kind: 'forms', verdict: 'fail', keys: ['forms-label'] },
		],
	};
	return rep;
}

function withFormsFinding(rep) {
	rep.insights.findings.push({
		id: 'F-99',
		key: 'forms-label',
		area: 'Forms',
		verdict: 'fail',
		severity: 'medium',
		title: 'Some form fields have no usable label',
		evidence: '',
		fix: 'Add labels',
	});
	return rep;
}

function setVerdict(rep, key, verdict) {
	rep.insights.findings.forEach((row) => {
		if (row.key === key) row.verdict = verdict;
	});
}

test('ask answers search (SEO) and AI-crawler (GEO) questions from the saved findings (#4906)', () => {
	const rep = report();
	setVerdict(rep, 'seo-title-missing', 'fail');
	rep.insights.findings.find((row) => row.key === 'seo-title-missing').title = '2 pages are missing a title';
	assert.equal(ask.intentOf('Why is my title missing?'), 'seo');
	assert.equal(ask.intentOf('What is hurting my SEO?'), 'seo');
	assert.equal(ask.intentOf('Do AI crawlers see me?'), 'geo');
	assert.equal(ask.intentOf('Why is F-10 rated risk?'), 'why', 'a named finding keeps its own answer');
	assert.equal(ask.intentOf('Explain F-09 title length'), 'why');

	const title = ask.answer(rep, 'Why is my title missing?');
	assert.equal(title.intent, 'seo');
	assert.equal(title.ref, 'F-20', 'the finding the question names leads');
	assert.match(words(title), /search \(SEO\) findings are open/);
	assert.match(words(title), /F-09/);

	const crawlers = ask.answer(rep, 'Do AI crawlers see me?');
	assert.equal(crawlers.intent, 'geo');
	assert.match(words(crawlers), /AI-answer \(GEO\) findings are open/);
	assert.match(words(crawlers), /F-10/);
	assert.doesNotMatch(words(crawlers), /F-09/, 'search findings stay out of the AI answer');
	assert.ok(crawlers.ref);

	const clean = report();
	clean.insights.findings.forEach((row) => {
		if (/^(seo|geo)-/.test(row.key)) row.verdict = 'pass';
	});
	assert.match(words(ask.answer(clean, 'What is hurting my SEO?')), /No search \(SEO\) finding is open/);
	assert.match(words(ask.answer(clean, 'Do AI crawlers see me?')), /No AI-answer \(GEO\) finding is open/);

	const none = report();
	none.insights.findings = none.insights.findings.filter((row) => !/^(seo|geo)-/.test(row.key));
	assert.match(words(ask.answer(none, 'What is hurting my SEO?')), /no saved search check/);
	assert.match(words(ask.answer(none, 'Do AI crawlers see me?')), /no saved AI-answer check/);

	assert.equal(ask.answer(Object.assign(report(), { preview: true }), 'Do AI crawlers see me?').intent, 'closed');
	assert.match(words(ask.answer(rep, 'Que perjudica mi SEO?', { lang: 'es' })), /hallazgos de búsqueda \(SEO\)/);
	assert.match(words(ask.answer(rep, 'Sehen KI-Crawler meine Seite?', { lang: 'de' })), /Befunde zu KI-Antworten/);

	const forms = withFormsFinding(watched(report()));
	assert.equal(ask.intentOf('Are my forms usable on mobile?'), 'forms');
	const formsOut = ask.answer(forms, 'Are my forms usable on mobile?');
	assert.equal(formsOut.intent, 'forms');
	assert.match(words(formsOut), /forms or layout findings are open/);
	assert.match(words(formsOut), /F-99/);
});

test('topic answers list open per-key findings, not the seo-extract or geo-extract rollup (#4944)', () => {
	const rep = watched(report());
	setVerdict(rep, 'seo-title-missing', 'fail');
	rep.insights.findings.push({
		id: 'F-98',
		key: 'seo-extract',
		area: 'SEO',
		verdict: 'fail',
		severity: 'medium',
		title: '2 search extract checks are open',
		rank: 1,
	});
	const text = words(ask.answer(rep, 'What is hurting my SEO?'));
	assert.doesNotMatch(text, /seo-extract|extract checks are open in this report:.*extract checks are open/);
	assert.match(text, /F-09|F-20|title/);
});

test('the SEO and GEO asks are offered only for open findings of that family, never in a preview', () => {
	const rep = watched(report());
	const en = ask.T.en;
	assert.ok(ask.suggestions(rep, 'en').includes(en.askSeo));
	assert.ok(ask.suggestions(rep, 'en').includes(en.askGeo));
	assert.ok(!ask.suggestions(report(), 'en').includes(en.askSeo), 'no watch case, no ask');
	assert.ok(!ask.suggestions(report(), 'en').includes(en.askGeo));

	const noGeo = watched(report());
	noGeo.insights.findings.forEach((row) => {
		if (/^geo-/.test(row.key)) row.verdict = 'pass';
	});
	assert.ok(ask.suggestions(noGeo, 'en').includes(en.askSeo));
	assert.ok(!ask.suggestions(noGeo, 'en').includes(en.askGeo));

	const frosted = Object.assign(watched(report()), { preview: true });
	assert.ok(!ask.suggestions(frosted, 'en').includes(en.askSeo));
	assert.ok(!ask.suggestions(frosted, 'en').includes(en.askGeo));

	const formsRep = withFormsFinding(watched(report()));
	assert.ok(ask.suggestions(formsRep, 'en').includes(en.askForms));
	const cleanForms = withFormsFinding(watched(report()));
	cleanForms.insights.findings.find((row) => row.key === 'forms-label').verdict = 'pass';
	assert.ok(!ask.suggestions(cleanForms, 'en').includes(en.askForms));
});

test('every language has the SEO and GEO asks and each suggested question reaches its own answer', () => {
	Object.keys(ask.T).forEach((lang) => {
		KEYS.forEach((key) => assert.ok(ask.T[lang][key], lang + '.' + key));
		assert.equal(ask.intentOf(ask.T[lang].askSeo), 'seo', lang + ' askSeo');
		assert.equal(ask.intentOf(ask.T[lang].askGeo), 'geo', lang + ' askGeo');
		const rep = report();
		assert.equal(ask.answer(rep, ask.T[lang].askSeo, { lang }).intent, 'seo', lang);
		assert.equal(ask.answer(rep, ask.T[lang].askGeo, { lang }).intent, 'geo', lang);
		assert.equal(ask.intentOf(ask.T[lang].askForms), 'forms', lang + ' askForms');
	});
});
