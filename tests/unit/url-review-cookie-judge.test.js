/**
 * Cookie banner first layer judged from the DOM the browser pass already reads (#1127):
 * Reject harder than Accept, and non-essential purpose boxes pre-ticked. No fetch, no crawl.
 *
 *   npm run test:review
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const core = require('../../functions/url-review-core');
const insights = require('../../functions/url-review-insights');
const browser = require('../../functions/url-review-browser');
const { judgeBanner } = require('../../functions/url-review-consent-judge');

const URL_ = 'https://www.example.org/';
const HEADERS = { 'content-type': 'text/html' };

const accept = (area = 20000, visible = true) => ({ label: 'Accept all', area, visible });
const reject = (area = 20000) => ({ label: 'Reject all', area, visible: true });
const box = (label, checked) => ({ label, checked });

test('an equal-weight Accept and Reject on the first layer raise nothing', () => {
	const judged = judgeBanner({
		accept: accept(),
		reject: reject(),
		boxes: [box('Analytics', false), box('Strictly necessary', true)],
	});
	assert.deepEqual(judged.issues, []);
	assert.equal(judged.asymmetric, false);
	assert.equal(judged.acceptClicks, 1);
	assert.equal(judged.rejectClicks, 1);
	assert.deepEqual(judged.preTicked, []);
});

test('a Reject that is only in the markup, not visible, is a hidden reject', () => {
	const judged = judgeBanner({ accept: accept(), reject: null, rejectHidden: true });
	assert.deepEqual(
		judged.issues.map((item) => item.kind),
		['hidden-reject']
	);
	assert.equal(judged.asymmetric, true);
});

test('Reject behind a Manage button costs two clicks against one for Accept', () => {
	const judged = judgeBanner({
		accept: accept(),
		reject: null,
		manage: { label: 'Manage options', area: 9000 },
	});
	assert.equal(judged.rejectClicks, 2);
	assert.equal(judged.issues[0].kind, 'more-clicks');
	assert.equal(judged.issues[0].detail, 'behind a "Manage options" button');
});

test('a Reject under half the area of Accept is a smaller button', () => {
	const judged = judgeBanner({ accept: accept(20000), reject: reject(9000) });
	assert.equal(judged.issues[0].kind, 'smaller-reject');
	assert.equal(judged.asymmetric, true);
	assert.equal(judgeBanner({ accept: accept(20000), reject: reject(10000) }).issues.length, 0);
});

test('non-essential purpose boxes pre-ticked are flagged, essential ones are not', () => {
	const judged = judgeBanner({
		accept: accept(),
		reject: reject(),
		boxes: [box('Marketing cookies', true), box('Essential cookies', true), box('Preferences', true)],
	});
	assert.deepEqual(judged.preTicked, ['Marketing cookies', 'Preferences']);
	assert.equal(judged.issues.at(-1).kind, 'pre-ticked');
	assert.equal(judged.asymmetric, false, 'a pre-ticked box is its own issue, not a choice asymmetry');
});

test('no layer at all judges nothing', () => {
	const judged = judgeBanner(null);
	assert.deepEqual(judged.issues, []);
	assert.equal(judged.acceptClicks, null);
	assert.equal(judged.rejectClicks, null);
});

// A node with the textContent and checkbox list findBanner reads.
function node(tag, { rect = [0, 0, 0, 0], css = {}, text = '', buttons = [], boxes = [] } = {}) {
	const attrs = {};
	return {
		tagName: tag,
		innerText: text,
		textContent: text,
		css: Object.assign({ display: 'block', visibility: 'visible', opacity: '1', position: 'static' }, css),
		getBoundingClientRect: () => ({ x: 0, y: 0, width: rect[2], height: rect[3] }),
		getAttribute: (name) => (name in attrs ? attrs[name] : null),
		setAttribute: (name, value) => {
			attrs[name] = value;
		},
		querySelectorAll: (selector) => {
			if (selector === '*') return [];
			if (/checkbox/.test(selector)) return boxes;
			return buttons;
		},
		attrs,
	};
}

async function bannerOn(root) {
	const saved = { document: global.document, getComputedStyle: global.getComputedStyle };
	global.document = {
		// Only the generic dialog search finds the banner; the named CMP selectors match nothing.
		querySelectorAll: (selector) => (/role=dialog/.test(selector) ? [root] : []),
	};
	global.getComputedStyle = (target) => target.css;
	try {
		return await browser.findBanner({ evaluate: (fn, ...args) => fn(...args) });
	} finally {
		Object.assign(global, saved);
	}
}

test('findBanner reads the first layer: accept, the Manage button, and the boxes', async () => {
	const acceptBtn = node('BUTTON', { rect: [0, 0, 200, 40], text: 'Accept all' });
	const manage = node('BUTTON', { rect: [0, 0, 100, 40], text: 'Manage options' });
	const box = { checked: true, labels: [{ innerText: 'Marketing cookies' }], getAttribute: () => null, name: '' };
	const banner = await bannerOn(
		node('DIV', { rect: [0, 0, 1280, 200], css: { position: 'fixed' }, text: 'We use cookies', buttons: [acceptBtn, manage], boxes: [box] })
	);
	assert.equal(banner.found, true);
	assert.equal(banner.rejectLabel, '');
	assert.equal(banner.layer.accept.label, 'Accept all');
	assert.equal(banner.layer.accept.area, 8000);
	assert.equal(banner.layer.reject, null);
	assert.equal(banner.layer.rejectHidden, false);
	assert.equal(banner.layer.manage.label, 'Manage options');
	assert.deepEqual(banner.layer.boxes, [{ label: 'Marketing cookies', checked: true }]);
	const judged = judgeBanner(banner.layer);
	assert.equal(judged.issues[0].kind, 'more-clicks');
	assert.equal(judged.preTicked[0], 'Marketing cookies');
});

test('findBanner sees a Reject that is in the markup but display:none as hidden', async () => {
	const acceptBtn = node('BUTTON', { rect: [0, 0, 200, 40], text: 'Accept' });
	const hiddenReject = node('BUTTON', { css: { display: 'none' }, text: 'Reject all' });
	const banner = await bannerOn(
		node('DIV', { rect: [0, 0, 1280, 200], css: { position: 'fixed' }, text: 'cookies', buttons: [acceptBtn, hiddenReject] })
	);
	assert.equal(banner.layer.rejectHidden, true);
	assert.equal(judgeBanner(banner.layer).issues[0].kind, 'hidden-reject');
});

const review = (browserPass) =>
	insights.analyze({
		pages: [{ url: URL_, path: '/', status: 200, ms: 120, depth: 0, inspect: core.analyzeHtml('<html></html>', HEADERS, URL_) }],
		browser: browserPass,
	});
const consentWith = (judge) => ({
	ok: true,
	start: { status: 200, finalPath: '/', requests: 40, vitals: { lcp: 1200, cls: 0, tbt: 0 } },
	consent: {
		banner: 'A cookie banner',
		rejectLabel: '',
		judge,
		rejected: false,
		before: { vendors: [], cookies: [], cookieCount: 0 },
		after: null,
	},
});
const finding = (result, key) => result.findings.find((item) => item.key === key) || {};

test('insights: a hidden Reject fails, pre-ticked boxes fail, and the copy is in English', () => {
	const judge = judgeBanner({
		accept: accept(),
		reject: null,
		rejectHidden: true,
		boxes: [box('Marketing cookies', true)],
	});
	const result = review(consentWith(judge));
	const choice = finding(result, 'an-banner-choice');
	assert.equal(choice.verdict, 'fail');
	assert.equal(choice.severity, 'high');
	assert.match(choice.title, /Reject is harder to find than Accept/);
	assert.match(choice.evidence, /Reject is in the markup but not visible on the first layer\./);
	assert.doesNotMatch(choice.evidence, /\{|an-banner-/);
	const boxes = finding(result, 'an-banner-prechecked');
	assert.equal(boxes.verdict, 'fail');
	assert.match(boxes.evidence, /1 non-essential purpose box\(es\) start checked: Marketing cookies\./);
});

test('insights: equal Accept and Reject pass, and no judge means no finding', () => {
	const passing = review(
		consentWith(judgeBanner({ accept: accept(), reject: reject(), boxes: [box('Analytics', false)] }))
	);
	assert.equal(finding(passing, 'an-banner-choice').verdict, 'pass');
	assert.equal(finding(passing, 'an-banner-prechecked').key, undefined);
	const none = review(consentWith(null));
	assert.equal(finding(none, 'an-banner-choice').key, undefined);
});
