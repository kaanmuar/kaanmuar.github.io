/**
 * Product events (#4693): the schema in js/product-events.js, its names in the SiteAnalytics allowlist and the
 * site_events rule, the labels it may send, and the consent and de-duplication rules around them.
 *
 *   npm run test:review
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (file) => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
const CLICK_EVENTS = ['first_value_action', 'paywall_viewed', 'category_tab_switched', 'finding_feedback_submitted'];
const RUN_EVENTS = [
	'fix_diff_verify_indexnow_submitted',
	'fix_diff_verify_indexnow_throttled',
	'fix_diff_verify_indexnow_rejected',
	'fix_diff_verify_indexnow_skipped_unchanged',
];
const EVENTS = CLICK_EVENTS.concat(RUN_EVENTS);

function fresh({ consent = false, storage } = {}) {
	const sent = [];
	const saved = {
		SiteAnalytics: globalThis.SiteAnalytics,
		QaConsent: globalThis.QaConsent,
		sessionStorage: globalThis.sessionStorage,
	};
	globalThis.SiteAnalytics = { event: (...args) => sent.push(args) };
	globalThis.QaConsent = { allowed: () => consent };
	const store = storage || new Map();
	globalThis.sessionStorage = {
		getItem: (key) => (store.has(key) ? store.get(key) : null),
		setItem: (key, value) => store.set(key, String(value)),
	};
	delete require.cache[require.resolve('../../js/product-events.js')];
	const events = require('../../js/product-events.js');
	const restore = () => {
		for (const [key, value] of Object.entries(saved)) {
			if (value === undefined) delete globalThis[key];
			else globalThis[key] = value;
		}
	};
	return { events, sent, store, restore };
}

test('every product event is in the SiteAnalytics allowlist and the site_events rule', () => {
	const { events, restore } = fresh();
	try {
		assert.deepEqual(events.names().sort(), EVENTS.slice().sort());
		const analytics = read('js/site-analytics.js');
		const rules = read('firestore.rules');
		const clicks = rules.slice(rules.indexOf("kind == 'click'"));
		const runs = rules.slice(rules.indexOf("kind == 'run'"));
		for (const name of CLICK_EVENTS) {
			assert.match(analytics, new RegExp('\\b' + name + ": 'click'"), name + ' missing from KINDS');
			assert.ok(clicks.includes("'" + name + "'"), name + ' missing from firestore.rules');
			assert.equal(events.SCHEMA[name].kind, 'click');
		}
		for (const name of RUN_EVENTS) {
			assert.match(analytics, new RegExp('\\b' + name + ": 'run'"), name + ' missing from KINDS');
			assert.ok(runs.includes("'" + name + "'"), name + ' missing from firestore.rules run allowlist');
			assert.equal(events.SCHEMA[name].kind, 'run');
		}
	} finally {
		restore();
	}
});

test('qa-review pages load product-events after site-analytics and before qa-review.js', () => {
	for (const page of [
		'qa-review.html',
		'qa-review-es.html',
		'qa-review-pt.html',
		'qa-review-de.html',
		'qa-review-fr.html',
		'qa-review-it.html',
	]) {
		const html = read(page);
		const analytics = html.indexOf('js/site-analytics.js');
		const product = html.indexOf('js/product-events.js');
		const review = html.indexOf('js/qa-review.js');
		assert.ok(analytics > -1 && product > analytics && review > product, page);
	}
});

test('labels come from allowlists and reject anything else', () => {
	const { events, restore } = fresh();
	try {
		assert.equal(events.label('first_value_action', { action: 'soft_preview' }), 'soft_preview');
		assert.equal(events.label('first_value_action', { action: 'export' }), 'export');
		assert.equal(events.label('first_value_action', { action: 'share' }), 'share');
		assert.equal(events.label('first_value_action', { action: 'https://example.com/' }), null);
		assert.equal(events.label('paywall_viewed', { surface: 'frost_preview' }), 'frost_preview');
		assert.equal(events.label('paywall_viewed', { surface: 'example.com' }), null);
		assert.equal(
			events.label('category_tab_switched', { group: 'case_layer', tab: 'Web Security' }),
			'case_layer:web_security'
		);
		assert.equal(events.label('category_tab_switched', { group: 'elsewhere', tab: 'All' }), null);
		assert.equal(events.label('category_tab_switched', { group: 'finding_area', tab: '' }), null);
		assert.equal(
			events.label('finding_feedback_submitted', { finding: 'hsts-missing', verdict: 'false_positive' }),
			'false_positive:hsts_missing'
		);
		assert.equal(events.label('finding_feedback_submitted', { finding: 'x', verdict: 'spam' }), null);
		assert.equal(
			events.label('fix_diff_verify_indexnow_submitted', {
				path: 'desk',
				phase: 'approve',
				status_bucket: 'ok_2xx',
				latency_bucket: 'lt_1s',
			}),
			'desk:approve:ok_2xx:lt_1s'
		);
		assert.equal(
			events.label('fix_diff_verify_indexnow_throttled', { path: 'nope', phase: 'approve', status_bucket: 'ok_2xx', latency_bucket: 'lt_1s' }),
			null
		);
		assert.equal(events.label('nope', {}), null);
		const long = events.label('category_tab_switched', { group: 'case_layer', tab: 'a'.repeat(200) });
		assert.ok(long.length <= 80);
	} finally {
		restore();
	}
});

test('emit goes through SiteAnalytics.event with the Product category and skips invalid params', () => {
	const { events, sent, restore } = fresh();
	try {
		assert.equal(events.emit('paywall_viewed', { surface: 'pay_sheet' }), true);
		assert.deepEqual(sent[0], ['paywall_viewed', 'Product', 'pay_sheet', { product_event: 'paywall_viewed' }]);
		assert.equal(events.emit('paywall_viewed', { surface: 'bogus' }), false);
		assert.equal(sent.length, 1);
	} finally {
		restore();
	}
});

test('nothing is sent, and nothing is spent, when SiteAnalytics is missing', () => {
	const { events, restore } = fresh();
	try {
		delete globalThis.SiteAnalytics;
		assert.equal(events.firstValueAction('report_viewed'), false);
		globalThis.SiteAnalytics = { event: () => {} };
		assert.equal(events.firstValueAction('report_viewed'), true);
	} finally {
		restore();
	}
});

test('first_value_action fires once per page view and paywall_viewed once per surface and report', () => {
	const { events, sent, restore } = fresh();
	try {
		assert.equal(events.firstValueAction('soft_preview'), true);
		assert.equal(events.firstValueAction('report_viewed'), false);
		assert.equal(events.paywallViewed('frost_preview', 'r1'), true);
		assert.equal(events.paywallViewed('frost_preview', 'r1'), false);
		assert.equal(events.paywallViewed('frost_preview', 'r2'), true);
		assert.equal(events.paywallViewed('pay_sheet', 'r1'), true);
		assert.deepEqual(
			sent.map((row) => row[0] + ':' + row[2]),
			[
				'first_value_action:soft_preview',
				'paywall_viewed:frost_preview',
				'paywall_viewed:frost_preview',
				'paywall_viewed:pay_sheet',
			]
		);
	} finally {
		restore();
	}
});

test('session storage is written only after the visitor allowed analytics', () => {
	const declined = fresh({ consent: false });
	try {
		declined.events.firstValueAction('report_viewed');
		assert.equal(declined.store.size, 0);
	} finally {
		declined.restore();
	}
	const allowed = fresh({ consent: true });
	try {
		assert.equal(allowed.events.firstValueAction('report_viewed'), true);
		assert.match(allowed.store.get('qa-review-product-events'), /first_value_action/);
		const again = fresh({ consent: true, storage: allowed.store });
		try {
			assert.equal(again.events.firstValueAction('report_viewed'), false);
			assert.equal(again.sent.length, 0);
		} finally {
			again.restore();
		}
	} finally {
		allowed.restore();
	}
});

test('category_tab_switched reports every switch', () => {
	const { events, sent, restore } = fresh();
	try {
		events.categoryTabSwitched('case_layer', 'Security');
		events.categoryTabSwitched('case_layer', 'Security');
		assert.equal(sent.length, 2);
		assert.equal(sent[0][2], 'case_layer:security');
	} finally {
		restore();
	}
});

test('finding feedback records the event and tells listeners without sending anything else', () => {
	const { events, sent, restore } = fresh();
	try {
		const heard = [];
		events.onFeedback((detail) => heard.push(detail));
		events.onFeedback(() => {
			throw new Error('a bad listener');
		});
		events.onFeedback((detail) => heard.push(detail.finding));
		assert.equal(events.findingFeedback('csp-missing', 'false_positive', { area: 'Security' }), true);
		assert.equal(events.findingFeedback('noise', 'mute', { area: 'SEO' }), true);
		assert.deepEqual(sent[0].slice(0, 3), ['finding_feedback_submitted', 'Product', 'false_positive:csp_missing']);
		assert.deepEqual(sent[1].slice(0, 3), ['finding_feedback_submitted', 'Product', 'mute:noise']);
		assert.deepEqual(heard[0], { area: 'Security', finding: 'csp-missing', verdict: 'false_positive' });
		assert.equal(heard[1], 'csp-missing');
		assert.equal(events.findingFeedback('', 'false_positive'), false);
		assert.equal(sent.length, 2);
	} finally {
		restore();
	}
});

test('the feedback button escapes the finding key and needs one', () => {
	const { events, restore } = fresh();
	try {
		assert.equal(events.feedbackButton({}), '');
		const html = events.feedbackButton({ key: 'a"><img src=x>' });
		assert.doesNotMatch(html, /"><img/);
		assert.match(html, /data-finding-feedback="a&#34;&#62;&#60;img src=x&#62;"/);
	} finally {
		restore();
	}
});

test('qa-review.js emits each product event at a real call site', () => {
	const source = read('js/qa-review.js');
	assert.match(source, /noteProductFirstValue\(soft \? 'soft_preview' : 'report_viewed'\)/);
	assert.match(source, /noteProductFirstValue\('export'\)/);
	assert.match(source, /noteProductFirstValue\('share'\)/);
	assert.match(source, /ProductEvents\.findingFeedback\(ruleId, feedbackType/);
	assert.match(source, /ProductEvents\.paywallViewed\('soft_quota'\)/);
	assert.match(source, /ProductEvents\.paywallViewed\('pay_sheet'/);
	assert.match(source, /ProductEvents\.paywallViewed\(\s*soft \? 'soft_preview'/);
	assert.match(source, /ProductEvents\.categoryTabSwitched\('case_layer'/);
	assert.match(source, /ProductEvents\.categoryTabSwitched\('finding_area'/);
	assert.match(source, /ProductEvents\.categoryTabSwitched\('finding_verdict'/);
	assert.match(source, /ProductEvents\.feedbackButton\(item\)/);
	assert.doesNotMatch(read('js/product-events.js'), /stripe|checkout/i);
});
