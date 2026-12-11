'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const shield = require('../../scripts/blindar-shield-check');

test('shield-check exports canary and required files', () => {
	assert.match(shield.CANARY, /BLINDAR-CANARY/);
	assert.ok(shield.MUST.includes('LICENSE'));
	assert.ok(shield.MUST.includes('functions/url-review-config.js'));
});

test('shield-check passes on this worktree', () => {
	assert.equal(shield.main(), 0);
});
