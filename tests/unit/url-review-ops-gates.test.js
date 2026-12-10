'use strict';

/**
 * CI contract for reviewUrl ops-flag + capture SSRF regression gate (#5097).
 * Suites: #5080 (fetchCaptureUrl) in url-review-capture-bundle.test.js;
 *         #5081 (2^4 flag matrix) in url-review-ops-flag-matrix.test.js.
 */

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '../..');
const pkg = require('../../package.json');

const GATE_SUITES = [
	'tests/unit/url-review-capture-bundle.test.js',
	'tests/unit/url-review-ops-flag-matrix.test.js',
];

test('test:url-review-ops-gates runs the SSRF + ops-flag-matrix suites (#5097)', () => {
	const script = pkg.scripts['test:url-review-ops-gates'];
	assert.ok(script, 'missing package.json scripts.test:url-review-ops-gates');
	assert.equal(script, 'scripts/run-test-url-review-ops-gates.sh');
	const sh = fs.readFileSync(path.join(root, 'scripts/run-test-url-review-ops-gates.sh'), 'utf8');
	for (const rel of GATE_SUITES) {
		assert.match(sh, new RegExp(rel.replace(/\./g, '\\.')), rel + ' not in runner');
		assert.ok(fs.existsSync(path.join(root, rel)), rel + ' missing on disk');
	}
	assert.match(sh, /fflate/);
});

test('url-review-unit CI invokes test:url-review-ops-gates (#5097)', () => {
	const ci = fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
	assert.match(ci, /npm run test:url-review-ops-gates/);
	assert.match(ci, /#5097/);
});

test('capture SSRF surface exports stay wired (#5080)', () => {
	const bundle = require('../../functions/url-review-capture-bundle');
	assert.equal(typeof bundle.fetchCaptureUrl, 'function');
	assert.ok(bundle.CAPTURE_FETCH_BODY_MAX > 0);
});

test('ops flag ENV_KEY pins match the four live toggles (#5081)', () => {
	const fixDiff = require('../../functions/url-review-fix-diff-wire');
	const verify = require('../../functions/url-review-fix-diff-verify-wire');
	const contentGap = require('../../functions/url-review-indexnow-content-gap');
	const ruleStats = require('../../functions/url-review-finding-feedback-prioritize');
	assert.equal(fixDiff.ENV_KEY, 'URL_REVIEW_FIX_DIFF_ENQUEUE');
	assert.equal(contentGap.ENV_KEY, 'URL_REVIEW_INDEXNOW_CONTENT_GAP');
	assert.equal(ruleStats.ENV_KEY, 'URL_REVIEW_RULESTATS_DEMOTE');
	assert.equal(verify.ENV_KEY, 'URL_REVIEW_FIX_DIFF_VERIFY');
});