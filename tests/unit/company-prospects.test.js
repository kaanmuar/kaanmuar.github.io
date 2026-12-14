const test = require('node:test');
const assert = require('node:assert/strict');
const CP = require('../../functions/company-prospects');
const P = require('../../functions/engagement-profiles');

const FINDINGS = [
	{ area: 'SEO', verdict: 'fail', severity: 'medium', title: '4 pages share the same title' },
	{
		area: 'Performance',
		verdict: 'fail',
		severity: 'medium',
		title: 'The booking page takes 6.1 s to show its content',
	},
	{ area: 'Performance', verdict: 'risk', severity: 'medium', title: 'Images are not compressed' },
	{ area: 'Accessibility', verdict: 'fail', severity: 'medium', title: '2 form controls have no label' },
	{ area: 'Security', verdict: 'pass', severity: 'high', title: 'HTTPS works' },
	{ area: 'GEO', verdict: 'fail', severity: 'low', title: '1 AI answer crawler is blocked' },
];
const PERSON = {
	kind: 'company',
	domain: 'hotelcasabrava.com.co',
	sector: 'hotel',
	name: 'Hotel Casa Brava',
	lang: 'es',
	country: 'co',
	emails: [{ email: 'info@hotelcasabrava.com.co', kind: 'role', url: 'https://www.hotelcasabrava.com.co/' }],
	phones: ['+576056601234'],
	socials: [
		{ network: 'facebook', handle: 'HotelCasaBrava', url: 'https://facebook.com/HotelCasaBrava' },
		{ network: 'instagram', handle: '@hotelcasabrava', url: 'https://instagram.com/hotelcasabrava' },
		{ network: 'x', handle: '@casabrava', url: 'https://x.com/casabrava' },
	],
};
const TRIAL = { code: 'TRY-ABC123', url: 'https://qalabreview.com/t/try-abc123' };

test('a Google Maps local break leads finding_1 even when sector weighting would pick something else (#5187)', () => {
	const mixed = FINDINGS.concat([
		{
			key: 'local-website',
			area: 'SEO',
			verdict: 'fail',
			severity: 'high',
			title: 'The Google Business Profile link returns 404',
		},
	]);
	const cited = CP.findingsFor(mixed, 'hotel');
	assert.equal(cited[0].key, 'local-website');
	assert.match(cited[0].title, /Google Maps listing points to a website that failed to load/);
	assert.equal(cited[1].title, 'The booking page takes 6.1 s to show its content');
});

test('findings follow the sector: a hotel hears about speed first, a bank about accessibility, the second from another area', () => {
	assert.deepEqual(
		CP.findingsFor(FINDINGS, 'hotel').map((f) => f.title),
		['The booking page takes 6.1 s to show its content', '2 form controls have no label']
	);
	assert.equal(CP.findingsFor(FINDINGS, 'bank')[0].area, 'Accessibility');
	assert.deepEqual(
		CP.findingsFor(FINDINGS, 'agency').map((f) => f.area),
		['SEO', 'GEO'],
		'an agency lives on search and AI answers, so a low GEO finding beats a medium speed one'
	);
	assert.ok(
		!CP.findingsFor(FINDINGS, 'crypto').some((f) => f.title === 'HTTPS works'),
		'passed checks are never cited'
	);
	assert.equal(
		CP.findingsFor(
			[
				{ area: 'SEO', severity: 'high', title: 'No title' },
				{ area: 'SEO', severity: 'low', title: 'Long title' },
			],
			'hotel'
		).length,
		2,
		'one area only still gives two'
	);
	assert.deepEqual(CP.findingsFor([], 'hotel'), []);
});

test("the offer goes to the published address and up to two profiles, in the site's language", () => {
	const o = CP.offerFor({ person: PERSON, findings: FINDINGS, sector: 'hotel-chain' });
	assert.equal(o.ok, true);
	assert.deepEqual(o.channels, ['email', 'social']);
	assert.equal(o.email, 'info@hotelcasabrava.com.co');
	assert.deepEqual(
		o.socials.map((s) => s.network),
		['instagram', 'facebook']
	);
	assert.equal(o.sector, 'hotel');
	assert.equal(o.lang, 'es');
	assert.match(o.reason, /commission/);
	const socialOnly = CP.offerFor({
		person: Object.assign({}, PERSON, { emails: [] }),
		findings: FINDINGS,
		sector: 'hotel',
	});
	assert.deepEqual(socialOnly.channels, ['social']);
	const german = CP.offerFor({
		person: Object.assign({}, PERSON, { country: 'de', lang: 'de' }),
		findings: FINDINGS,
		sector: 'hotel',
	});
	assert.deepEqual([german.channels, german.email], [['social'], ''], 'no cold email where B2B email needs consent');
	assert.equal(
		CP.offerFor({
			person: Object.assign({}, PERSON, { country: 'at', socials: [] }),
			findings: FINDINGS,
			sector: 'hotel',
		}).why,
		'no-contact'
	);
});

test('no offer to opt-outs, payers, companies already offered or courted, or without contacts', () => {
	const why = (c) => CP.offerFor(Object.assign({ person: PERSON, findings: FINDINGS, sector: 'hotel' }, c)).why;
	assert.equal(why({ dnc: true }), 'stopped');
	assert.equal(why({ person: Object.assign({}, PERSON, { stopped: 'asked' }) }), 'stopped');
	assert.equal(why({ paid: true }), 'paid');
	assert.equal(why({ person: Object.assign({}, PERSON, { stage: 'paid' }) }), 'paid');
	assert.equal(why({ person: Object.assign({}, PERSON, { stage: 'claimed' }) }), 'claimed');
	assert.equal(why({ person: Object.assign({}, PERSON, { stage: 'discount_sent' }) }), 'claimed');
	assert.equal(why({ person: Object.assign({}, PERSON, { stage: 'declined' }) }), 'stopped');
	assert.equal(why({ person: Object.assign({}, PERSON, { stage: 'found', offers: [{ code: 'TRY-X' }] }) }), 'offered');
	assert.equal(why({ person: Object.assign({}, PERSON, { stage: 'offered' }) }), 'offered');
	assert.equal(why({ profileCampaign: true }), 'profile-campaign');
	assert.equal(why({ sector: 'plumber' }), 'sector');
	assert.equal(why({ person: Object.assign({}, PERSON, { emails: [], socials: [] }) }), 'no-contact');
	assert.equal(why({ person: Object.assign({}, PERSON, { stage: 'found' }) }), '');
	assert.equal(why({ person: Object.assign({}, PERSON, { stage: 'engaged' }) }), '');
});

test('aesthetics without booking signals is rejected; fashion brochure soft-downranks (#4560)', () => {
	const drop = CP.offerFor({
		person: PERSON,
		findings: [],
		sector: 'aesthetics',
		html: '<p>Welcome to our clinic.</p>',
	});
	assert.equal(drop.ok, false);
	assert.equal(drop.why, 'no-booking');

	const fashion = CP.offerFor({
		person: Object.assign({}, PERSON, { sector: 'fashion', domain: 'boutique.example' }),
		findings: [],
		sector: 'fashion',
		html: '<p>Lookbook 2026. Visit our store.</p>',
	});
	assert.equal(fashion.ok, true);
	assert.equal(fashion.tier, 'fallback');
	assert.equal(fashion.resolvedLane, 'leads');

	const shop = CP.offerFor({
		person: Object.assign({}, PERSON, { sector: 'fashion', domain: 'shop.example' }),
		findings: [],
		sector: 'fashion',
		html: 'cdn.shopify.com <a href="/collections/all">Shop</a>',
	});
	assert.equal(shop.ok, true);
	assert.equal(shop.tier, 'primary');
	assert.ok(shop.signals.includes('ecom-platform') || shop.signals.includes('ecom-path'));
});

test('clean reviews (pass-only) still offer on the topic lane with scenario cites (#4558)', () => {
	const o = CP.offerFor({
		person: PERSON,
		findings: [{ area: 'SEO', verdict: 'pass', title: 'fine' }],
		sector: 'hotel',
	});
	assert.equal(o.ok, true);
	assert.equal(o.lane, 'topic');
	assert.ok(o.findings.length);
	assert.equal(o.findings[0].topic, true);
	assert.match(o.findings[0].title, /Common in/i);
	const vars = CP.scenarioVarsFor('hotelcasabrava.com.co', [{ area: 'SEO', verdict: 'pass', title: 'fine' }], o);
	assert.ok(vars.scenario_id);
	assert.match(vars.scenario_card_url, /^data:image\/svg\+xml/);
	assert.match(vars.scenario_subject, /Edge cases|hotel/i);
	assert.match(vars.scenario_body_line, /Not a Live Report/i);
	const row = CP.leadRow({ host: 'hotelcasabrava.com.co', cc: 'co' }, PERSON, o, TRIAL, vars);
	assert.match(row.live_report_url, /qalabreview\.com/);
	assert.match(row.live_report_url, /utm_campaign=outreach-new|hotelcasabrava/);
});

test('the lead row carries the trial, the findings in both languages and the published contacts', () => {
	const o = CP.offerFor({ person: PERSON, findings: FINDINGS, sector: 'hotel' });
	const r = CP.leadRow({ host: 'www.hotelcasabrava.com.co', cc: 'co' }, PERSON, o, TRIAL, {
		finding_1: 'la página de reservas tarda 6,1 s',
		country: 'Colombia',
	});
	assert.deepEqual(Object.keys(r), CP.LEAD_HEADER);
	assert.equal(r.sequence, 'T');
	assert.equal(r.host, 'hotelcasabrava.com.co');
	assert.equal(r.finding_1, 'la página de reservas tarda 6,1 s');
	assert.equal(r.finding_1_en, 'The booking page takes 6.1 s to show its content');
	assert.equal(r.finding_2, '2 form controls have no label');
	assert.deepEqual([r.trial_code, r.trial_url, r.trial_days, r.after_percent], [TRIAL.code, TRIAL.url, '2', '20']);
	assert.deepEqual(
		[r.instagram_url, r.facebook_url, r.linkedin_url, r.phone, r.country],
		[PERSON.socials[1].url, PERSON.socials[0].url, '', '+576056601234', 'Colombia']
	);
});

test('scenario Instantly vars fill when a cold_safe finding matches, and stay empty otherwise', () => {
	const o = CP.offerFor({ person: PERSON, findings: FINDINGS, sector: 'hotel' });
	const review = [
		{
			key: 'a11y-labels',
			verdict: 'fail',
			severity: 'medium',
			area: 'Accessibility',
			title: '2 form controls have no label',
			evidence: 'On /book. Screen readers announce them as unnamed fields.',
		},
		...FINDINGS,
	];
	const vars = CP.scenarioVarsFor('hotelcasabrava.com.co', review, o);
	assert.equal(vars.scenario_id, 'cold-a11y-labels');
	assert.equal(vars.scenario_subject, 'A form field on hotelcasabrava.com.co ships without a tied label');
	assert.match(vars.scenario_consequence, /form abandonment|labels/i);
	assert.match(vars.scenario_cta, /label/i);
	assert.match(vars.scenario_body_line, /Screen-reader|blank control/i);
	assert.match(vars.scenario_card_url, /^data:image\/svg\+xml/);
	const row = CP.leadRow({ host: 'hotelcasabrava.com.co', cc: 'co' }, PERSON, o, TRIAL, vars);
	assert.equal(row.scenario_id, 'cold-a11y-labels');
	const de = CP.offerFor({
		person: Object.assign({}, PERSON, { country: 'de', lang: 'de' }),
		findings: FINDINGS,
		sector: 'hotel',
	});
	const empty = CP.scenarioVarsFor('hotelcasabrava.com.co', review, de);
	assert.deepEqual(
		[
			empty.scenario_id,
			empty.scenario_subject,
			empty.scenario_consequence,
			empty.scenario_cta,
			empty.scenario_card_url,
		],
		['', '', '', '', '']
	);
	assert.deepEqual(
		CP.scenarioVarsFor('x.com', [{ key: 'sec-hsts', verdict: 'fail', title: 'HSTS' }], o).scenario_id,
		''
	);
});

test('profile messages wait for Carlos with the trial tone, and the ledger stops the domain-offer touches', () => {
	const o = CP.offerFor({ person: PERSON, findings: FINDINGS, sector: 'hotel' });
	const items = CP.socialItems(PERSON, o, TRIAL);
	assert.deepEqual(
		items.map((i) => [i.network, i.mode, i.tone, i.offer.code, i.offer.days, i.offer.percent]),
		[
			['instagram', 'copy', 'trial', TRIAL.code, 2, 20],
			['facebook', 'copy', 'trial', TRIAL.code, 2, 20],
		]
	);
	const prompt = P.prompt(items);
	assert.match(prompt, /Tone trial[^\n]*offer\.days days of full free access/);
	assert.match(prompt, /"weakest":"Performance"/);
	assert.doesNotMatch(P.prompt([Object.assign({}, items[0], { tone: 'cheer', touch: 1 })]), /Tone trial/);
	const doc = CP.socialDoc(
		items[0],
		'@hotelcasabrava, revisamos su sitio. {link}',
		TRIAL.url,
		Date.parse('2026-11-09T12:00:00Z')
	);
	assert.equal(doc.actions.reply.status, 'waiting');
	assert.equal(doc.report.offerKind, 'trial');
	assert.equal(doc.report.offer, TRIAL.code);
	assert.match(doc.actions.reply.draft, /qalabreview\.com\/t\/try-abc123/);
	const led = CP.profileLedger(
		null,
		PERSON.domain,
		o.socials,
		TRIAL.code,
		[items[0].key],
		Date.parse('2026-11-09T12:00:00Z')
	);
	assert.deepEqual([led.trial, led.stopped, led.code, led.touches.length], [TRIAL.code, 'company-trial', null, 1]);
	assert.equal(P.due(led, Date.parse('2026-12-30T00:00:00Z'), {}).why, 'stop');
});

test('the dashboard counts each company in every step it reached, with reviewed as a flag rather than a stage', () => {
	const out = CP.stageCounts([
		{ sector: 'hotel', stage: 'found' },
		{ sector: 'hotel', stage: 'found', reviewedAt: '2026-11-09T00:00:00Z' },
		{ sector: 'hotel', stage: 'offered' },
		{ sector: 'hotel-chain', stage: 'paid' },
		{ sector: 'bank', stage: 'trial_ended' },
		{ sector: 'bank', stage: 'declined', reviewedAt: 'x', offers: [{ code: 'TRY-A' }] },
		{ sector: 'weird', stage: 'claimed' },
		{ sector: 'hotel', stage: 'nonsense' },
	]);
	assert.deepEqual(out.stages, ['found', 'reviewed', 'offered', 'claimed', 'paid']);
	assert.deepEqual(
		out.rows.map((r) => [r.sector, r.found, r.reviewed, r.offered, r.claimed, r.paid]),
		[
			['hotel', 4, 3, 2, 1, 1],
			['bank', 2, 2, 2, 1, 0],
			['other', 1, 1, 1, 1, 0],
		]
	);
	assert.deepEqual([out.total.found, out.total.reviewed, out.total.offered, out.total.paid], [7, 6, 5, 1]);
});

test('a company is recorded through outreach-people touch, its own fields merged on the same row', async () => {
	const people = require('../../functions/outreach-people');
	const rows = {};
	const ref = (id) => ({
		id,
		get: async () => ({ exists: !!rows[id], data: () => rows[id] }),
		set: async (v, o) => {
			rows[id] = o && o.merge ? Object.assign({}, rows[id], v) : v;
		},
	});
	const db = {
		collection: () => ({ doc: ref }),
		runTransaction: async (fn) =>
			fn({
				get: (r) => r.get(),
				set: (r, v) => {
					rows[r.id] = v;
				},
			}),
	};
	const person = CP.personOf(
		{ host: 'www.hotelcasabrava.com.co', cc: 'co' },
		{
			name: 'Hotel Casa Brava',
			lang: 'es',
			country: 'co',
			emails: PERSON.emails,
			phones: PERSON.phones,
			socials: PERSON.socials,
		},
		'hotel'
	);
	await CP.record(db, person, 'found');
	await CP.record(db, person, '', { note: 'reviewed' }, { reviewedAt: '2026-11-09T12:00:00Z' });
	await CP.record(db, person, 'offered', { offers: [{ code: TRIAL.code, kind: 'company', url: TRIAL.url }] });
	await CP.record(db, person, 'found');
	const row = rows['web:hotelcasabrava.com.co'];
	assert.deepEqual(
		[row.kind, row.stage, row.domain, row.email, row.sector, row.country, row.reviewedAt],
		['company', 'offered', 'hotelcasabrava.com.co', 'info@hotelcasabrava.com.co', 'hotel', 'co', '2026-11-09T12:00:00Z']
	);
	assert.equal(row.links.instagram, PERSON.socials[1].url);
	assert.deepEqual(
		row.offers.map((o) => o.code),
		[TRIAL.code]
	);
	assert.deepEqual(row.phones, ['+576056601234']);
	assert.deepEqual(
		row.history.map((h) => h.stage),
		['found', 'found', 'offered'],
		'stages only move forward; reviewed is a note'
	);
	assert.ok(people.STAGES.includes('offered') && !people.STAGES.includes('reviewed'));
	assert.equal(CP.offeredYet(row), true);
});

test('the ledger id is web:<domain> and the trial terms come from outreach-trials: 2 days, then 20% for companies', () => {
	assert.equal(CP.idOf('https://www.Hotelcasabrava.com.co/x'), 'web:hotelcasabrava.com.co');
	assert.deepEqual(CP.terms(), { days: 2, after: 20 });
});

test("the send switch keeps company trial messages waiting in the first week, then lets them go within each network's cap", async () => {
	const { fakeDb } = require('./fixtures/fake-firestore');
	const Send = require('../../functions/outreach-send');
	const db = fakeDb();
	const DAY = 24 * 3600000;
	const launch = Date.parse('2026-11-10T12:00:00Z');
	const o = CP.offerFor({ person: PERSON, findings: FINDINGS, sector: 'hotel' });
	const doc = () =>
		CP.socialDoc(CP.socialItems(PERSON, o, TRIAL)[0], '@hotelcasabrava, revisamos su sitio. {link}', TRIAL.url, launch);

	assert.equal(await CP.needsApproval(db, 'instagram', launch), true, 'the first read sets launchAt and approves');
	assert.equal(
		(await db.collection('jarvis_settings').doc('outreach_send').get()).data().launchAt,
		new Date(launch).toISOString()
	);
	const early = doc();
	assert.equal(await CP.release(db, early, db, launch + 6 * DAY), false);
	assert.equal(early.actions.reply.status, 'waiting');
	assert.equal(await CP.emailApproved(db, launch + 6 * DAY), '', 'emails wait for Carlos in the first week too');

	const later = launch + 8 * DAY;
	const send = await Send.readSend(db, later);
	const cap = Send.capOf(send, 'instagram');
	const out = [];
	for (let i = 0; i <= cap; i += 1) {
		const d = doc();
		out.push([await CP.release(db, d, send, later), d.actions.reply.status, d.actions.reply.auto === true]);
	}
	assert.deepEqual(
		out.slice(0, cap),
		Array.from({ length: cap }, () => [true, 'approved', true])
	);
	assert.deepEqual(out[cap], [false, 'waiting', false], 'over the cap it waits for Carlos');
	assert.equal(await Send.capLeft(db, { network: 'instagram', kind: 'company', now: later, settings: send }), 0);
	assert.equal(
		await Send.capLeft(db, { network: 'instagram', kind: 'dm', now: later, settings: send }),
		cap,
		'company sends use their own kind of the cap'
	);

	assert.equal(await CP.emailApproved(send, later), 'yes');
	assert.equal(
		await Send.capLeft(db, { network: 'email', kind: 'company', now: later, settings: send }),
		Send.capOf(send, 'email'),
		'emails are not counted against the cap: Instantly limits them'
	);
	const row = CP.leadRow({ host: 'hotelcasabrava.com.co', cc: 'co' }, PERSON, o, TRIAL, { approved: 'yes' });
	assert.equal(row.approved, 'yes');

	await db.collection('jarvis_settings').doc('outreach_send').set({ alwaysApprove: true }, { merge: true });
	assert.equal(await CP.needsApproval(db, 'facebook', later), true, 'alwaysApprove holds everything');
	assert.equal(await CP.emailApproved(db, later), '');
});
