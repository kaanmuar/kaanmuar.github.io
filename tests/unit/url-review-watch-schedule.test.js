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

// Finding-level watch alerts (#4811)
const find = (key, verdict, title, extra) =>
	Object.assign({ key, verdict, title: title || 'Finding ' + key, severity: 'high' }, extra);
const withFindings = (findings, overall) => ({
	id: 'r' + findings.length + (overall || 80),
	host: 'shop.example.org',
	insights: { score: { overall: overall || 80, areas: { Security: { score: overall || 80 } } }, findings },
});
const gateOf = (before, after, opts) =>
	watch.deltaGate(core.compareRuns({ id: 'p', report: before, insights: before.insights }, after), {
		before,
		after,
		...opts,
	});

test('the delta gate names a new secret, subdomain takeover or TLS regression even at the same score', () => {
	const before = withFindings([find('sec-secrets', 'pass', 'ok')]);
	const secret = gateOf(before, withFindings([find('sec-secrets', 'fail', '1 secret in page source')]));
	assert.equal(secret.alert, true);
	assert.deepEqual(secret.reasons, [
		{ code: 'key', group: 'secrets', key: 'sec-secrets', title: '1 secret in page source', verdict: 'fail', was: '' },
	]);

	const take = gateOf(before, withFindings([find('sec-subdomain-takeover', 'fail', 'Takeover'), find('sec-subdomain-dangling', 'risk')]));
	assert.deepEqual(
		take.reasons.map((r) => [r.code, r.group, r.key]),
		[
			['key', 'takeover', 'sec-subdomain-takeover'],
			['key', 'takeover', 'sec-subdomain-dangling'],
		]
	);

	const tls = gateOf(before, withFindings([find('sec-tls-protocol', 'risk', 'Old TLS'), find('sec-leak-0', 'fail', 'Leak')]));
	assert.deepEqual(tls.reasons.map((r) => r.group + ':' + r.key).sort(), ['secrets:sec-leak-0', 'tls:sec-tls-protocol']);
});

test('high-value keys do not alert when already open, fixed, passing or outside the watched groups', () => {
	const open = withFindings([find('sec-secrets', 'fail')]);
	assert.equal(gateOf(open, withFindings([find('sec-secrets', 'fail')])).alert, false, 'still failing, not new');
	assert.equal(gateOf(open, withFindings([find('sec-secrets', 'pass')])).alert, false, 'fixed');
	assert.equal(gateOf(open, withFindings([find('sec-secrets-public', 'pass')])).alert, false, 'public keys are a pass');
	const quiet = withFindings([]);
	assert.equal(gateOf(quiet, withFindings([find('seo-title', 'risk')])).reasons[0].code, 'fresh', 'other keys stay generic');
	assert.equal(gateOf(quiet, withFindings([find('sec-tls', 'pass')])).alert, false);
	assert.equal(watch.deltaGate(core.compareRuns(open, open)).alert, false, 'no reports passed, no finding reasons');
});

test('a risk that turns into a fail on a watched key alerts as a regression', () => {
	const g = gateOf(withFindings([find('sec-tls', 'risk', 'Expires in 20 days')]), withFindings([find('sec-tls', 'fail', 'Expires in 5 days')]));
	assert.equal(g.alert, true);
	assert.equal(g.reasons[0].code, 'key');
	assert.equal(g.reasons[0].was, 'risk');
	assert.equal(g.reasons[0].verdict, 'fail');
});

test('the generic fresh reason skips titles already named, but keeps the rest', () => {
	const g = gateOf(
		withFindings([]),
		withFindings([find('sec-secrets', 'fail', 'Secret'), find('seo-title', 'risk', 'Title'), find('seo-desc', 'risk', 'Desc')])
	);
	assert.deepEqual(g.reasons.map((r) => r.code), ['key', 'fresh']);
	const fresh = g.reasons[1];
	assert.equal(fresh.count, 2);
	assert.deepEqual(fresh.titles, ['Title', 'Desc']);
});

const pay = (evidence, verdict, pages) =>
	find('sec-payment-scripts', verdict || 'pass', 'Payment scripts', { evidence, pages: pages || ['/checkout'], severity: 'info' });
const EV_A = 'Payment pages read: /checkout. Third-party scripts: 2 from 2 hosts (js.stripe.com, cdn.example.net). No integrity hash: 1.';

test('a changed payment-script inventory alerts even when every verdict stays pass', () => {
	const before = withFindings([pay(EV_A)]);
	assert.equal(gateOf(before, withFindings([pay(EV_A)])).alert, false, 'same inventory');
	assert.equal(gateOf(before, withFindings([pay(EV_A, 'pass', ['/checkout'])])).alert, false);

	const added = gateOf(before, withFindings([pay(EV_A.replace('2 from 2 hosts (js.stripe.com, cdn.example.net)', '3 from 3 hosts (js.stripe.com, cdn.example.net, evil.example.io)'))]));
	assert.equal(added.alert, true);
	assert.equal(added.reasons.length, 1);
	assert.equal(added.reasons[0].code, 'payment');
	assert.match(added.reasons[0].before, /^[0-9a-f]{12}$/);
	assert.notEqual(added.reasons[0].before, added.reasons[0].now);

	const sri = gateOf(before, withFindings([pay(EV_A.replace('integrity hash: 1', 'integrity hash: 2'))]));
	assert.equal(sri.reasons[0].code, 'payment', 'a dropped integrity hash changes the signature');

	const pages = gateOf(before, withFindings([pay(EV_A, 'pass', ['/checkout', '/cart'])]));
	assert.equal(pages.reasons[0].code, 'payment', 'a new payment page changes it');
});

test('the payment signature ignores page order and needs the finding in both runs', () => {
	const findings = require('../../functions/url-review-watch-findings');
	const a = withFindings([pay(EV_A, 'pass', ['/b', '/a'])]);
	const b = withFindings([pay(EV_A, 'pass', ['/a', '/b'])]);
	assert.equal(findings.paymentSignature(a), findings.paymentSignature(b));
	assert.equal(findings.paymentSignature(withFindings([])), '');
	assert.equal(findings.paymentReason(withFindings([]), a), null, 'first sighting is not a change');
	assert.equal(findings.paymentReason(a, withFindings([])), null, 'page vanished is not a script change');
	assert.equal(gateOf(withFindings([]), a).alert, false);
});

test('a payment finding that turns risky is named once as a payment change, not twice', () => {
	const g = gateOf(withFindings([pay(EV_A)]), withFindings([pay(EV_A + ' Skimming indicators: 1.', 'risk')]));
	assert.deepEqual(g.reasons.map((r) => r.code), ['payment']);
});

test('runWatch passes both reports to the gate so a finding-level alert reaches the sender', async () => {
	const priorRec = { id: 'old', report: withFindings([find('sec-secrets', 'pass')]) };
	const newRec = { id: 'new', status: 'complete', lang: 'en', report: withFindings([find('sec-secrets', 'fail', 'Secret leaked')]) };
	let seen = null;
	const result = await watch.runWatch(row({ lastReportId: 'old' }), {
		now: () => NOW,
		review: async () => newRec,
		loadPrior: async () => priorRec,
		save: async () => {},
		compare: core.compareRuns,
		sendAlert: async (input) => {
			seen = input;
			return { sent: true };
		},
	});
	assert.equal(result.outcome, 'alerted');
	assert.equal(seen.gate.reasons[0].code, 'key');
});

test('the alert mail names secrets, takeover, TLS and payment changes in every language', () => {
	const before = withFindings([pay(EV_A)]);
	const after = withFindings([
		find('sec-secrets', 'fail', 'Secret leaked'),
		find('sec-subdomain-takeover', 'fail', 'Takeover on old.example.org'),
		find('sec-tls-protocol', 'risk', 'TLS 1.0 still offered'),
		pay(EV_A.replace('hosts (', 'hosts (new.example.io, ')),
	]);
	const cmp = core.compareRuns({ id: 'p', insights: before.insights }, after);
	const gate = watch.deltaGate(cmp, { before, after });
	assert.deepEqual(gate.reasons.map((r) => r.code), ['key', 'key', 'key', 'payment']);
	['en', 'es', 'pt', 'de', 'fr', 'it'].forEach((lang) => {
		const mail = customerMail.watchAlertMail({ id: 'new', lang, report: after }, { cmp, reasons: gate.reasons, stopUrl: 'https://stop/x' });
		assert.match(mail.text, /Secret leaked/);
		assert.match(mail.text, /Takeover on old\.example\.org/);
		assert.match(mail.text, /TLS 1\.0 still offered/);
		assert.doesNotMatch(mail.html + mail.text, /\{\w+\}|undefined/, 'no unfilled placeholder in ' + lang);
	});
	const en = customerMail.watchAlertMail({ id: 'new', lang: 'en', report: after }, { cmp, reasons: gate.reasons });
	assert.match(en.text, /New secret exposed: Secret leaked/);
	assert.match(en.text, /Subdomain takeover risk: Takeover/);
	assert.match(en.text, /TLS regression: TLS 1\.0/);
	assert.match(en.text, /payment pages changed/);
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

test('pilotDeskActivateDefaults picks waitlist tier caps for desk activate (#4852)', () => {
	assert.deepEqual(watch.pilotDeskActivateDefaults({ requestedTier: 'starter', cadencePref: 'weekly' }), {
		watchSiteLimit: 5,
		cadenceAllow: 'weekly',
		days: 30,
	});
	assert.deepEqual(watch.pilotDeskActivateDefaults({ requestedTier: 'growth', requestedCap: 20 }), {
		watchSiteLimit: 20,
		cadenceAllow: 'daily',
		days: 30,
	});
	assert.deepEqual(watch.pilotDeskActivateDefaults({ requestedTier: 'agency', requestedCap: 0 }), {
		watchSiteLimit: 10,
		cadenceAllow: 'daily',
		days: 30,
	});
	assert.deepEqual(watch.pilotDeskActivateDefaults({ cap: 14, cadenceAllow: 'weekly' }), {
		watchSiteLimit: 14,
		cadenceAllow: 'weekly',
		days: 30,
	});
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
		'lang',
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

// Desk list + expiry reminders (#4813)
const DAY = 24 * HOUR;
const pilotAccount = (email, extra) =>
	Object.assign(
		{
			id: email,
			watchPilot: true,
			watchSiteLimit: 10,
			watchCadenceAllow: 'daily',
			watchPilotStartedAt: iso(NOW - 23 * DAY),
			watchPilotExpiresAt: iso(NOW + 7 * DAY - HOUR),
		},
		extra
	);
const interestDoc = (email, extra) =>
	Object.assign(
		{ email, requestedTier: 'growth', requestedCap: 20, cadencePref: 'daily', pilotStatus: 'waitlisted', createdAt: iso(NOW - 3 * DAY) },
		extra
	);

test('pilotDeskRows merges waitlist and active pilots, expiry first (#4813)', () => {
	const rows = watch.pilotDeskRows(
		[
			interestDoc('wait@example.com'),
			interestDoc('older@example.com', { createdAt: iso(NOW - 9 * DAY) }),
			interestDoc('late@example.com', { pilotStatus: 'active_30d' }),
			interestDoc('soon@example.com', { pilotStatus: 'active_30d' }),
			interestDoc('gone@example.com', { pilotStatus: 'active_30d' }),
			interestDoc('inv@example.com', { pilotStatus: 'invited' }),
		],
		[
			pilotAccount('late@example.com', { watchPilotExpiresAt: iso(NOW + 20 * DAY) }),
			pilotAccount('soon@example.com'),
			pilotAccount('gone@example.com', { watchPilotExpiresAt: iso(NOW - DAY) }),
			pilotAccount('nopilot@example.com', { watchPilot: false }),
		],
		NOW
	);
	assert.deepEqual(
		rows.map((r) => r.email + ':' + r.status),
		[
			'soon@example.com:active_30d',
			'late@example.com:active_30d',
			'inv@example.com:invited',
			'older@example.com:waitlisted',
			'wait@example.com:waitlisted',
			'gone@example.com:expired',
		]
	);
	const soon = rows[0];
	assert.equal(soon.pilot, true);
	assert.equal(soon.cap, 10);
	assert.equal(soon.cadenceAllow, 'daily');
	assert.equal(soon.daysLeft, 7);
	assert.equal(soon.requestedTier, 'growth');
	const gone = rows.find((r) => r.email === 'gone@example.com');
	assert.equal(gone.pilot, false);
	assert.equal(gone.daysLeft, null);
	assert.equal(rows.find((r) => r.email === 'wait@example.com').cap, 0);
});

test('pilotDeskRows lists an account pilot with no interest row and ignores bad rows', () => {
	const rows = watch.pilotDeskRows([{ email: '' }, null], [pilotAccount('solo@example.com'), { id: 'bad', watchPilot: true }], NOW);
	assert.equal(rows.length, 1);
	assert.equal(rows[0].email, 'solo@example.com');
	assert.equal(rows[0].status, 'active_30d');
	assert.deepEqual(watch.pilotDeskRows(null, null, NOW), []);
});

test('pilotsNeedingReminder picks T-7 once per expiry (#4813)', () => {
	const rows = watch.pilotDeskRows(
		[interestDoc('a@example.com', { pilotStatus: 'active_30d' })],
		[
			pilotAccount('a@example.com'),
			pilotAccount('far@example.com', { watchPilotExpiresAt: iso(NOW + 12 * DAY) }),
			pilotAccount('over@example.com', { watchPilotExpiresAt: iso(NOW - HOUR) }),
			pilotAccount('new@example.com', { watchPilotStartedAt: iso(NOW - HOUR), watchPilotExpiresAt: iso(NOW + 7 * DAY - 2 * HOUR) }),
		],
		NOW
	);
	const due = watch.pilotsNeedingReminder(rows, NOW);
	assert.deepEqual(due.map((d) => d.email), ['a@example.com']);
	assert.equal(due[0].days, 7);
	assert.equal(due[0].daysLeft, 7);
	assert.equal(due[0].key, watch.pilotReminderKey(7, iso(NOW + 7 * DAY - HOUR)));
	const sent = rows.map((r) => Object.assign({}, r, { reminders: r.email === 'a@example.com' ? [due[0].key] : [] }));
	assert.deepEqual(watch.pilotsNeedingReminder(sent, NOW), [], 'already reminded');
	const extended = sent
		.filter((r) => r.email === 'a@example.com')
		.map((r) => Object.assign({}, r, { pilotExpiresAt: iso(NOW + 6 * DAY) }));
	assert.equal(watch.pilotsNeedingReminder(extended, NOW).length, 1, 'a new expiry re-arms the reminder');
});

test('pilotsNeedingReminder adds T-1 only when asked and skips a missed T-7 (#4813)', () => {
	const mk = (hoursLeft, reminders) =>
		watch.pilotDeskRows(
			[interestDoc('t@example.com', { pilotStatus: 'active_30d', pilotReminders: reminders || [] })],
			[pilotAccount('t@example.com', { watchPilotExpiresAt: iso(NOW + hoursLeft * HOUR) })],
			NOW
		);
	assert.equal(watch.pilotsNeedingReminder(mk(20), NOW).length, 1, 'default windows: T-7 covers it');
	assert.equal(watch.pilotsNeedingReminder(mk(20), NOW)[0].days, 7);
	const t1 = watch.pilotsNeedingReminder(mk(20), NOW, { windows: [7, 1] });
	assert.equal(t1.length, 1);
	assert.equal(t1[0].days, 1, 'one reminder at the tightest window, not T-7 and T-1');
	assert.equal(t1[0].daysLeft, 1);
	const done = mk(20, [watch.pilotReminderKey(7, iso(NOW + 20 * HOUR))]);
	assert.equal(watch.pilotsNeedingReminder(done, NOW).length, 0, 'T-7 sent; default windows stay quiet');
	assert.equal(watch.pilotsNeedingReminder(done, NOW, { windows: [7, 1] }).length, 1, 'T-1 still goes');
	assert.equal(watch.pilotsNeedingReminder(mk(5 * 24), NOW, { windows: [7, 1] })[0].days, 7);
	assert.deepEqual(watch.pilotsNeedingReminder(null, NOW), []);
});

test('interestIdOf matches the interest doc id and the pilot reminder mail reads right (#4813)', () => {
	assert.equal(watch.interestIdOf('Owner@Example.com'), watch.cleanInterest({ requestedTier: 'starter' }, { email: 'owner@example.com' }).id);
	const mail = customerMail.watchPilotReminderMail({ daysLeft: 7, expiresAt: '2026-12-14T10:00:00.000Z', freeCap: 3, stopUrl: 'https://example.com/stop' });
	assert.match(mail.subject, /ends in 7 days/);
	assert.match(mail.text, /2026-12-14/);
	assert.match(mail.text, /free limit of 3/);
	assert.match(mail.html, /Manage watches/);
	assert.match(customerMail.watchPilotReminderMail({ daysLeft: 1, expiresAt: '2026-12-08' }).subject, /ends tomorrow/);
});

test('pilot offer / active / reminder mails are localized in all six languages (#4821 / #4824)', () => {
	const stopUrl = 'https://example.com/stop?t=abc';
	const builds = (lang) => [
		customerMail.watchPilotOfferMail({ lang, requestedTier: 'growth', requestedCap: 20, cadencePref: 'daily', stopUrl }),
		customerMail.watchPilotOfferMail({ lang, requestedTier: 'agency', requestedCap: 0, cadencePref: 'weekly', stopUrl }),
		customerMail.watchPilotActiveMail({ lang, cap: 12, cadenceAllow: 'weekly', expiresAt: '2026-12-14T10:00:00.000Z', stopUrl }),
		customerMail.watchPilotActiveMail({ lang, stopUrl }),
		customerMail.watchPilotReminderMail({ lang, daysLeft: 7, expiresAt: '2026-12-14T10:00:00.000Z', freeCap: 3, stopUrl }),
		customerMail.watchPilotReminderMail({ lang, daysLeft: 1, stopUrl }),
	];
	const englishSubjects = builds('en').map((m) => m.subject);
	['en', 'es', 'pt', 'de', 'fr', 'it'].forEach((lang) => {
		builds(lang).forEach((mail, i) => {
			const where = lang + ' mail #' + i;
			assert.equal(mail.lang, lang, where);
			assert.ok(mail.subject && mail.text && mail.html, where + ' has subject, text and html');
			[mail.subject, mail.text, mail.html].forEach((part) =>
				assert.doesNotMatch(part, /\{\w+\}|undefined|\[object/, where + ' has no unfilled slot')
			);
			assert.ok(mail.text.includes(stopUrl), where + ' keeps the stop link');
			assert.ok(mail.html.includes('stop?t=abc'), where + ' keeps the stop link in html');
			assert.ok(mail.html.includes('<html lang="' + lang + '"'), where + ' html lang');
			if (lang !== 'en') assert.notEqual(mail.subject, englishSubjects[i], where + ' subject is translated');
		});
	});
	const es = builds('es');
	assert.match(es[0].text, /growth \(20 sitios, revisiones diarias\)/);
	assert.match(es[1].text, /un número de sitios personalizado, revisiones semanales/);
	assert.match(es[2].text, /hasta 12 sitios hasta el 2026-12-14/);
	assert.match(es[3].text, /hasta el final de tu piloto/);
	assert.match(es[4].subject, /termina en 7 días/);
	assert.match(es[4].text, /el 2026-12-14/);
	assert.match(es[4].text, /límite gratuito de 3 sitios/);
	assert.match(es[5].subject, /termina mañana/);
	assert.match(es[5].text, /pronto/);
	assert.match(es[0].text, /Tu cuenta: https:\/\/\S+account=watch/, 'links the account page');
});

test('pilot mails fall back to English for a missing or unknown language (#4821 / #4824)', () => {
	const warns = [];
	const prev = console.warn;
	console.warn = (...args) => warns.push(args.join(' '));
	try {
		assert.equal(customerMail.watchPilotOfferMail({ requestedTier: 'starter', requestedCap: 5 }).lang, 'en');
		assert.equal(customerMail.watchPilotActiveMail({ lang: 'xx' }).lang, 'en');
		assert.equal(customerMail.watchPilotReminderMail({ lang: 'ES-mx', daysLeft: 3 }).lang, 'es');
		assert.ok(warns.some((line) => line.includes('unknown mail lang') && line.includes('xx')));
		assert.equal(warns.filter((line) => line.includes('unknown mail lang')).length, 1);
	} finally {
		console.warn = prev;
	}
});

test('mailBook falls back to English and warns when a watch copy locale is missing (#4821)', () => {
	const book = { en: { subject: 'English only' }, es: { subject: 'Solo español' } };
	const warns = [];
	const prev = console.warn;
	console.warn = (...args) => warns.push(args.join(' '));
	try {
		assert.equal(customerMail.mailBook(book, 'es', 'watch-pilot').subject, 'Solo español');
		assert.equal(customerMail.mailBook(book, 'pt', 'watch-pilot').subject, 'English only');
		assert.ok(warns.some((line) => line.includes('watch-pilot') && line.includes('pt')));
	} finally {
		console.warn = prev;
	}
});

test('interest language is kept and reaches the pilot reminder (#4824)', () => {
	const owner = { email: 'owner@example.com' };
	const es = watch.cleanInterest({ requestedTier: 'starter', lang: 'es' }, owner);
	assert.equal(es.lang, 'es');
	assert.equal(watch.cleanInterest({ requestedTier: 'starter', lang: 'xx' }, owner).lang, '');
	const row = watch.interestRow(null, es, NOW);
	assert.equal(row.lang, 'es');
	const repeat = watch.interestRow(row, watch.cleanInterest({ requestedTier: 'growth' }, owner), NOW + HOUR);
	assert.equal(repeat.lang, 'es', 'a repeat request without lang keeps the stored one');
	const rows = watch.pilotDeskRows(
		[Object.assign({}, row, { pilotStatus: 'active_30d' })],
		[{ id: 'owner@example.com', watchPilot: true, watchSiteLimit: 10, watchPilotStartedAt: iso(NOW - 25 * DAY), watchPilotExpiresAt: iso(NOW + 5 * DAY) }],
		NOW
	);
	assert.equal(rows[0].lang, 'es');
	assert.equal(watch.pilotsNeedingReminder(rows, NOW)[0].lang, 'es');
});

test('alert rules keep prior categories when omitted and reject junk (#4831)', () => {
	const owner = { email: 'owner@example.com', uid: 'u1' };
	const base = watch.clean({ host: 'shop.example.com', cadence: 'weekly' }, owner);
	assert.equal(base.ok, true);
	assert.equal(base.alertCategories, undefined);
	const withRules = watch.clean(
		{ host: 'shop.example.com', alertCategories: ['secrets', 'payment'], alertMinVerdict: 'fail' },
		owner
	);
	assert.deepEqual(withRules.alertCategories, ['secrets', 'payment']);
	assert.equal(withRules.alertMinVerdict, 'fail');
	assert.equal(watch.clean({ host: 'shop.example.com', alertCategories: ['cors'] }, owner).ok, false);
	assert.equal(watch.clean({ host: 'shop.example.com', alertMinVerdict: 'info' }, owner).ok, false);
	const kept = watch.upsert(
		{ alertCategories: ['secrets'], alertMinVerdict: 'fail', enabled: true, host: 'shop.example.com' },
		base,
		NOW
	);
	assert.deepEqual(kept.alertCategories, ['secrets']);
	assert.equal(kept.alertMinVerdict, 'fail');
	const pub = watch.publicWatch(kept);
	assert.deepEqual(pub.alertCategories, ['secrets']);
	assert.equal(pub.alertMinVerdict, 'fail');
});

test('delta gate honors alert category and min-verdict filters (#4831)', () => {
	const before = withFindings([find('sec-secrets', 'pass', 'ok')]);
	const after = withFindings([
		find('sec-secrets', 'risk', 'Maybe secret'),
		find('sec-tls-protocol', 'fail', 'Old TLS'),
	]);
	const all = gateOf(before, after);
	assert.equal(all.alert, true);
	assert.ok(all.reasons.some((r) => r.group === 'secrets'));
	assert.ok(all.reasons.some((r) => r.group === 'tls'));

	const secretsOnly = gateOf(before, after, { alertCategories: ['secrets'], alertMinVerdict: 'risk' });
	assert.deepEqual(
		secretsOnly.reasons.map((r) => r.group),
		['secrets']
	);

	const failOnly = gateOf(before, after, { alertCategories: ['secrets', 'tls'], alertMinVerdict: 'fail' });
	assert.deepEqual(
		failOnly.reasons.map((r) => r.group + ':' + r.verdict),
		['tls:fail']
	);

	const scoreQuiet = watch.deltaGate(core.compareRuns({ id: 'p', report: report(80, ['a'], { SEO: 80, Security: 80 }), insights: report(80, ['a'], { SEO: 80, Security: 80 }).insights }, report(70, ['a'], { SEO: 70, Security: 70 })), {
		alertCategories: ['secrets'],
	});
	assert.equal(scoreQuiet.alert, false, 'score drop silenced when score category off');

	const scoreOn = watch.deltaGate(core.compareRuns({ id: 'p', report: report(80, ['a'], { SEO: 80, Security: 80 }), insights: report(80, ['a'], { SEO: 80, Security: 80 }).insights }, report(70, ['a'], { SEO: 70, Security: 70 })), {
		alertCategories: ['score'],
	});
	assert.equal(scoreOn.alert, true);
	assert.equal(scoreOn.reasons[0].code, 'drop');
});
