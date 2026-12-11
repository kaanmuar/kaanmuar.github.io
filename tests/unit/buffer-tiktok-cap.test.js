'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { isTikTokDailyCap } = require('../../scripts/buffer-queue');

test('isTikTokDailyCap matches Buffer TikTok day-quota errors (#5153)', () => {
	assert.equal(
		isTikTokDailyCap(
			'You have already scheduled the maximum number of video posts TikTok allows in a day (15). Please consider scheduling this post for another day.'
		),
		true
	);
	assert.equal(isTikTokDailyCap('maximum number of video posts for the day'), true);
	assert.equal(isTikTokDailyCap('Buffer 429 rate limit'), false);
	assert.equal(isTikTokDailyCap(''), false);
});
