const test = require('node:test');
const assert = require('node:assert/strict');
const xq = require('../../scripts/x-queue');

test('a Buffer post still queued or already sent stays off the ES X queue', () => {
	const book = {
		posts: {
			'b/sent': [{ channel: 'x', profile: 'twitter (qalaburlreview)', result: 'sent' }],
			'b/queued': [{ channel: 'x', profile: 'twitter (qalaburlreview)', result: 'queued' }],
			'b/moved': [{ channel: 'x', profile: 'twitter (qalaburlreview)', result: 'moved' }],
		},
	};
	assert.equal(xq.bufferHold(book, 'b/sent'), 'already sent on X');
	assert.equal(xq.bufferHold(book, 'b/queued'), 'still queued on Buffer');
	assert.equal(xq.bufferHold(book, 'b/moved'), '');
	assert.equal(xq.bufferHold(book, 'b/new'), '');
});

test('the ES X queue posts at most two due slots a run', () => {
	assert.equal(xq.PER_RUN, 2);
	assert.equal(xq.PROFILE_NAME, 'x (qaurlreview)');
});
