'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const prioritize = require('../../functions/url-review-finding-feedback-prioritize');

test('demoteMultiplier ignores low vote counts and sub-threshold FP share', () => {
	assert.equal(prioritize.demoteMultiplier({ total: 2, fprStub: 0.9 }), 1);
	assert.equal(prioritize.demoteMultiplier({ total: 5, fprStub: 0.4 }), 1);
});

test('demoteMultiplier scales down toward MIN_MULTIPLIER at high FP share', () => {
	const mid = prioritize.demoteMultiplier({ total: 10, fprStub: 0.775 });
	assert.ok(mid > prioritize.MIN_MULTIPLIER && mid < 1);
	assert.equal(prioritize.demoteMultiplier({ total: 10, fprStub: 1 }), prioritize.MIN_MULTIPLIER);
});

test('applyToActionable lowers priority and re-sorts without removing rows', () => {
	const actionable = [
		{ key: 'noisy-rule', area: 'SEO', verdict: 'fail', severity: 'high', priority: 50, impactScore: 50, rank: 1 },
		{ key: 'quiet-rule', area: 'SEO', verdict: 'fail', severity: 'medium', priority: 40, impactScore: 40, rank: 2 },
	];
	const stats = {
		'noisy-rule': { total: 12, false_positive: 10, mute: 1, helpful: 1, fprStub: 0.917 },
		'quiet-rule': { total: 8, helpful: 8, fprStub: 0 },
	};
	prioritize.applyToActionable(actionable, stats);
	assert.equal(actionable.length, 2);
	assert.ok(actionable[0].key === 'quiet-rule', 'quiet rule should lead after demotion');
	assert.ok(actionable[1].priority < 50);
	assert.ok(actionable[1].feedbackDemote < 1);
	assert.equal(actionable[0].rank, 1);
	assert.equal(actionable[1].rank, 2);
});

test('enabled follows URL_REVIEW_RULESTATS_DEMOTE', () => {
	assert.equal(prioritize.enabled({ env: {} }), false);
	assert.equal(prioritize.enabled({ env: { URL_REVIEW_RULESTATS_DEMOTE: '1' } }), true);
	assert.equal(prioritize.enabled({ env: { URL_REVIEW_RULESTATS_DEMOTE: '0' }, force: true }), false);
});