'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const mail = require('../../functions/blow-push-mail');
const bank = require('../../scripts/blow-push-reply-bank');
const hooks = require('../../scripts/social-hooks');

test('day-3 mail copy differs from wave1 and keeps honest unlock (#4879)', () => {
	const wave1 = mail.blowPushMail('en', { stopUrl: 'https://example.com/stop', name: 'Ana' });
	const day3 = mail.blowPushMail('en', { stopUrl: 'https://example.com/stop', name: 'Ana', wave: 'day3' });
	assert.notEqual(wave1.subject, day3.subject);
	assert.match(day3.subject, /still waiting|waiting/i);
	assert.match(day3.text, /Soft preview is not the free unlock/i);
	assert.match(day3.url, /utm_content=day3/);
	assert.equal(day3.wave, 'day3');
	assert.equal(mail.copyOf('es', 'day3').cta.length > 0, true);
});

test('reply bank has EN+ES topics for scout (#4879)', () => {
	const data = bank.load();
	assert.equal(data.campaign, mail.CAMPAIGN);
	['is_it_free', 'how_it_works', 'vs_lighthouse'].forEach((topic) => {
		assert.ok(data.replies.en[topic].length >= 2, 'en ' + topic);
		assert.ok(data.replies.es[topic].length >= 2, 'es ' + topic);
		assert.ok(bank.pick(data, 'en', topic));
	});
	assert.ok(data.rules.some((r) => /Soft preview alone/i.test(r)));
});

test('funnel audit and scorecard script exist (#4879)', () => {
	const root = path.join(__dirname, '../..');
	assert.ok(fs.existsSync(path.join(root, 'scripts/blow-push/funnel-audit.md')));
	assert.ok(fs.existsSync(path.join(root, 'scripts/blow-push/reply-bank.json')));
	assert.ok(fs.existsSync(path.join(root, 'scripts/blow-push-scorecard.js')));
	assert.ok(hooks.kinds().includes('freeReels'));
});
