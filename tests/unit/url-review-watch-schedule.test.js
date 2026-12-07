const test = require('node:test');
const assert = require('node:assert/strict');
const watch = require('../../functions/url-review-watch-schedule');
const core = require('../../functions/url-review-core');
const customerMail = require('../../functions/url-review-customer-mail');
const watchMailDelta = require('../../functions/url-review-watch-mail-delta');
const ops = require('../../functions/ops-schedule');
const secrets = require('../../functions/secrets');

const HOUR = 3600000;
const NOW = Date.parse('2026-12-07T14:00:00Z');
const iso = (ms) => new Date(ms).toISOString();

const row = (extra) =>
	Object.assign(
		{
			id: 'w1',
			email: 'owner@example.com',
			alertEmail: 'owner@example.com',
			host: 'shop.example.org',
			cadence: 'daily',
			enabled: true,
			lastRunAt: iso(NOW - 25 * HOUR),
		},
		extra
	);

const report = (overall, open, areas) => ({
	id: 'r' + overall + open.length,
	host: 'shop.example.org',
	fetchedAt: iso(NOW),
	insights: {
		score: {
			overall,
			areas: Object.fromEntries(Object.entries(areas || { SEO: overall }).map(([k, v]) => [k, { score: v }])),
		},
		findings: open.map((key) => ({ key, title: 'Finding ' + key, verdict: 'fail' })),
	},
});

test('clean accepts a public host in any URL shape and refuses the rest', () => {
	const owner = { email: 'Owner@Example.com', uid: 'u1' };
	const ok = watch.clean({ host: 'https://www.Shop.example.org/cart?x=1', cadence: 'Weekly', lang: 'es' }, owner);
	assert.equal(ok.ok, true);
	assert.equal(ok.host, 'shop.example.org');
	assert.equal(ok.email, 'owner@example.com');
	assert.equal(ok.cadence, 'weekly');
	assert.equal(ok.lang, 'es');
	assert.equal(ok.enabled, true);
	assert.equal(ok.id, watch.idOf('owner@example.com', 'shop.example.org'));
	assert.equal(watch.clean({ host: 'x.com' }, owner).cadence, 'weekly');
	assert.equal(watch.clean({ host: 'x.com', enabled: false }, owner).enabled, false);
	['localhost', '127.0.0.1', '10.0.0.5', 'intranet', 'a.local', ''].forEach((host) =>
		assert.equal(watch.clean({ host }, owner).ok, false, host)
	);
	assert.equal(watch.clean({ host: 'x.com', cadence: 'hourly' }, owner).ok, false);
	assert.equal(watch.clean({ host: 'x.com' }, {}).ok, false);
});

test('a watch is due after its cadence, with an hour of slack, and never while off, leased or backing off', () => {
	assert.equal(watch.isDue(row(), NOW), true);
	assert.equal(watch.isDue(row({ lastRunAt: iso(NOW - 23.5 * HOUR) }), NOW), true, 'inside the slack');
	assert.equal(watch.isDue(row({ lastRunAt: iso(NOW - 22 * HOUR) }), NOW), false, 'too early');
	assert.equal(watch.isDue(row({ cadence: 'weekly', lastRunAt: iso(NOW - 3 * 24 * HOUR) }), NOW), false);
	assert.equal(watch.isDue(row({ cadence: 'weekly', lastRunAt: iso(NOW - 7 * 24 * HOUR) }), NOW), true);
	assert.equal(watch.isDue(row({ lastRunAt: '' }), NOW), true, 'never run is due');
	assert.equal(watch.isDue(row({ enabled: false }), NOW), false);
	assert.equal(watch.isDue(row({ alertEmail: '' }), NOW), false);
	assert.equal(watch.isDue(row({ cadence: 'hourly' }), NOW), false);
	assert.equal(watch.isDue(row({ host: 'localhost' }), NOW), false);
	assert.equal(watch.isDue(row({ leaseUntil: iso(NOW + 5 * 60000) }), NOW), false, 'another tick holds it');
	assert.equal(watch.isDue(row({ leaseUntil: iso(NOW - 5 * 60000) }), NOW), true, 'stale lease');
	assert.equal(watch.isDue(row({ retryAfter: iso(NOW + HOUR) }), NOW), false);
	assert.equal(watch.isDue(row({ retryAfter: iso(NOW - HOUR) }), NOW), true);
});

test('dueWatches puts never-run first, then the longest wait, and honors the limit', () => {
	const rows = [
		row({ id: 'c', lastRunAt: iso(NOW - 30 * HOUR) }),
		row({ id: 'a', lastRunAt: '' }),
		row({ id: 'b', lastRunAt: iso(NOW - 48 * HOUR) }),
		row({ id: 'off', enabled: false, lastRunAt: '' }),
		row({ id: 'fresh', lastRunAt: iso(NOW - HOUR) }),
	];
	assert.deepEqual(
		watch.dueWatches(rows, NOW, 10).map((r) => r.id),
		['a', 'b', 'c']
	);
	assert.deepEqual(
		watch.dueWatches(rows, NOW, 2).map((r) => r.id),
		['a', 'b']
	);
	assert.deepEqual(watch.dueWatches(rows, NOW, 0), []);
	assert.deepEqual(watch.dueWatches(null, NOW), []);
});

test('the delta gate alerts on a real score drop, an area drop or a new failing finding, never on noise or a first run', () => {
	const cmp = (prev, now) => core.compareRuns(Object.assign({ id: 'p' }, prev), now);
	const base = report(80, ['a'], { SEO: 80, Security: 80 });

	assert.equal(watch.deltaGate(null).alert, false, 'no prior run');
	assert.equal(watch.deltaGate(cmp(base, report(79, ['a'], { SEO: 79, Security: 79 }))).alert, false, 'one point is noise');
	assert.equal(watch.deltaGate(cmp(base, report(85, ['a'], { SEO: 85, Security: 85 }))).alert, false, 'better');
	assert.equal(watch.deltaGate(cmp(base, report(80, [], { SEO: 80, Security: 80 }))).alert, false, 'a fix');

	const drop = watch.deltaGate(cmp(base, report(76, ['a'], { SEO: 76, Security: 76 })));
	assert.equal(drop.alert, true);
	assert.deepEqual(drop.reasons, [{ code: 'drop', before: 80, now: 76 }]);

	const fresh = watch.deltaGate(cmp(base, report(80, ['a', 'b'], { SEO: 80, Security: 80 })));
	assert.equal(fresh.alert, true, 'same score, new failing finding');
	assert.equal(fresh.reasons[0].code, 'fresh');
	assert.deepEqual(fresh.reasons[0].titles, ['Finding b']);

	const area = watch.deltaGate(cmp(base, report(80, ['a'], { SEO: 80, Security: 68 })));
	assert.equal(area.alert, true);
	assert.deepEqual(area.reasons, [{ code: 'area', area: 'Security', before: 80, now: 68 }]);

	assert.equal(watch.deltaGate(cmp(base, report(78, ['a'], { SEO: 78, Security: 78 })), { minDrop: 2 }).alert, true);
});

test('entitlement is a free MVP plan capped per owner, and flags pricing as TBD', () => {
	const rows = [row({ id: '1', host: 'a.com' }), row({ id: '2', host: 'b.com' }), row({ id: '3', host: 'c.com' })];
	assert.deepEqual(watch.entitlement([], 'a.com', {}), {
		ok: true,
		plan: 'mvp-free',
		cap: 3,
		pilot: false,
		pilotExpiresAt: '',
		priceTbd: true,
	});
	assert.equal(watch.entitlement(rows, 'd.com', {}).ok, false);
	assert.equal(watch.entitlement(rows, 'a.com', {}).ok, true, 'changing an existing watch is not a new one');
	assert.equal(watch.entitlement(rows.map((r) => Object.assign(r, { enabled: false })), 'd.com', {}).ok, true);
	assert.equal(watch.entitlement(rows, 'd.com', { WATCH_MAX_PER_OWNER: '5' }).ok, true);
});

test('concierge pilot raises the cap from the account doc until it expires (#4802)', () => {
	const rows = [1, 2, 3, 4].map((n) => row({ id: 'w' + n, host: 'h' + n + '.com' }));
	const active = {
		watchPilot: true,
		watchSiteLimit: 10,
		watchPilotExpiresAt: iso(NOW + 7 * 24 * HOUR),
	};
	const plan = watch.entitlement(rows, 'new.com', {}, active, NOW);
	assert.equal(plan.ok, true);
	assert.equal(plan.plan, 'pilot');
	assert.equal(plan.cap, 10);
	assert.equal(plan.priceTbd, false);
	assert.equal(watch.entitlement(rows, 'new.com', {}, { watchPilot: true, watchSiteLimit: 10, watchPilotExpiresAt: iso(NOW - HOUR) }, NOW).cap, 3);
	const on = watch.cleanPilotActivate({ email: 'Owner@Example.com', watchSiteLimit: 12, cadenceAllow: 'daily', days: 30 });
	assert.equal(on.ok, true);
	assert.equal(on.email, 'owner@example.com');
	const patch = watch.pilotActivatePatch(on, NOW);
	assert.equal(patch.account.watchPilot, true);
	assert.equal(patch.account.watchSiteLimit, 12);
	assert.equal(patch.interest.pilotStatus, 'active_30d');
	const off = watch.pilotActivatePatch(watch.cleanPilotActivate({ email: 'owner@example.com', on: false }), NOW);
	assert.equal(off.account.watchPilot, false);
	assert.ok(off.clear.includes('watchSiteLimit'));
});

test('upsert makes a new watch due at once, keeps the run history, and records an owner switch-off', () => {
	const input = watch.clean({ host: 'x.com', cadence: 'daily' }, { email: 'o@x.com', uid: '' });
	const made = watch.upsert(null, input, NOW);
	assert.equal(made.alertEmail, 'o@x.com');
	assert.equal(made.nextRunAt, iso(NOW));
	assert.equal(made.lastReportId, '');
	assert.equal(watch.isDue(Object.assign({ id: input.id }, made), NOW), true);

	const ran = Object.assign({}, made, { lastRunAt: iso(NOW - HOUR), lastReportId: 'r1', nextRunAt: iso(NOW + 23 * HOUR) });
	const off = watch.upsert(ran, Object.assign({}, input, { enabled: false }), NOW);
	assert.equal(off.enabled, false);
	assert.equal(off.disabledReason, 'owner');
	assert.equal(off.lastReportId, 'r1');
	assert.equal(watch.isDue(off, NOW + 48 * HOUR), false);

	const on = watch.upsert(Object.assign({}, off, { failCount: 5, retryAfter: iso(NOW + HOUR) }), input, NOW);
	assert.equal(on.enabled, true);
	assert.equal(on.disabledReason, '');
	assert.equal(on.failCount, 0);
	assert.equal(on.nextRunAt, iso(NOW), 're-enabled is due on the next tick');
	assert.equal(on.lastReportId, 'r1', 'keeps the baseline');
});

test('publicWatch hides the uid and the lease', () => {
	const shown = watch.publicWatch(row({ uid: 'secret', leaseUntil: iso(NOW) }));
	assert.equal(shown.uid, undefined);
	assert.equal(shown.leaseUntil, undefined);
	assert.equal(shown.host, 'shop.example.org');
});

function deps(overrides) {
	const calls = { saved: [], mails: [] };
	const d = Object.assign(
		{
			now: () => NOW,
			review: async () => ({ id: 'new', status: 'complete', lang: 'en', report: report(70, ['a', 'b']) }),
			loadPrior: async () => ({ id: 'old', report: Object.assign({ id: 'old' }, report(80, ['a'])) }),
			save: async (record) => calls.saved.push(record),
			compare: core.compareRuns,
			sendAlert: async (input) => {
				calls.mails.push(input);
				return { sent: true };
			},
		},
		overrides
	);
	return { d, calls };
}

test('the first run is the baseline: saved, linked to nothing, no mail', async () => {
	const { d, calls } = deps();
	const out = await watch.runWatch(row({ lastReportId: '' }), d);
	assert.equal(out.outcome, 'baseline');
	assert.equal(calls.mails.length, 0);
	assert.equal(calls.saved[0].watchOf, '');
	assert.equal(calls.saved[0].watchSubId, 'w1');
	assert.equal(out.patch.lastReportId, 'new');
	assert.equal(out.patch.lastRunAt, iso(NOW));
	assert.equal(out.patch.nextRunAt, iso(NOW + 24 * HOUR));
});

test('a worse run mails once and moves the baseline to the new report', async () => {
	const { d, calls } = deps();
	const out = await watch.runWatch(row({ lastReportId: 'old' }), d);
	assert.equal(out.outcome, 'alerted');
	assert.equal(calls.saved[0].watchOf, 'old');
	assert.equal(calls.mails.length, 1);
	assert.equal(calls.mails[0].gate.alert, true);
	assert.equal(out.patch.lastReportId, 'new');
	assert.equal(out.patch.lastAlertAt, iso(NOW));
	assert.equal(out.patch.lastAlertReportId, 'new');
});

test('a same-or-better run is saved but stays quiet', async () => {
	const { d, calls } = deps({
		review: async () => ({ id: 'new', status: 'complete', lang: 'en', report: report(90, []) }),
	});
	const out = await watch.runWatch(row({ lastReportId: 'old' }), d);
	assert.equal(out.outcome, 'quiet');
	assert.equal(calls.mails.length, 0);
	assert.equal(calls.saved.length, 1);
	assert.equal(out.patch.lastAlertAt, undefined);
});

test('an alert the mail gate holds back is recorded, not lost, and not counted as sent', async () => {
	const { d } = deps({ sendAlert: async () => ({ sent: false, why: 'dry-run' }) });
	const out = await watch.runWatch(row({ lastReportId: 'old' }), d);
	assert.equal(out.outcome, 'held');
	assert.equal(out.patch.heldAlertWhy, 'dry-run');
	assert.equal(out.patch.lastAlertAt, undefined);
	assert.equal(out.patch.lastReportId, 'new');

	const boom = deps({
		sendAlert: async () => {
			throw new Error('sendgrid down');
		},
	});
	const thrown = await watch.runWatch(row({ lastReportId: 'old' }), boom.d);
	assert.equal(thrown.outcome, 'held');
	assert.equal(thrown.patch.heldAlertWhy, 'sendgrid down');
});

test('a failed or incomplete review backs off, keeps the baseline, and switches the watch off after five in a row', async () => {
	const broke = deps({
		review: async () => {
			throw new Error('browser busy');
		},
	});
	const out = await watch.runWatch(row({ lastReportId: 'old', failCount: 1 }), broke.d);
	assert.equal(out.outcome, 'failed');
	assert.equal(out.patch.failCount, 2);
	assert.equal(out.patch.retryAfter, iso(NOW + watch.RETRY_MS));
	assert.equal(out.patch.lastReportId, undefined);
	assert.equal(out.patch.enabled, undefined);
	assert.equal(broke.calls.saved.length, 0);

	const stopped = deps({ review: async () => ({ id: 'x', status: 'stopped', report: report(10, []) }) });
	const last = await watch.runWatch(row({ lastReportId: 'old', failCount: 4 }), stopped.d);
	assert.equal(last.outcome, 'failed');
	assert.equal(last.patch.enabled, false);
	assert.equal(last.patch.disabledReason, 'failing');
});

test('the tick is a dry run unless live: it names what is due and runs nothing', async () => {
	const { d, calls } = deps();
	let claimed = 0;
	d.claim = async () => (claimed++, true);
	d.finish = async () => {};
	const dry = await watch.tick([row(), row({ id: 'w2', host: 'b.example.org', enabled: false })], d, { live: false, now: NOW });
	assert.equal(dry.live, false);
	assert.equal(dry.due, 1);
	assert.match(dry.notes[0], /would re-review shop\.example\.org/);
	assert.equal(claimed, 0);
	assert.equal(calls.saved.length, 0);
});

test('the live tick claims each due watch, runs it, writes the patch, and stops when out of room or time', async () => {
	const { d, calls } = deps();
	const finished = [];
	d.claim = async (r) => r.id !== 'w2';
	d.finish = async (r, patch) => finished.push([r.id, patch.lastReportId]);
	const rows = [
		row({ id: 'w1', lastReportId: 'old' }),
		row({ id: 'w2', host: 'b.example.org' }),
		row({ id: 'w3', host: 'c.example.org', lastReportId: 'old' }),
	];
	const out = await watch.tick(rows, d, { live: true, limit: 5, now: NOW });
	assert.equal(out.ran, 2, 'w2 was claimed by another tick');
	assert.deepEqual(finished, [
		['w1', 'new'],
		['w3', 'new'],
	]);
	assert.equal(calls.mails.length, 2);

	let polls = 0;
	d.room = () => polls++ < 1;
	const capped = await watch.tick(rows, d, { live: true, limit: 5, now: NOW });
	assert.equal(capped.ran, 1);
});

test('the alert mail names the drop and the new findings in every language and carries the delta table', () => {
	const prior = { id: 'old', report: report(80, ['a'], { SEO: 80 }) };
	const record = { id: 'new', lang: 'en', report: report(70, ['a', 'b'], { SEO: 70 }) };
	const cmp = core.compareRuns(prior.report, record.report);
	const gate = watch.deltaGate(cmp);
	['en', 'es', 'pt', 'de', 'fr', 'it'].forEach((lang) => {
		const rec = Object.assign({}, record, { lang });
		const delta = watchMailDelta.attachSections(prior, rec, lang);
		const mail = customerMail.watchAlertMail(rec, { cmp, reasons: gate.reasons, delta, stopUrl: 'https://stop/x' });
		assert.equal(mail.lang, lang);
		assert.match(mail.subject, /shop\.example\.org/);
		assert.match(mail.subject, /80/);
		assert.match(mail.text, /70/);
		assert.match(mail.text, /Finding b/);
		assert.match(mail.text, /https:\/\/stop\/x/);
		assert.match(mail.html, /<table/);
		assert.doesNotMatch(mail.html + mail.text, /\{\w+\}/, 'no unfilled placeholder in ' + lang);
	});
});

test('the ops table runs the watch tick on Monday to Saturday days with its own secrets and daily cap', () => {
	const job = ops.JOBS.find((r) => r.job === 'watchReviews');
	assert.ok(job);
	assert.equal(ops.cron('watchReviews'), '*/30 8-19 * * 1-6');
	assert.ok(job.gap >= 36, 'covers the Sunday silence');
	assert.equal(ops.budget('watchPerDay', {}), 24);
	assert.equal(ops.budget('watchPerDay', { WATCH_PER_DAY: '6' }), 6);
	assert.ok(secrets.watchReviews.includes('SENDGRID_API_KEY') && secrets.watchReviews.includes('BROWSER_KEY'));
});

test('waitlist interest: cap stays at three, tiers validate, no secrets stored (#4795)', () => {
	assert.equal(watch.MAX_PER_OWNER, 3);
	const full = [1, 2, 3].map((n) => row({ id: 'w' + n, host: 'site' + n + '.example.org' }));
	const plan = watch.entitlement(full, 'new.example.org', {});
	assert.equal(plan.ok, false);
	assert.equal(plan.cap, 3);

	const owner = { email: ' Owner@Example.com ', uid: 'u1' };
	const ok = watch.cleanInterest(
		{ requestedTier: 'growth', requestedCap: 20, cadencePref: 'daily', alertPref: 'slack-later', card: '4242' },
		owner
	);
	assert.equal(ok.ok, true);
	assert.equal(ok.email, 'owner@example.com');
	assert.equal(ok.requestedTier, 'growth');
	assert.equal(ok.requestedCap, 20);
	const stored = watch.interestRow(null, ok, NOW);
	assert.equal(stored.pilotStatus, 'waitlisted');
	assert.deepEqual(Object.keys(stored).sort(), [
		'alertPref',
		'cadencePref',
		'createdAt',
		'email',
		'notes',
		'pilotExpiresAt',
		'pilotInvitedAt',
		'pilotStartedAt',
		'pilotStatus',
		'requestedCap',
		'requestedTier',
		'updatedAt',
	]);
	const again = watch.interestRow(stored, ok, NOW + HOUR);
	assert.equal(again.createdAt, stored.createdAt);
	assert.equal(again.updatedAt, iso(NOW + HOUR));
	assert.equal(watch.interestInvitedPatch(NOW).pilotStatus, 'invited');

	assert.equal(watch.cleanInterest({ requestedTier: 'agency' }, owner).requestedCap, 0);
	assert.equal(watch.cleanInterest({ requestedTier: 'starter' }, owner).cadencePref, 'weekly');
	assert.equal(watch.cleanInterest({ requestedTier: 'starter', requestedCap: 99 }, owner).ok, false);
	assert.equal(watch.cleanInterest({ requestedTier: 'enterprise' }, owner).ok, false);
	assert.equal(watch.cleanInterest({ requestedTier: 'starter', cadencePref: 'hourly' }, owner).ok, false);
	assert.equal(watch.cleanInterest({ requestedTier: 'starter', alertPref: 'sms' }, owner).ok, false);
	assert.equal(watch.cleanInterest({ requestedTier: 'starter' }, {}).ok, false);
});
