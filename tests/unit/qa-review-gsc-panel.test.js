// GSC cannibalMap panel on URL Review report (#4893).
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '../..');

function loadCopy(lang) {
	const sandbox = { window: {}, document: { documentElement: { lang }, querySelectorAll: () => [] } };
	vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/qa-review-report-copy.js'), 'utf8'), sandbox);
	return sandbox.window.QAReviewReportCopy;
}

test('GSC panel copy is present in six langs (#4893)', () => {
	for (const lang of ['en', 'es', 'pt', 'de', 'fr', 'it']) {
		const copy = loadCopy(lang);
		assert.match(copy.t('gscPanelTitle'), /Search Console/i);
		assert.ok(copy.t('gscCannibalNone'));
		assert.ok(copy.t('thGscOwner'));
	}
});

test('qa-review.js paints cannibalMap panel in SEO (#4893)', () => {
	const source = fs.readFileSync(path.join(ROOT, 'js/qa-review.js'), 'utf8');
	assert.ok(source.includes('function gscInsightsPanel(ins)'), 'missing gscInsightsPanel');
	assert.ok(source.includes('function cannibalMapRows(ins)'), 'missing cannibalMapRows');
	assert.ok(source.includes('data-part="gsc-insights"'), 'panel marker');
	assert.ok(source.includes('gscInsightsPanel(ins)'), 'paintSeo must append panel');
	assert.match(source, /ins\.cannibalMap/, 'must read insights.cannibalMap');
	assert.match(source, /seo\.cannibalMap/, 'must fall back to seo.cannibalMap.byQuery');
});