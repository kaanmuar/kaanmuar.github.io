const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../functions/url-review-scenario-card');

test('scenarioCardDataUrl is a deterministic SVG data URL from review text', () => {
	const a = C.scenarioCardDataUrl({
		host: 'example.com',
		title: '3 internal links lead to an error',
		evidence: '/pricing answered 404.',
		consequence: 'Crawlers hit dead ends.',
		cta: 'Fix or redirect each path',
	});
	const b = C.scenarioCardDataUrl({
		host: 'example.com',
		title: '3 internal links lead to an error',
		evidence: '/pricing answered 404.',
		consequence: 'Crawlers hit dead ends.',
		cta: 'Fix or redirect each path',
	});
	assert.equal(a, b);
	assert.match(a, /^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
	assert.doesNotMatch(a, /lawsuit|sue|embarrass/i);
	const decoded = decodeURIComponent(a.replace(/^data:image\/svg\+xml;charset=utf-8,/, ''));
	assert.match(decoded, /example\.com/);
	assert.match(decoded, /OPERATIONAL IMPACT/);
	assert.match(decoded, /Fix or redirect/);
	assert.match(decoded, /QA-LAB · EVIDENCE/);
	assert.match(decoded, /WHAT WE SAW/);
});

test('topic mode labels the card as a sector scenario, not Live Report evidence (#4558)', () => {
	const url = C.scenarioCardDataUrl({
		host: 'acme.io',
		title: 'Common in SaaS: checkout edge cases',
		evidence: 'Pattern for checkout sites — not a Live Report claim.',
		consequence: 'Abandoned carts when labels are missing.',
		cta: 'Open the free review',
		mode: 'topic',
	});
	const decoded = decodeURIComponent(url.replace(/^data:image\/svg\+xml;charset=utf-8,/, ''));
	assert.match(decoded, /QA-LAB · SCENARIO/);
	assert.match(decoded, /PATTERN IN YOUR SECTOR/);
	assert.doesNotMatch(decoded, /WHAT WE SAW/);
	assert.doesNotMatch(decoded, /QA-LAB · EVIDENCE/);
});
