const test = require('node:test');
const assert = require('node:assert');
const { staleQueued } = require('../../scripts/facebook-queue');

test('a queued Page post drops when its slug left the batch captions (#5416)', () => {
	const book = {
		posts: {
			'auto-2026-12-20/01-u-perlesandco-com': [
				{ channel: 'facebook', profile: 'Facebook Page', id: 'old', result: 'queued', at: '2026-12-21T23:05:00.000Z' },
			],
			'auto-2026-12-20/01-u-pisshamster-com': [
				{ channel: 'facebook', profile: 'Facebook Page', id: 'new', result: 'queued', at: '2026-12-21T23:05:00.000Z' },
			],
			'auto-2026-12-19/01-u-old-com': [
				{ channel: 'facebook', profile: 'Facebook Page', id: 'other', result: 'queued', at: '2026-12-20T23:05:00.000Z' },
			],
		},
	};
	const stale = staleQueued(book, ['auto-2026-12-20'], 'Facebook Page', () => ({
		'01-u-pisshamster-com': { facebook: 'kept' },
	}));
	assert.deepStrictEqual(
		stale.map((row) => row.name),
		['auto-2026-12-20/01-u-perlesandco-com']
	);
});
