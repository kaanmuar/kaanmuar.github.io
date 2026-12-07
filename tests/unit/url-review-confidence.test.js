const test = require('node:test');
const assert = require('node:assert/strict');
const confidence = require('../../functions/url-review-confidence.js');
const insights = require('../../functions/url-review-insights.js');

test('threat-intel and exposure rules are confirmed', () => {
	[
		'sec-safebrowsing',
		'sec-threatlists',
		'sec-linked-risk',
		'sec-linked-script',
		'sec-feodo',
		'sec-drop',
		'sec-blocklist',
		'sec-blocklist-2',
		'sec-backdoored',
		'sec-exposed-env',
		'sec-exposed-git',
		'sec-leak-0',
		'sec-leak-12',
	].forEach((key) => assert.equal(confidence.tierFor(key), 'confirmed', key));
});

test('deterministic checks on observed data are likely', () => {
	[
		'sec-exposed-locked',
		'sec-kev',
		'sec-osv',
		'sec-libraries',
		'sec-tls',
		'sec-tls-chain',
		'sec-dmarc',
		'sec-dmarc-pct',
		'sec-spf-lookups',
		'sec-mixed-live',
		'ax-color-contrast',
		'ax-clean',
		'a11y-axtree-link-name',
		'a11y-reflow-tablet',
		'pf-lcp',
		'pf-cls-lab',
		'seo-noindex',
		'seo-canonical-missing',
		'seo-broken-links',
		'an-gtm-and-gtag',
	].forEach((key) => assert.equal(confidence.tierFor(key), 'likely', key));
});

test('header policy gaps, content judgements and unknown rules are heuristic', () => {
	[
		'sec-csp',
		'sec-csp-bypass',
		'sec-hsts',
		'sec-coop',
		'sec-frame',
		'sec-permissions',
		'sec-referrer',
		'sec-sri',
		'sec-headers-uneven',
		'sec-dkim-none',
		'sec-securitytxt',
		'geo-llms',
		'seo-thin',
		'seo-soft-404',
		'an-consent',
		'local-nap',
		'a11y-statement',
		'brand-new-rule',
		'',
		undefined,
	].forEach((key) => assert.equal(confidence.tierFor(key), 'heuristic', String(key)));
});

test('the longest family wins and only whole key segments match', () => {
	assert.equal(confidence.tierFor('sec-exposed-locked'), 'likely');
	assert.equal(confidence.tierFor('sec-exposed-dump'), 'confirmed');
	assert.equal(confidence.tierFor('sec-https-extra'), 'heuristic');
	assert.equal(confidence.tierFor('SEC-LEAK-3'), 'confirmed');
	assert.equal(confidence.tierFor('sec-leakage'), 'heuristic');
});

test('every mapped family names a real tier and none is listed twice', () => {
	const seen = new Set();
	confidence.TIERS.forEach((tier) => {
		(confidence.MAPPING[tier] || []).forEach((family) => {
			assert.equal(seen.has(family), false, family + ' is listed twice');
			seen.add(family);
			assert.equal(confidence.tierFor(family), tier, family);
		});
	});
	assert.deepEqual(Object.keys(confidence.MAPPING).sort(), ['confirmed', 'likely']);
});

test('analyze() tags every finding with a tier and leaves the score alone', () => {
	const page = (url) => ({ url, status: 200, path: '/', inspect: { seo: {}, headers: {} } });
	const input = { pages: [page('https://example.com/')], extras: {}, limits: {} };
	const analysis = insights.analyze(input);
	assert.ok(analysis.findings.length > 0);
	analysis.findings.forEach((item) => {
		assert.ok(confidence.isTier(item.confidence), item.key + ' has tier ' + item.confidence);
		assert.equal(item.confidence, confidence.tierFor(item.key));
	});
	const rescored = insights.scoreFindings(analysis.findings.map(({ confidence: dropped, ...rest }) => rest));
	assert.deepEqual(rescored, analysis.score);
});

test('ruleIdOf keeps finding keys and refuses anything else', () => {
	assert.equal(confidence.ruleIdOf(' Sec-Leak-2 '), 'sec-leak-2');
	assert.equal(confidence.ruleIdOf('ax-color-contrast'), 'ax-color-contrast');
	assert.equal(confidence.ruleIdOf('a@b.co'), '');
	assert.equal(confidence.ruleIdOf('https://example.com/x'), '');
	assert.equal(confidence.ruleIdOf('x'), '');
	assert.equal(confidence.ruleIdOf('a'.repeat(80)), '');
});

test('domainHash ignores case, www and a trailing dot, and hides the host', () => {
	const hash = confidence.domainHash('Example.com');
	assert.match(hash, /^[a-f0-9]{32}$/);
	assert.equal(confidence.domainHash('www.example.com.'), hash);
	assert.notEqual(confidence.domainHash('example.org'), hash);
	assert.equal(confidence.domainHash(''), '');
	assert.equal(hash.includes('example'), false);
});

test('readFeedback takes a rule id and a known type, and nothing else', () => {
	assert.deepEqual(confidence.readFeedback({ ruleId: 'sec-csp', feedbackType: 'false_positive', email: 'a@b.co' }), {
		ruleId: 'sec-csp',
		feedbackType: 'false_positive',
	});
	assert.deepEqual(confidence.readFeedback({ rule_id: 'pf-lcp', feedback_type: 'HELPFUL' }), {
		ruleId: 'pf-lcp',
		feedbackType: 'helpful',
	});
	assert.deepEqual(confidence.readFeedback({ ruleId: 'sec-csp', feedbackType: 'wont_fix' }), {
		ruleId: 'sec-csp',
		feedbackType: 'wont_fix',
	});
	assert.deepEqual(confidence.readFeedback({ ruleId: 'sec-csp', feedbackType: 'mute' }), {
		ruleId: 'sec-csp',
		feedbackType: 'mute',
	});
	assert.equal(confidence.readFeedback({ ruleId: 'sec-csp', feedbackType: 'spam' }), null);
	assert.equal(confidence.readFeedback({ ruleId: 'not a rule', feedbackType: 'helpful' }), null);
	assert.equal(confidence.readFeedback(null), null);
});

test('recordFrom stores only the scrubbed fields', () => {
	const parsed = confidence.readFeedback({ ruleId: 'sec-leak-1', feedbackType: 'false_positive' });
	const row = confidence.recordFrom(parsed, {
		host: 'www.Shop.example',
		lang: 'DE',
		now: '2026-12-04T10:00:00.000Z',
		email: 'ana@example.com',
		url: 'https://shop.example/private',
	});
	assert.deepEqual(row, {
		rule_id: 'sec-leak-1',
		feedback_type: 'false_positive',
		domain_hash: confidence.domainHash('shop.example'),
		confidence: 'confirmed',
		lang: 'de',
		createdAt: '2026-12-04T10:00:00.000Z',
	});
	assert.doesNotMatch(JSON.stringify(row), /ana@|shop\.example|private/);
	const reported = confidence.recordFrom(parsed, { host: 'shop.example', confidence: 'likely' });
	assert.equal(reported.confidence, 'likely');
});

test('docIdFor gives one vote per review and rule', () => {
	const first = confidence.docIdFor('abc123', 'sec-csp');
	assert.match(first, /^[a-f0-9]{40}$/);
	assert.equal(confidence.docIdFor('abc123', 'sec-csp'), first);
	assert.notEqual(confidence.docIdFor('abc123', 'sec-hsts'), first);
	assert.notEqual(confidence.docIdFor('abc124', 'sec-csp'), first);
});

test('domain-scoped feedback uses one doc per owner, site and rule', () => {
	const domain = confidence.docIdForDomain('sec-hsts', 'shop.example', 'ana@example.com');
	assert.match(domain, /^[a-f0-9]{40}$/);
	assert.equal(confidence.docIdForDomain('sec-hsts', 'shop.example', 'ana@example.com'), domain);
	assert.notEqual(confidence.docIdForDomain('sec-csp', 'shop.example', 'ana@example.com'), domain);
	assert.notEqual(confidence.docIdForDomain('sec-hsts', 'shop.example', 'bob@example.com'), domain);
	assert.equal(
		confidence.docIdForStore({ ruleId: 'sec-hsts', feedbackType: 'mute' }, { host: 'shop.example', email: 'ana@example.com' }),
		domain
	);
	assert.equal(
		confidence.docIdForStore({ ruleId: 'sec-hsts', feedbackType: 'false_positive' }, { reviewId: 'r1', host: 'shop.example', email: 'ana@example.com' }),
		confidence.docIdFor('r1', 'sec-hsts')
	);
});

test('recordFrom stores owner_hash only for mute and wont_fix', () => {
	const mute = confidence.recordFrom(confidence.readFeedback({ ruleId: 'sec-csp', feedbackType: 'mute' }), {
		host: 'shop.example',
		email: 'ana@example.com',
	});
	assert.equal(mute.owner_hash, confidence.ownerHash('ana@example.com'));
	assert.doesNotMatch(JSON.stringify(mute), /ana@/);
	const fp = confidence.recordFrom(confidence.readFeedback({ ruleId: 'sec-csp', feedbackType: 'false_positive' }), {
		host: 'shop.example',
		email: 'ana@example.com',
	});
	assert.equal(fp.owner_hash, undefined);
});

test('ruleStats counts votes and the false-positive share per rule', () => {
	const stats = confidence.ruleStats([
		{ rule_id: 'sec-csp', feedback_type: 'false_positive' },
		{ rule_id: 'sec-csp', feedback_type: 'false_positive' },
		{ rule_id: 'sec-csp', feedback_type: 'helpful' },
		{ rule_id: 'sec-csp', feedback_type: 'wont_fix' },
		{ rule_id: 'pf-lcp', feedback_type: 'helpful' },
		{ rule_id: 'pf-lcp', feedback_type: 'bogus' },
		{ rule_id: '', feedback_type: 'helpful' },
	]);
	assert.deepEqual(stats['sec-csp'], { total: 4, false_positive: 2, wont_fix: 1, helpful: 1, mute: 0, rate: 0.5, fprStub: 0.5 });
	assert.deepEqual(stats['pf-lcp'], { total: 1, false_positive: 0, wont_fix: 0, helpful: 1, mute: 0, rate: 0, fprStub: 0 });
	const muted = confidence.ruleStats([
		{ rule_id: 'sec-csp', feedback_type: 'mute' },
		{ rule_id: 'sec-csp', feedback_type: 'false_positive' },
		{ rule_id: 'sec-csp', feedback_type: 'helpful' },
	]);
	assert.equal(muted['sec-csp'].fprStub, 0.667);
	assert.equal(Object.keys(stats).length, 2);
});
