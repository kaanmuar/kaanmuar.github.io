'use strict';
/* #4666 SendGrid Marketing Campaigns: opted-in contact upsert + single-send draft (no auto-send). */
const test = require('node:test');
const assert = require('node:assert/strict');
const marketing = require('../../functions/sendgrid-marketing');

test('sendgrid-marketing: contactPayload keeps only opted-in emails and warm fields', () => {
	const rows = marketing.contactPayload(
		[
			{ email: 'Asker@Example.com', firstName: 'Ada', source: 'url-review-followup' },
			{ email: 'bad', firstName: 'Nope' },
			{ email: 'cold@instantly.example', cold: true },
			{ email: '  ', firstName: 'Empty' },
			{ email: 'pass@example.com', firstName: 'Pat', lang: 'es' },
		],
		{ listIds: ['list-1'] }
	);
	assert.deepEqual(rows.list_ids, ['list-1']);
	assert.equal(rows.contacts.length, 2);
	assert.equal(rows.contacts[0].email, 'asker@example.com');
	assert.equal(rows.contacts[0].first_name, 'Ada');
	assert.equal(rows.contacts[0].custom_fields.source, 'url-review-followup');
	assert.equal(rows.contacts[1].email, 'pass@example.com');
	assert.equal(rows.contacts[1].custom_fields.lang, 'es');
});

test('sendgrid-marketing: contactPayload refuses Instantly/cold without list', () => {
	assert.throws(() => marketing.contactPayload([{ email: 'a@b.co' }], {}), /list/i);
	assert.deepEqual(marketing.contactPayload([{ email: 'a@b.co', cold: true }], { listIds: ['x'] }).contacts, []);
});

test('sendgrid-marketing: upsertContacts PUTs /v3/marketing/contacts', async () => {
	const calls = [];
	const fetch = async (url, init) => {
		calls.push({ url, method: init.method, body: JSON.parse(init.body) });
		return {
			ok: true,
			status: 202,
			async text() {
				return JSON.stringify({ job_id: 'job-1' });
			},
		};
	};
	const out = await marketing.upsertContacts({
		apiKey: 'k',
		listIds: ['list-warm'],
		contacts: [{ email: 'a@b.co', firstName: 'A', source: 'pass' }],
		fetch,
	});
	assert.equal(out.job_id, 'job-1');
	assert.equal(calls[0].url, 'https://api.sendgrid.com/v3/marketing/contacts');
	assert.equal(calls[0].method, 'PUT');
	assert.deepEqual(calls[0].body.list_ids, ['list-warm']);
	assert.equal(calls[0].body.contacts[0].email, 'a@b.co');
});

test('sendgrid-marketing: createSingleSend drafts only (never schedules)', async () => {
	const calls = [];
	const fetch = async (url, init) => {
		calls.push({ url, method: init.method, body: JSON.parse(init.body) });
		return {
			ok: true,
			status: 201,
			async text() {
				return JSON.stringify({ id: 'ss-1' });
			},
		};
	};
	const out = await marketing.createSingleSend({
		apiKey: 'k',
		name: 'Past askers Dec 2026',
		listId: 'list-warm',
		senderId: 12,
		suppressionGroupId: 34,
		subject: 'Your URL Review re-run offer',
		htmlContent: '<p>Hi</p>',
		plainContent: 'Hi',
		fetch,
	});
	assert.equal(out.id, 'ss-1');
	assert.equal(calls.length, 1);
	assert.match(calls[0].url, /singlesends$/);
	assert.equal(calls[0].body.email_config.sender_id, 12);
	assert.equal(calls[0].body.send_to.list_ids[0], 'list-warm');
	assert.doesNotMatch(JSON.stringify(calls), /schedule/);
});

test('sendgrid-marketing: pickOptedInFromReviews keeps follow-up tick only', () => {
	const people = marketing.pickOptedInFromReviews([
		{ email: 'a@b.co', followUp: true, name: 'A' },
		{ email: 'b@b.co', followUp: false, name: 'B' },
		{ email: 'c@b.co', optedIn: true, firstName: 'C', lang: 'pt' },
		{ email: 'd@b.co' },
	]);
	assert.deepEqual(
		people.map((p) => p.email),
		['a@b.co', 'c@b.co']
	);
	assert.equal(people[1].lang, 'pt');
	assert.equal(people[0].source, 'url-review-followup');
});
