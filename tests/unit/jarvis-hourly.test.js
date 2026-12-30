const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const hourly = require('../../functions/jarvis-hourly');
const push = require('../../functions/jarvis-push');
const ops = require('../../functions/ops-schedule');

const HOUR = 3600000;
const MIN = 60000;
// 15:10 in Bogotá.
const DAY = Date.parse('2026-12-29T20:10:00Z');
const iso = (t) => new Date(t).toISOString();

// Firestore stand-in for the collections the recap reads: where, orderBy and limit on real rows.
function fakeDb(data) {
	const clock = { now: Infinity };
	const docs = {};
	const reads = [];
	const query = (c, filters, max) => ({
		where: (f, op, v) => query(c, filters.concat([[f, v]]), max),
		orderBy: () => query(c, filters, max),
		select: () => query(c, filters, max),
		limit: (n) => query(c, filters, n),
		get: async () => {
			const rows = (data[c] || [])
				.filter((r) => new Date(r.at).getTime() <= clock.now && filters.every(([f, v]) => r[f] >= v))
				.slice(0, max);
			reads.push([c, rows.length]);
			return { docs: rows.map((r) => ({ data: () => r })) };
		},
		doc: (id) => ({
			get: async () => ({ exists: !!docs[c + '/' + id], data: () => docs[c + '/' + id] }),
			set: async (row) => void (docs[c + '/' + id] = row),
		}),
	});
	return {
		clock,
		docs,
		reads,
		collection: (c) => query(c, [], Infinity),
		runTransaction: (fn) => fn({ get: (ref) => ref.get(), set: (ref, row) => ref.set(row) }),
	};
}

const log = (at, source, level, text, ref) => ({ at: new Date(at), addedAt: new Date(at), source, level, text, ref });
const pushed = (at, kind, title, more) => Object.assign({ at: iso(at), kind, title, body: '', ref: '' }, more);
const texts = (input) => hourly.events(input).map((e) => e.text);

test('ranks money, alerts, CI on main and approvals over finished work', () => {
	const t = DAY - 20 * MIN;
	const list = texts({
		pushes: [
			pushed(t, 'outreach', 'Send notice to a.example'),
			pushed(t, 'money', '$29 · Report paid · northwind.example'),
			pushed(t, 'alerts', 'Jarvis alert', { body: 'The pricing page is down.' }),
		],
		logs: [
			log(t, 'github', 'info', 'site: PR #12 merged: Faster hub (kaan)'),
			log(t, 'actions', 'error', 'site: Jarvis worker #88 failure in 3m02s on main (push)'),
		],
	});
	assert.deepEqual(list, [
		'$29 · Report paid · northwind.example',
		'The pricing page is down.',
		'1 CI workflow failing on main: Jarvis worker',
		'Send notice to a.example',
		'Merged #12: Faster hub',
	]);
});

test('merges repeats into one line', () => {
	const t = DAY - 30 * MIN;
	const list = texts({
		pushes: [1, 2, 3].map((i) => pushed(t + i * MIN, 'reviews', 'New review: s' + i + '.example', { ref: 'r' + i })),
		logs: [
			log(t, 'function', 'error', 'mailCanary failed after 2 s: no key', 'job:mailCanary'),
			log(t + 5, 'function', 'error', 'mailCanary: Error: no key', 'log:mailCanary'),
			log(t, 'github', 'info', 'site: PR #1 merged: A (kaan)'),
			log(t, 'github', 'info', 'site: PR #2 merged: B (kaan)'),
			log(t, 'github', 'info', 'site: PR #2 closed: B (kaan)'),
		],
	});
	assert.deepEqual(list, [
		'Error in mailCanary failed after 2 s: no key',
		'3 reviews finished, last: New review: s3.example',
		'2 PRs merged: #1, #2',
	]);
});

test('CI that failed and passes again is not reported as failing', () => {
	const t = DAY - 40 * MIN;
	const run = (at, n, how) =>
		log(
			at,
			'actions',
			how === 'success' ? 'info' : 'error',
			'site: Deploy #' + n + ' ' + how + ' in 1m on main (push)'
		);
	assert.deepEqual(texts({ logs: [run(t + MIN, 2, 'success'), run(t, 1, 'failure')] }), [
		'1 CI workflow failed and passes again: Deploy',
	]);
	assert.deepEqual(texts({ logs: [run(t, 1, 'success')] }), []);
	const odd = log(t, 'actions', 'error', 'site: Build on push #7 (attempt 2) timed_out on fix/a-b (push)');
	assert.deepEqual(texts({ logs: [odd] }), ['1 CI workflow failing on branches: Build on push']);
});

test('sign-in codes, the briefing, tests and earlier recaps never go in', () => {
	const pushes = ['codes', 'briefing', 'test', 'update', 'hourly'].map((kind) =>
		pushed(DAY - MIN, kind, 'Code 123456')
	);
	assert.deepEqual(texts({ pushes }), []);
});

test('the push holds six lines at most and stays quiet about minor things', () => {
	const e = (score, text) => ({ score, text, at: DAY });
	assert.equal(hourly.message([], { now: DAY }), null);
	assert.equal(hourly.message([e(45, 'Jarvis did 2 actions')], { now: DAY }), null);
	const msg = hourly.message(
		[100, 95, 90, 80, 70, 60, 50].map((s) => e(s, 'e' + s)),
		{ now: DAY }
	);
	assert.equal(msg.title, 'Last hour: 6 things to know');
	assert.equal(msg.body, 'e100');
	assert.equal(msg.lines.length, 6);
	assert.deepEqual(
		msg.actions.map((a) => a.tab),
		['overview', 'products:console']
	);
	assert.equal(msg.quiet, false);
});

const deps = (db, now, sent) => ({
	db,
	now,
	wanted: async () => true,
	send: async (msg) => {
		sent.push(msg);
		return { sent: 1 };
	},
});

test('one run an hour sends once, and an empty hour sends nothing', async () => {
	const db = fakeDb({ jarvis_pushes: [pushed(DAY - 10 * MIN, 'money', '$29 · Run paid')], jarvis_log: [] });
	const sent = [];
	assert.equal(await hourly.run(deps(db, DAY, sent)), '1 lines to 1 phone');
	assert.equal(await hourly.run(deps(db, DAY + MIN, sent)), 'already ran this hour');
	assert.equal(await hourly.run(deps(db, DAY + HOUR, sent)), 'nothing worth a recap');
	assert.equal(sent.length, 1);
	assert.equal(
		await hourly.run(Object.assign(deps(db, DAY + 2 * HOUR, sent), { wanted: async () => false })),
		'no phone keeps the hourly recap on'
	);
});

test('nights are silent and cover the night so far; 07:10 sounds and covers it all', async () => {
	const at = (h, day = 30) => Date.parse('2026-12-' + day + 'T' + String(h).padStart(2, '0') + ':10:00Z');
	assert.equal(hourly.isNight(at(2)), false); // 21:10
	assert.equal(hourly.isNight(at(3)), true); // 22:10
	assert.equal(hourly.isNight(at(11)), true); // 06:10
	assert.equal(hourly.isNight(at(12)), false); // 07:10
	assert.equal(iso(hourly.nightStart(at(12))), '2026-12-30T03:00:00.000Z');
	const db = fakeDb({
		jarvis_pushes: [
			pushed(at(3) + 20 * MIN, 'money', '$29 · Run paid', { ref: 'a' }),
			pushed(at(7) + 20 * MIN, 'inbox', 'Message from Ana'),
			pushed(at(11) + 20 * MIN, 'inbox', 'Message from Luis', { ref: 'b' }),
		],
	});
	const sent = [];
	for (let h = 3; h <= 13; h++) {
		db.clock.now = at(h);
		await hourly.run(deps(db, at(h), sent));
	}
	assert.deepEqual(
		sent.map((m) => [m.title, m.quiet]),
		[
			['Overnight: 1 thing to know', true],
			['Overnight: 2 things to know', true],
			['Overnight: 2 things to know', false],
		]
	);
	assert.equal(sent[2].lines[1], '2 inbox messages, last: Message from Luis');
});

test('activity counts 24 hours once, then only re-reads the last two', async () => {
	const rows = [
		log(DAY - 5 * MIN, 'github', 'info', 'x'),
		log(DAY - 6 * MIN, 'function', 'error', 'x'),
		log(DAY - 7 * MIN, 'function', 'info', 'routine'),
		log(DAY - 8 * MIN, 'actions', 'debug', 'started'),
		log(DAY - 5 * HOUR, 'push', 'info', 'x'),
	];
	const db = fakeDb({ jarvis_log: rows });
	const { hours } = await hourly.activity(db, DAY);
	assert.equal(hours.length, 24);
	assert.deepEqual(hours[23], { at: '2026-12-29T20:00:00.000Z', n: 2, errors: 1 });
	assert.equal(hours[18].n, 1);
	const again = await hourly.activity(db, DAY + MIN);
	assert.deepEqual(again.hours, hours);
	assert.deepEqual(
		db.reads.map((r) => r[1]),
		[5, 4]
	);
	const later = await hourly.activity(db, DAY + 3 * HOUR);
	assert.equal(later.hours[20].n, 2);
	assert.equal(later.hours[15].n, 1);
});

test('the kind is phone only, scheduled, and opens only screens the app has', async () => {
	assert.ok(push.KINDS.includes('hourly'));
	assert.ok(push.PHONE_ONLY.has('hourly'));
	assert.equal(ops.cron('jarvisHourly'), '10 * * * *');
	const index = fs.readFileSync(path.join(__dirname, '../../functions/index.js'), 'utf8');
	assert.match(index, /exports\.jarvisHourly = scheduled\(/);
});
