'use strict';

/**
 * 2^4 ops flag matrix for live reviewUrl toggles (#5074).
 * Flags: FIX_DIFF_ENQUEUE × INDEXNOW_CONTENT_GAP × RULESTATS_DEMOTE × FIX_DIFF_VERIFY.
 */

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const fixDiff = require('../../functions/url-review-fix-diff-wire');
const verify = require('../../functions/url-review-fix-diff-verify-wire');
const contentGap = require('../../functions/url-review-indexnow-content-gap');
const ruleStats = require('../../functions/url-review-finding-feedback-prioritize');

const FLAGS = [
	'URL_REVIEW_FIX_DIFF_ENQUEUE',
	'URL_REVIEW_INDEXNOW_CONTENT_GAP',
	'URL_REVIEW_RULESTATS_DEMOTE',
	'URL_REVIEW_FIX_DIFF_VERIFY',
];

function envFromBits(bits) {
	const env = {};
	for (let i = 0; i < FLAGS.length; i += 1) {
		env[FLAGS[i]] = bits & (1 << i) ? '1' : '0';
	}
	return env;
}

test('ENV_KEY constants stay pinned to the four live ops flags', () => {
	assert.equal(fixDiff.ENV_KEY, 'URL_REVIEW_FIX_DIFF_ENQUEUE');
	assert.equal(contentGap.ENV_KEY, 'URL_REVIEW_INDEXNOW_CONTENT_GAP');
	assert.equal(ruleStats.ENV_KEY, 'URL_REVIEW_RULESTATS_DEMOTE');
	assert.equal(verify.ENV_KEY, 'URL_REVIEW_FIX_DIFF_VERIFY');
	assert.equal(verify.CONTENT_GAP_ENV_KEY, 'URL_REVIEW_INDEXNOW_CONTENT_GAP');
});

test('four ops flags are listed in .env.example and url-review-ops-flags.md', () => {
	const envExample = fs.readFileSync(path.join(__dirname, '../../functions/.env.example'), 'utf8');
	const opsFlags = fs.readFileSync(path.join(__dirname, '../../functions/url-review-ops-flags.md'), 'utf8');
	for (const key of FLAGS) {
		assert.match(envExample, new RegExp('^' + key + '=', 'm'), key + ' missing from .env.example');
		assert.match(opsFlags, new RegExp('`' + key + '`'), key + ' missing from url-review-ops-flags.md');
	}
});

test('2^4 matrix: each flag gates only its own eligible/enabled surface', () => {
	for (let bits = 0; bits < 16; bits += 1) {
		const env = envFromBits(bits);
		const expectEnqueue = !!(bits & 1);
		const expectGap = !!(bits & 2);
		const expectDemote = !!(bits & 4);
		const expectVerify = !!(bits & 8);

		assert.equal(fixDiff.wireEligible({}, env), expectEnqueue, `enqueue bits=${bits}`);
		assert.equal(contentGap.enabled({ env }), expectGap, `gap bits=${bits}`);
		assert.equal(ruleStats.enabled({ env }), expectDemote, `demote bits=${bits}`);
		assert.equal(verify.wireEligible({}, env), expectVerify, `verify bits=${bits}`);
	}
});

test('passive/softPreview short-circuit enqueue+verify even when all four flags are on', () => {
	const env = envFromBits(15);
	assert.equal(fixDiff.wireEligible({ passive: true }, env), false);
	assert.equal(fixDiff.wireEligible({ softPreview: true }, env), false);
	assert.equal(verify.wireEligible({ passive: true }, env), false);
	assert.equal(verify.wireEligible({ softPreview: true }, env), false);
	// demote + content-gap enabled() stay opt-in only (no run-type gate here)
	assert.equal(contentGap.enabled({ env }), true);
	assert.equal(ruleStats.enabled({ env }), true);
});

test('VERIFY on + content-gap off: contentGapIndexNowEligible stays false', () => {
	const env = {
		URL_REVIEW_FIX_DIFF_VERIFY: '1',
		URL_REVIEW_INDEXNOW_CONTENT_GAP: '0',
		URL_REVIEW_FIX_DIFF_ENQUEUE: '1',
		URL_REVIEW_RULESTATS_DEMOTE: '1',
	};
	assert.equal(verify.wireEligible({}, env), true);
	assert.equal(verify.contentGapIndexNowEligible(env, {}), false);
});

test('VERIFY on but missing IndexNow key: maybeIndexNow short-circuits with no-key', async () => {
	const env = {
		URL_REVIEW_FIX_DIFF_VERIFY: '1',
		URL_REVIEW_INDEXNOW_CONTENT_GAP: '1',
		URL_REVIEW_INDEXNOW_DESK: '1',
	};
	const pack = { id: 'p-matrix', host: 'shop.example.com', kind: 'git', path: 'llms.txt', status: 'approved' };
	const captureOut = { ok: true, urls: ['https://shop.example.com/llms.txt'] };
	const out = await verify.maybeIndexNow(pack, captureOut, { env, hooks: {}, key: null });
	assert.equal(out.attempted, false);
	assert.equal(out.reason, 'no-key');
	const bad = await verify.maybeIndexNow(pack, captureOut, { env, hooks: { indexNowKey: 'zzzz' } });
	assert.equal(bad.attempted, false);
	assert.equal(bad.reason, 'no-key');
});
