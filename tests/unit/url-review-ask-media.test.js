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
	'askMedia',
	'mediaTitle',
	'mediaNone',
	'mediaClear',
	'mediaFound',
];

function watched(rep) {
	rep.watch = {
		host: rep.host,
		cases: [{ id: 'WT-01', kind: 'media', verdict: 'fail', keys: ['pf-img-size'] }],
	};
	return rep;
}

function withMediaFinding(rep) {
	rep.insights.findings.push({
		id: 'F-99',
		key: 'pf-img-size',
		title: 'Images are oversized',
		verdict: 'fail',
		severity: 'medium',
		area: 'Media',
		evidence: 'hero.jpg is 400 KB',
		rank: 1,
	});
	return rep;
}

test('ask answers media questions from the saved findings (#4945, #4935)', () => {
	const rep = withMediaFinding(watched(report()));
	assert.equal(ask.intentOf('Are my images slowing the page down?'), 'media');
	assert.equal(ask.intentOf('Why are my WebP images missing?'), 'media');

	const out = ask.answer(rep, 'Are my images slowing the page down?');
	assert.equal(out.intent, 'media');
	assert.match(words(out), /media or image findings are open/);
	assert.match(words(out), /F-99/);

	const none = report();
	none.insights.findings = none.insights.findings.filter((row) => !/^(media-|pf-img-|pf-cls$)/.test(row.key || ''));
	assert.match(words(ask.answer(none, 'Are my images slowing the page down?')), /no saved media and images check/);

	const clear = withMediaFinding(watched(report()));
	clear.insights.findings.forEach((row) => {
		if (/^(media-|pf-img-|pf-cls$)/.test(row.key || '')) row.verdict = 'pass';
	});
	assert.match(words(ask.answer(clear, 'Are my images slowing the page down?')), /No media or image finding is open/);
});

test('the media ask is offered only for open media findings with a watch case', () => {
	const rep = withMediaFinding(watched(report()));
	const en = ask.T.en;
	assert.ok(ask.suggestions(rep, 'en').includes(en.askMedia));
	assert.ok(!ask.suggestions(report(), 'en').includes(en.askMedia), 'no watch case, no ask');

	const closed = withMediaFinding(watched(report()));
	closed.insights.findings.forEach((row) => {
		if (/^(media-|pf-img-|pf-cls$)/.test(row.key || '')) row.verdict = 'pass';
	});
	assert.ok(!ask.suggestions(closed, 'en').includes(en.askMedia));

	const frosted = Object.assign(withMediaFinding(watched(report())), { preview: true });
	assert.ok(!ask.suggestions(frosted, 'en').includes(en.askMedia));
});

test('every language has the media asks and each suggested question reaches its own answer', () => {
	Object.keys(ask.T).forEach((lang) => {
		KEYS.forEach((key) => assert.ok(ask.T[lang][key], lang + '.' + key));
		assert.equal(ask.intentOf(ask.T[lang].askMedia), 'media', lang + ' askMedia');
		const rep = report();
		assert.equal(ask.answer(rep, ask.T[lang].askMedia, { lang }).intent, 'media', lang);
	});
});