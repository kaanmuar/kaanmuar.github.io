const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const core = require('../../js/admin-jarvis-core.js');
const jarvis = require('../../functions/jarvis.js');

const NOW = new Date('2026-10-25T15:00:00Z');
const daysAgo = (n, hour) => new Date(NOW.getTime() - n * core.DAY + (hour || 0) * 3600 * 1000);
const json = (body, status) => ({
	ok: (status || 200) < 400,
	status: status || 200,
	json: async () => body,
	text: async () => JSON.stringify(body),
});

test('each product gets its own numbers: CV, Studio, Lab and hub events never mix', () => {
	const window = core.windowFor(7, NOW);
	const rows = [
		{
			site: 'cv',
			kind: 'visit',
			createdAt: daysAgo(1),
			query: '?utm_source=LinkedIn',
			lang: 'es',
			screen: 'phone',
			label: 'acme-recruiter',
		},
		{ site: 'cv', kind: 'visit', createdAt: daysAgo(2), referrerHost: 'www.google.com' },
		{ site: 'cv', kind: 'export', name: 'pdf', createdAt: daysAgo(1) },
		{ site: 'cv', kind: 'click', name: 'hub_open', createdAt: daysAgo(1) },
		{ site: 'studio', kind: 'visit', createdAt: daysAgo(1) },
		{ site: 'studio', kind: 'run', createdAt: daysAgo(1) },
		{ site: 'lab', kind: 'click', name: 'lab_start', createdAt: daysAgo(3) },
	];
	const prior = [{ site: 'cv', kind: 'visit', createdAt: daysAgo(9) }];
	const cv = core.summarizeSite('cv', rows, prior, window);
	assert.deepEqual(cv.totals, { visits: 2, clicks: 0, exports: 1, runs: 0 });
	assert.equal(cv.kpis[0].prior, 1);
	assert.equal(cv.kpis[0].dir, 1);
	assert.equal(cv.lists.sources[0].label, 'linkedin (tagged link)');
	assert.deepEqual(cv.lists.links, [{ label: 'acme-recruiter', value: 1 }]);
	assert.equal(
		cv.series.values.reduce((a, b) => a + b, 0),
		2
	);
	const studio = core.summarizeSite('studio', rows, null, window);
	assert.deepEqual(studio.totals, { visits: 1, clicks: 0, exports: 0, runs: 1 });
	assert.equal(studio.prior, null);
	assert.equal(core.summarizeSite('lab', rows, [], window).totals.clicks, 1);
});

test('URL Review splits opens, reviews, payments and the funnel', () => {
	const window = core.windowFor(30, NOW);
	const summary = core.summarizeReview(
		{
			opens: [
				{ createdAt: daysAgo(1), query: '?utm_source=x&utm_campaign=premium' },
				{ createdAt: daysAgo(2) },
				{ createdAt: daysAgo(2) },
				{ createdAt: daysAgo(3) },
			],
			reviews: [
				{
					createdAt: daysAgo(1).toISOString(),
					email: 'ana@shop.co',
					status: 'complete',
					paid: true,
					priceUsd: 9,
					score: 80,
					requestedUrl: 'https://shop.example/a',
					frameworks: ['React'],
				},
				{ createdAt: daysAgo(2).toISOString(), email: 'leo@real.co', status: 'failed', score: 0, requestedUrl: 'nope' },
				{
					createdAt: daysAgo(1).toISOString(),
					email: '',
					source: 'sweep',
					sweep: { host: 'big.example' },
					status: 'complete',
					score: 40,
					requestedUrl: 'https://big.example/',
				},
				{
					createdAt: daysAgo(1).toISOString(),
					email: '',
					source: 'rivals',
					status: 'complete',
					requestedUrl: 'https://rival.example/',
				},
				{
					createdAt: daysAgo(1).toISOString(),
					email: 'kaanmuar@gmail.com',
					source: 'jarvis',
					status: 'complete',
					paid: true,
					free: true,
					priceUsd: 0,
					requestedUrl: 'https://mine.example/',
				},
				{
					createdAt: daysAgo(1).toISOString(),
					email: 'buyer@real.co',
					test: true,
					status: 'complete',
					paid: true,
					priceUsd: 9,
					requestedUrl: 'https://sandbox.example/',
				},
				{
					createdAt: daysAgo(3).toISOString(),
					email: 'qa@carlosandmunoz.com',
					status: 'complete',
					requestedUrl: 'https://team.example/',
				},
				{
					createdAt: daysAgo(1).toISOString(),
					email: 'ana@shop.co',
					status: 'checkout-open',
					requestedUrl: 'https://shop.example/a',
				},
				{
					createdAt: daysAgo(1).toISOString(),
					email: 'ana@shop.co',
					status: 'owner-claim',
					requestedUrl: 'https://shop.example/a',
				},
			],
			events: [
				{ site: 'review', kind: 'click', name: 'qa_review_share', createdAt: daysAgo(1) },
				{ site: 'review', kind: 'click', name: 'hub_x', createdAt: daysAgo(1) },
			],
			prior: { opens: 2, reviews: 2, ours: 10 },
		},
		window
	);
	assert.deepEqual(summary.totals, {
		opens: 4,
		reviews: 2,
		ours: 5,
		paid: 1,
		usd: 9,
		complete: 1,
		conversion: 50,
		avgScore: 80,
	});
	assert.deepEqual(
		summary.funnel.map((row) => row.value),
		[4, 2, 1, 1]
	);
	assert.equal(summary.kpis[0].delta, '+100%');
	assert.deepEqual(
		summary.kpis.slice(1, 3).map((k) => [k.label, k.value, k.delta]),
		[
			['Reviews by people', 2, '0%'],
			['Our runs', 5, '-50%'],
		]
	);
	assert.ok(summary.lists.sources.some((row) => row.label === 'x / premium (tagged link)'));
	assert.deepEqual(summary.lists.hosts.map((row) => row.label).sort(), ['none', 'shop.example']);
	assert.deepEqual(summary.lists.ourRuns.map((row) => row.label).sort(), [
		'country sweep',
		'our address',
		'rival sweep',
		'shared from Jarvis',
		'test',
	]);
	assert.equal(
		summary.reviewSeries.values.reduce((a, b) => a + b, 0),
		2
	);
	assert.equal(
		summary.oursSeries.values.reduce((a, b) => a + b, 0),
		5
	);
	assert.equal(summary.lists.actions.length, 1);
});

test('a review run is ours when a sweep, Jarvis, a test or our own address asked for it (#3194)', () => {
	const origin = (row) => core.reviewOrigin(Object.assign({ status: 'complete' }, row));
	assert.equal(origin({ email: 'ana@shop.co' }), '');
	assert.equal(origin({ email: '', sweep: { host: 'a.example' } }), 'sweep');
	assert.equal(origin({ email: '', source: 'rivals' }), 'rivals');
	assert.equal(origin({ email: '', rivalOf: 'r1' }), 'rivals');
	assert.equal(origin({ email: '', reasonCode: 'rivals' }), 'automated');
	assert.equal(origin({ email: 'carlos@x.co', source: 'jarvis' }), 'jarvis');
	assert.equal(origin({ email: 'buyer@real.co', test: true }), 'test');
	assert.equal(origin({ email: 'playwright+1@shop.example' }), 'test');
	assert.equal(origin({ email: 'ana@example.com' }), 'test');
	assert.equal(origin({ email: 'Kaanmuar@Gmail.com' }), 'team');
	assert.equal(origin({ email: 'hello@qalabreview.com' }), 'team');
	assert.equal(origin({ email: 'gicohiro@gmail.com' }), 'team');
	assert.equal(origin({ email: 'IngsOfGicohiro@gmail.com' }), 'team');
	assert.equal(origin({ email: 'notgicohiro@gmail.com' }), '');
	assert.equal(origin({ email: 'x@notcarlosandmunoz.com' }), '');
	assert.equal(core.reviewOrigin({ status: 'checkout-open', email: '' }), '', 'a payment row is not a run');
	const split = core.splitReviews([
		{ status: 'complete', email: 'ana@shop.co' },
		{ status: 'running', email: '' },
		{ status: 'paid-report', email: '' },
	]);
	assert.deepEqual([split.people.length, split.ours.length, split.kinds], [1, 1, { 'no asker email': 1 }]);
});

test('the inbox honours the real/test filter and flags what waits', () => {
	const window = core.windowFor(7, NOW);
	const messages = [
		{ email: 'a@real.co', createdAt: daysAgo(1), topic: 'Job' },
		{ email: 'qa@test.dev', createdAt: daysAgo(1), topic: 'Job' },
		{ email: 'b@real.co', createdAt: daysAgo(2), topic: 'Hi', response: 'thanks' },
	];
	const ratings = [
		{ email: 'c@real.co', createdAt: daysAgo(1), rating: 5 },
		{ email: 'd@real.co', createdAt: daysAgo(1), rating: 3, status: 'approved' },
	];
	const inbox = core.summarizeInbox(messages, ratings, window, window.prior, (email) => !/test\.dev$/.test(email));
	assert.equal(inbox.totals.messages, 2);
	assert.equal(inbox.totals.unanswered, 1);
	assert.equal(inbox.totals.pending, 1);
	assert.equal(inbox.totals.avg, 4);
});

test('anomaly, delta and the heatmap read sensibly', () => {
	assert.equal(core.anomaly([1, 1, 1, 1, 1, 1]), null);
	const spike = core.anomaly([2, 3, 2, 3, 2, 3, 2, 30]);
	assert.ok(spike && spike.z >= 2.5);
	assert.deepEqual(core.delta(15, 10), { pct: 50, text: '+50%', dir: 1 });
	assert.equal(core.delta(5, undefined).text, '');
	const grid = core.heatmap([{ createdAt: new Date('2026-10-26T14:00:00Z') }]);
	assert.equal(grid.length, 7);
	assert.equal(core.peak(grid), 'Mon 09:00 (1)');
});

test('the briefing ranks alerts first and readiness counts every check', () => {
	const window = core.windowFor(7, NOW);
	const rows = Array.from({ length: 20 }, (_, i) => ({ site: 'cv', kind: 'visit', createdAt: daysAgo(i % 6) }));
	const external = {
		health: {
			jobs: [
				{ job: 'sweepReviews', ok: false, error: 'boom' },
				{ job: 'mailDigest', ok: true },
			],
			failures: { total: 0 },
			reruns: { held: 0 },
		},
		github: {
			ok: true,
			ci: [{ name: 'CI', conclusion: 'failure' }],
			openBugs: 3,
			bugAreas: [{ label: 'be', value: 2 }],
			merged: { total: 4 },
		},
		uptime: { ok: true, pages: [{ product: 'cv', name: 'CV', ok: true, ms: 400 }], tlsDaysLeft: 10 },
	};
	const items = core.briefing({ products: { cv: core.summarizeSite('cv', rows, [], window) }, external });
	assert.equal(items[0].level, 'alert');
	assert.ok(items.some((row) => /sweepReviews failed/.test(row.text)));
	assert.ok(items.some((row) => /TLS certificate expires in 10/.test(row.text)));
	assert.equal(core.readiness(external), 50);
	assert.equal(core.readiness({}), null);
});

test('an empty briefing names down connections and low readiness instead of all clear (#2266)', () => {
	const conns = [{ state: 'live' }, { state: 'down' }, { state: 'partial' }, { state: 'off' }, { state: 'loading' }];
	assert.equal(core.systemsNote(conns, 71, 80), '2 connections need a look');
	assert.equal(core.systemsNote([{ state: 'down' }], 95, 80), '1 connection needs a look');
	assert.equal(core.systemsNote([{ state: 'live' }, { state: 'off' }], 71, 80), 'Readiness below 80%');
	assert.equal(core.systemsNote([{ state: 'live' }], 92, 80), '');
	assert.equal(core.systemsNote([], null, 80), '');
});

test('URL review bugs the daily fix held back for the Cursor plan are an alert that lists them (#1982)', () => {
	const needsAgent = [
		{ number: 330, title: 'BE: bot walls', url: 'https://github.com/kaanmuar/kaanmuar.github.io/issues/330' },
		{ number: 1176, title: 'BE: TLS', url: 'https://github.com/kaanmuar/kaanmuar.github.io/issues/1176' },
	];
	const external = { github: { ok: true, ci: [], openBugs: 2, bugAreas: [], merged: { total: 0 }, needsAgent } };
	const item = core.briefing({ products: {}, external }).find((row) => row.key === 'github:needs-agent');
	assert.equal(item.level, 'alert');
	assert.equal(
		item.text,
		'2 URL review bugs wait for the daily fix agent, held back to stay inside the Cursor plan: #330, #1176.'
	);
	const detail = core.briefDetail(item, { external });
	assert.deepEqual(detail.facts, [{ label: 'Waiting for an agent', value: '2' }]);
	assert.deepEqual(
		detail.links.map((row) => row.url),
		needsAgent.map((row) => row.url)
	);
	assert.equal(
		core
			.briefing({ products: {}, external: { github: Object.assign({}, external.github, { needsAgent: [] }) } })
			.some((row) => row.key === 'github:needs-agent'),
		false
	);
});

test('site visits add CV, Studio, Lab and URL Review, and a GA4 drop they do not share is consent, not an outage', () => {
	const product = (value, prior, values) => ({
		kpis: [{ value, prior }],
		totals: { visits: value },
		lists: {},
		series: { labels: ['2026-10-25', '2026-10-26'], values },
	});
	const products = { cv: product(40, 50, [10, 30]), lab: product(5, 5, [5, 0]), review: product(60, 50, [20, 40]) };
	const visits = core.siteVisits(products);
	assert.equal(visits.label, 'Site visits');
	assert.equal(visits.value, 105);
	assert.equal(visits.prior, 105);
	assert.deepEqual(visits.series.values, [35, 70]);
	assert.deepEqual(
		visits.parts.map((row) => row.label),
		['CV', 'QA Lab', 'URL Review']
	);
	assert.equal(core.siteVisits({}), null);

	const ga4 = { ok: true, groups: [{ sessions: 39, priorSessions: 5518 }] };
	const held = core.briefing({ products, external: { ga4 } }).find((row) => row.key === 'ga4:swing');
	assert.equal(held.level, 'info');
	assert.match(held.text, /only counts visitors who allow analytics/);
	const fell = core
		.briefing({ products: { cv: product(4, 50, [1, 3]) }, external: { ga4 } })
		.find((row) => row.key === 'ga4:swing');
	assert.equal(fell.level, 'warn');
	assert.equal(core.briefing({ external: { ga4 } }).find((row) => row.key === 'ga4:swing').level, 'warn');
});

test('voice and command-bar phrases map to actions', () => {
	assert.deepEqual(core.parseCommand('Jarvis, show URL review'), { type: 'go', product: 'review' });
	assert.deepEqual(core.parseCommand('simulator'), { type: 'go', product: 'studio' });
	assert.deepEqual(core.parseCommand('last 7 days'), { type: 'range', value: '7' });
	assert.deepEqual(core.parseCommand('all time'), { type: 'range', value: '365' });
	assert.deepEqual(core.parseCommand('last year'), { type: 'range', value: '365' });
	assert.deepEqual(core.parseCommand('export csv'), { type: 'export', format: 'csv' });
	assert.deepEqual(core.parseCommand('print everything'), { type: 'print', all: true });
	assert.deepEqual(core.parseCommand('run sweepReviews'), { type: 'run-job', job: 'sweepReviews' });
	assert.equal(core.parseCommand('why did the CV traffic drop on Tuesday?').type, 'ask');
});

test('CSV escapes commas, quotes and objects', () => {
	assert.equal(
		core.csv([
			{ a: 'x,"y"', b: { n: 1 } },
			{ a: 1, c: null },
		]),
		'a,b,c\n"x,""y""","{""n"":1}",\n1,,'
	);
	assert.equal(core.csv([]), '');
});

test('server: GitHub keeps the latest finished run per workflow and groups bugs by area', async () => {
	const urls = [];
	const fetch = async (url) => {
		urls.push(url);
		if (/actions\/runs/.test(url))
			return json({
				workflow_runs: [
					{ name: 'CI', status: 'in_progress' },
					{ name: 'CI', status: 'completed', conclusion: 'success', head_sha: 'abcdef123' },
					{ name: 'CI', status: 'completed', conclusion: 'failure' },
					{ name: 'Lint', status: 'completed', conclusion: 'failure' },
				],
			});
		if (/label%3Abug/.test(url))
			return json({ total_count: 2, items: [{ labels: [{ name: 'bug' }, { name: 'area:be' }] }, { labels: [] }] });
		if (/is%3Amerged/.test(url))
			return json({ total_count: 1, items: [{ number: 9, title: 't', html_url: 'u', closed_at: 'c' }] });
		return json([{ number: 1, title: 'x', html_url: 'u', state: 'open', created_at: 'z', pull_request: {} }]);
	};
	const out = await jarvis.github(fetch, 'token', { now: NOW.getTime() });
	assert.deepEqual(
		out.ci.map((run) => [run.name, run.conclusion]),
		[
			['CI', 'success'],
			['Lint', 'failure'],
		]
	);
	assert.equal(out.ci[0].sha, 'abcdef1');
	assert.deepEqual(out.bugAreas, [
		{ label: 'be', value: 1 },
		{ label: 'none', value: 1 },
	]);
	assert.equal(out.recent[0].pr, true);
	assert.equal((await jarvis.github(fetch, '', { now: 0 })).ok, false);
});

test('server: CI on main reads a workflow by id when busy main left none of its finished runs in the list (#2287)', async () => {
	const urls = [];
	const fetch = async (url) => {
		urls.push(url);
		if (/actions\/workflows\?/.test(url))
			return json({
				workflows: [
					{ id: 1, name: 'E2E and Visual Tests', state: 'active' },
					{ id: 2, name: 'Lint Code Base', state: 'active' },
					{ id: 3, name: 'CodeQL', state: 'active' },
					{ id: 4, name: 'Studio render', state: 'active' },
					{ id: 5, name: 'Old', state: 'disabled_manually' },
				],
			});
		if (/actions\/workflows\/1\/runs/.test(url))
			return json({
				workflow_runs: [
					{
						workflow_id: 1,
						name: 'E2E and Visual Tests',
						status: 'completed',
						conclusion: 'cancelled',
						created_at: '2026-11-02T10:00:00Z',
					},
					{
						workflow_id: 1,
						name: 'E2E and Visual Tests',
						status: 'completed',
						conclusion: 'failure',
						created_at: '2026-11-02T09:00:00Z',
						html_url: 'u/41410755312',
					},
				],
			});
		if (/actions\/workflows\/4\/runs/.test(url))
			return json({
				workflow_runs: [
					{
						workflow_id: 4,
						name: 'Studio issue_comment  ',
						status: 'completed',
						conclusion: 'skipped',
						created_at: '2026-11-02T11:00:00Z',
					},
					{
						workflow_id: 4,
						name: 'Studio mail render',
						status: 'completed',
						conclusion: 'failure',
						created_at: '2026-11-02T08:00:00Z',
					},
				],
			});
		if (/actions\/workflows\/\d+\/runs/.test(url)) return json({ workflow_runs: [] });
		if (/actions\/runs\?event=pull_request/.test(url)) return json({ workflow_runs: [] });
		if (/actions\/runs/.test(url))
			return json({
				workflow_runs: [
					{
						workflow_id: 4,
						name: 'Studio issue_comment  ',
						status: 'completed',
						conclusion: 'skipped',
						created_at: '2026-11-02T12:05:00Z',
					},
					{ workflow_id: 1, name: 'E2E and Visual Tests', status: 'in_progress', created_at: '2026-11-02T12:04:00Z' },
					{
						workflow_id: 1,
						name: 'E2E and Visual Tests',
						status: 'completed',
						conclusion: 'cancelled',
						created_at: '2026-11-02T12:03:00Z',
					},
					{
						workflow_id: 3,
						name: 'Push on main',
						status: 'completed',
						conclusion: 'success',
						created_at: '2026-11-02T12:02:00Z',
					},
					{
						workflow_id: 2,
						name: 'Lint Code Base',
						status: 'completed',
						conclusion: 'success',
						created_at: '2026-11-02T12:01:00Z',
					},
					{
						workflow_id: 2,
						name: 'Lint Code Base',
						status: 'completed',
						conclusion: 'failure',
						created_at: '2026-11-02T12:00:00Z',
					},
				],
			});
		if (/search/.test(url)) return json({ total_count: 0, items: [] });
		return json([]);
	};
	const out = await jarvis.github(fetch, 'token', { now: NOW.getTime() });
	assert.deepEqual(
		out.ci.map((run) => [run.name, run.conclusion]),
		[
			['CodeQL', 'success'],
			['Lint Code Base', 'success'],
			['E2E and Visual Tests', 'failure'],
			['Studio render', 'failure'],
		]
	);
	assert.equal(out.ci.find((run) => run.name === 'E2E and Visual Tests').url, 'u/41410755312');
	const byId = urls
		.filter((url) => /actions\/workflows\/\d+\/runs/.test(url))
		.map((url) => url.match(/workflows\/(\d+)/)[1]);
	assert.deepEqual(byId, ['1', '4']);
	const week = encodeURIComponent('>=' + new Date(NOW.getTime() - 7 * 86400000).toISOString().slice(0, 10));
	assert.ok(
		urls.every(
			(url) => !/workflows\/\d+\/runs/.test(url) || (/branch=main/.test(url) && url.endsWith('&created=' + week))
		),
		urls.join('\n')
	);
	const lines = core
		.briefing({ products: {}, external: { github: out } })
		.filter((row) => row.key.startsWith('ci:'))
		.map((row) => row.text);
	assert.deepEqual(lines, ['CI "E2E and Visual Tests" on main is failure.', 'CI "Studio render" on main is failure.']);
});

test('server: Scheduler jobs get short names and run-job refuses odd names', async () => {
	const calls = [];
	const fetch = async (url, opts) => {
		calls.push([url, (opts || {}).method]);
		if (/metadata/.test(url)) return json({ access_token: 't' });
		if (/:run$/.test(url)) return json({});
		return json({
			jobs: [
				{
					name: 'projects/p/locations/l/jobs/firebase-schedule-sweepReviews-us-central1',
					schedule: '*/5 * * * *',
					state: 'ENABLED',
					lastAttemptTime: '2026-10-25T05:00:00Z',
					status: { code: 2, message: 'late' },
				},
			],
		});
	};
	const list = await jarvis.jobs(fetch);
	assert.deepEqual(
		list.map((job) => [job.name, job.ok, job.error]),
		[['sweepReviews', false, 'late']]
	);
	const ran = await jarvis.runJob(fetch, 'sweepReviews');
	assert.equal(ran.ran, 'sweepReviews');
	assert.ok(
		calls.some(([url, method]) => /firebase-schedule-sweepReviews-us-central1:run$/.test(url) && method === 'POST')
	);
	await assert.rejects(jarvis.runJob(fetch, '../evil'), /Unknown job/);
});

test('server: GA4 splits the current and prior range', async () => {
	const fetch = async (url, opts) => {
		if (/metadata/.test(url)) return json({ access_token: 't' });
		const body = JSON.parse(opts.body);
		const dim = body.dimensions[0].name;
		if (dim === 'contentGroup')
			return json({
				rows: [
					{
						dimensionValues: [{ value: 'cv' }, { value: 'date_range_0' }],
						metricValues: ['10', '8', '20', '0.5', '61.4'].map((value) => ({ value })),
					},
					{
						dimensionValues: [{ value: 'cv' }, { value: 'date_range_1' }],
						metricValues: ['4', '3', '9', '0.4', '30'].map((value) => ({ value })),
					},
				],
			});
		if (dim === 'date' && body.dimensions[1])
			return json({
				rows: [
					{
						dimensionValues: [{ value: '20261024' }, { value: 'CO' }],
						metricValues: ['3', '2', '3', '1'].map((value) => ({ value })),
					},
				],
			});
		if (dim === 'date')
			return json({
				rows: [{ dimensionValues: [{ value: '20261024' }], metricValues: [{ value: '3' }, { value: '2' }] }],
			});
		if (dim === 'countryId')
			return json({
				rows: [
					{
						dimensionValues: [{ value: 'CO' }, { value: 'Colombia' }, { value: 'date_range_0' }],
						metricValues: ['6', '4', '5', '1'].map((value) => ({ value })),
					},
					{
						dimensionValues: [{ value: 'CO' }, { value: 'Colombia' }, { value: 'date_range_1' }],
						metricValues: ['2', '1', '2', '0'].map((value) => ({ value })),
					},
				],
			});
		return json({ rows: [] });
	};
	const out = await jarvis.ga4(fetch, { days: 7 });
	assert.deepEqual(out.groups[0], {
		group: 'cv',
		sessions: 10,
		users: 8,
		views: 20,
		engagement: 50,
		duration: 61,
		priorSessions: 4,
		priorUsers: 3,
	});
	assert.deepEqual(out.daily, [{ date: '2026-10-24', sessions: 3, users: 2 }]);
	assert.deepEqual(out.countries, [{ label: 'Colombia', value: 6, prior: 2 }]);
	assert.deepEqual(out.countryRows[0], {
		cc: 'CO',
		label: 'Colombia',
		visitors: 6,
		visitorsPrior: 2,
		engaged: 4,
		engagedPrior: 1,
		users: 5,
		usersPrior: 2,
		keyEvents: 1,
		keyEventsPrior: 0,
	});
	assert.equal(out.keyEvents, true);
	assert.deepEqual(await jarvis.ga4Days(fetch, '2026-10-24', '2026-10-24'), { '2026-10-24': { CO: [3, 2, 3, 1] } });
});

test('server: Cloudflare explains a missing analytics permission', async () => {
	const fetch = async () => json({ errors: [{ message: 'not authorized: missing permission' }] });
	const out = await jarvis.cloudflare(
		fetch,
		{ CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ZONE_ID: 'abc' },
		{ days: 7, now: NOW.getTime() }
	);
	assert.deepEqual(out, { ok: false, error: 'The Cloudflare token needs Zone > Analytics > Read.' });
	assert.equal((await jarvis.cloudflare(fetch, {}, { days: 7, now: 0 })).ok, false);
});

test('server: uptime times each page and reports a failure without throwing', async () => {
	const fetch = async (url) => {
		if (/qa-lab/.test(url)) throw new Error('timeout');
		return { ok: true, status: 200, text: async () => '<html>' };
	};
	const out = await jarvis.uptime(fetch, { now: NOW.getTime(), tls: async () => 40 });
	assert.equal(out.pages.length, jarvis.PAGES.length + jarvis.PROXY_PAGES.length);
	assert.equal(out.pages.find((page) => page.product === 'lab').ok, false);
	assert.equal(out.tlsDaysLeft, 40);
});

test('server: the Gemini briefing sends the snapshot and returns its text', async () => {
	let sent = null;
	const fetch = async (url, opts) => {
		sent = { url, body: JSON.parse(opts.body) };
		return json({ candidates: [{ content: { parts: [{ text: 'All quiet. Next: nothing.' }] } }] });
	};
	const out = await jarvis.brief(fetch, { GEMINI_API_KEY: 'k' }, { range: '7', products: { cv: { kpis: [] } } });
	assert.equal(out.text, 'All quiet. Next: nothing.');
	assert.match(sent.url, /gemini-flash-latest:generateContent$/);
	assert.match(sent.body.contents[0].parts[0].text, /"range":"7"/);
	await assert.rejects(jarvis.ask(fetch, { GEMINI_API_KEY: 'k' }, '  ', {}), /Ask a question/);
	await assert.rejects(jarvis.brief(fetch, {}, {}), /GEMINI_API_KEY/);
});

test("server: the briefing mail lists each product's top numbers", () => {
	const mail = jarvis.briefingMail(
		{ range: 'Last 7 days', products: { cv: { name: 'CV', kpis: [{ label: 'Visits', value: 4, delta: '+33%' }] } } },
		'Body'
	);
	assert.equal(mail.subject, 'Jarvis briefing: Last 7 days');
	assert.deepEqual(mail.rows, [{ label: 'CV', value: 'Visits 4 (+33%)' }]);
	assert.equal(jarvis.rangeDays('9999'), 30);
});

test('admin mounts Jarvis in the stats pane and the endpoint stays owner-only', () => {
	const html = fs.readFileSync(path.join(__dirname, '../../admin.html'), 'utf8');
	assert.match(html, /<div id="stats-pane" class="hidden"><div id="jarvis-host"><\/div><\/div>/);
	assert.match(html, /import \{ mountJarvis \} from "\.\/js\/admin-jarvis\.js/);
	assert.match(html, /js\/admin-jarvis-core\.js/);
	assert.doesNotMatch(html, /renderStatisticsGraph/);
	const index = fs.readFileSync(path.join(__dirname, '../../functions/index.js'), 'utf8');
	const block = index.slice(index.indexOf('exports.jarvis ='));
	assert.match(block, /verifyOperator/);
	assert.match(block, /Access-Control-Allow-Headers['"], ['"]Content-Type, Authorization, If-None-Match['"]/);
	assert.match(block, /Access-Control-Expose-Headers['"], ['"]ETag['"]/);
});

// --- #1299: goals, thresholds, daily briefing, watch ------------------------------------------------------------

// Applies where, orderBy, limit and select (dotted paths too) to data.rows the way Firestore does; doc().set merges.
function fakeDb(data) {
	const writes = [];
	const selects = {};
	const ms = (v) =>
		v && typeof v.toDate === 'function'
			? v.toDate().getTime()
			: v instanceof Date
				? v.getTime()
				: typeof v === 'string' && /^\d{4}-/.test(v)
					? Date.parse(v)
					: v;
	const pass = (row, [field, op, value]) => {
		const a = ms(row[field]),
			b = ms(value);
		if (a === undefined) return false;
		return op === '>=' ? a >= b : op === '>' ? a > b : op === '<' ? a < b : op === '==' ? a === b : true;
	};
	const pick = (row, fields) => {
		if (!fields) return row;
		const out = {};
		fields.forEach((f) => {
			const [head, ...rest] = f.split('.');
			if (!(head in row)) return;
			if (!rest.length) {
				out[head] = row[head];
				return;
			}
			const inner = row[head];
			if (inner && typeof inner === 'object' && rest[0] in inner)
				out[head] = Object.assign(out[head] || {}, { [rest[0]]: inner[rest[0]] });
		});
		return out;
	};
	const merge = (a, b) => {
		const out = Object.assign({}, a);
		Object.keys(b).forEach((k) => {
			out[k] =
				b[k] &&
				typeof b[k] === 'object' &&
				!Array.isArray(b[k]) &&
				!(b[k] instanceof Date) &&
				a &&
				a[k] &&
				typeof a[k] === 'object'
					? merge(a[k], b[k])
					: b[k];
		});
		return out;
	};
	const query = (name, filters, fields, order, cap) => ({
		where: (field, op, value) => query(name, filters.concat([[field, op, value]]), fields, order, cap),
		orderBy: (field, dir) => query(name, filters, fields, [field, dir], cap),
		limit: (n) => query(name, filters, fields, order, n),
		select: (...picked) => {
			selects[name] = picked;
			return query(name, filters, picked, order, cap);
		},
		count: () => ({
			get: async () => ({
				data: () => ({
					count:
						(data.counts || {})[
							name +
								JSON.stringify(
									filters.map(
										(f) =>
											f[0] +
											f[1] +
											(f[2] instanceof Date ? 'date' : typeof f[2] === 'string' && /^\d{4}-/.test(f[2]) ? 'iso' : f[2])
									)
								)
						] ?? 0,
				}),
			}),
		}),
		aggregate: () => ({ get: async () => ({ data: () => ({ usd: data.usd || 0 }) }) }),
		get: async () => {
			let rows = ((data.rows || {})[name] || [])
				.map((row, i) => Object.assign({ __id: row.id || name + i }, row))
				.filter((row) => filters.every((f) => pass(row, f)));
			if (order)
				rows = rows
					.filter((row) => row[order[0]] !== undefined)
					.sort((x, y) => (ms(x[order[0]]) - ms(y[order[0]])) * (order[1] === 'desc' ? -1 : 1));
			if (cap) rows = rows.slice(0, cap);
			return {
				docs: rows.map((row) => {
					const { __id, ...rest } = row;
					return { id: __id, data: () => pick(rest, fields) };
				}),
			};
		},
		doc: (id) => ({
			get: async () => ({
				exists: !!(data.docs || {})[name + '/' + id],
				data: () => (data.docs || {})[name + '/' + id],
			}),
			set: async (value, opts) => {
				const path = name + '/' + id;
				writes.push({ path, value });
				data.docs = data.docs || {};
				data.docs[path] = opts && opts.merge ? merge(data.docs[path] || {}, value) : value;
			},
		}),
	});
	return { collection: (name) => query(name, []), writes, selects };
}

test('thresholds clamp to their range and drive the briefing', () => {
	assert.equal(core.thresholds({ pendingRatings: 200, uptimeMs: 5, bogus: 1 }).pendingRatings, 200);
	assert.equal(core.thresholds({ uptimeMs: 5 }).uptimeMs, 3000);
	const inbox = { totals: { unanswered: 1, pending: 147 } };
	const loud = core.briefing({ products: { inbox } });
	assert.ok(loud.some((row) => row.text === '1 message in range still has no answer.'));
	assert.ok(loud.some((row) => row.text === '147 ratings wait for approval.'));
	const quiet = core.briefing({ products: { inbox }, thresholds: { pendingRatings: 200, unanswered: 2 } });
	assert.equal(quiet.length, 0);
});

test('a cancelled CI run is not an alert and does not count against readiness', () => {
	const external = {
		github: {
			ok: true,
			ci: [
				{ name: 'E2E', conclusion: 'cancelled' },
				{ name: 'Lint', conclusion: 'success' },
			],
			merged: { total: 0 },
		},
	};
	assert.equal(core.briefing({ external }).filter((row) => row.level === 'alert').length, 0);
	assert.equal(core.readiness(external), 100);
});

test('the failure line names the cause label', () => {
	const items = core.briefing({
		external: {
			health: {
				jobs: [],
				failures: { total: 49, causes: [{ label: "The site's bot protection refused the review", value: 20 }] },
				reruns: { held: 11 },
			},
		},
	});
	assert.ok(
		items.some(
			(row) =>
				row.text === "49 URL review runs failed in range; top cause: The site's bot protection refused the review."
		)
	);
	assert.ok(items.some((row) => row.text === '11 re-runs are held on the desk.'));
	assert.equal(jarvis.causeLabel({ cause: { id: 'tls', label: 'TLS failed' } }), 'TLS failed');
	assert.equal(jarvis.causeLabel({ cause: 'timeout' }), 'timeout');
	assert.equal(jarvis.causeLabel({ kind: 'failed' }), 'failed');
});

test('goals: only known metrics survive, and pace reads against the Bogota week', () => {
	const goals = core.cleanGoals([
		{ product: 'cv', metric: 'visits', period: 'week', target: '300' },
		{ product: 'cv', metric: 'nope', period: 'week', target: 5 },
		{ product: 'review', metric: 'usd', period: 'month', target: 0 },
	]);
	assert.deepEqual(goals, [{ product: 'cv', metric: 'visits', period: 'week', target: 300 }]);
	const wednesdayNoon = new Date('2026-10-21T17:00:00Z');
	const w = core.periodWindow('week', wednesdayNoon);
	assert.equal(w.start.toISOString(), '2026-10-19T05:00:00.000Z');
	const g = core.goalProgress(goals[0], 50, wednesdayNoon);
	assert.equal(g.label, 'CV visits this week');
	assert.equal(g.elapsed, 36);
	assert.equal(g.status, 'far-behind');
	assert.equal(core.goalProgress(goals[0], 120, wednesdayNoon).status, 'on-track');
	assert.equal(core.goalProgress(goals[0], 300, wednesdayNoon).status, 'done');
	const items = core.briefing({ goals: [g, core.goalProgress(goals[0], 300, wednesdayNoon)] });
	assert.equal(items[0].level, 'warn');
	assert.match(items[0].text, /^Goal behind: CV visits this week is at 50 of 300/);
	assert.ok(items.some((row) => row.level === 'good' && /^Goal met/.test(row.text)));
});

test('server: Scheduler treats a job that never ran as fine', async () => {
	const fetch = async (url) =>
		/metadata/.test(url)
			? json({ access_token: 't' })
			: json({
					jobs: [
						{ name: 'x/firebase-schedule-emailMonthlyReviewReport-us-central1', status: { code: -1 } },
						{
							name: 'x/firebase-schedule-sweepReviews-us-central1',
							lastAttemptTime: '2026-10-25T05:00:00Z',
							status: { code: 13, message: '' },
						},
					],
				});
	const list = await jarvis.jobs(fetch);
	assert.deepEqual(
		list.map((job) => [job.name, job.ok, job.error, job.note]),
		[
			['emailMonthlyReviewReport', true, '', 'not run yet'],
			['sweepReviews', false, 'code 13', ''],
		]
	);
});

test('server: GitHub skips cancelled runs, Cloudflare prefers the analytics token', async () => {
	const gh = await jarvis.github(
		async (url) =>
			/actions\/runs/.test(url)
				? json({
						workflow_runs: [
							{ name: 'E2E', status: 'completed', conclusion: 'cancelled' },
							{ name: 'E2E', status: 'completed', conclusion: 'success' },
						],
					})
				: /search/.test(url)
					? json({ total_count: 0, items: [] })
					: json([]),
		't',
		{ now: NOW.getTime() }
	);
	assert.deepEqual(
		gh.ci.map((run) => run.conclusion),
		['success']
	);
	let auth = '';
	await jarvis.cloudflare(
		async (url, opts) => {
			auth = opts.headers.Authorization;
			return json({ data: { viewer: { zones: [{ httpRequests1dGroups: [] }] } } });
		},
		{ CLOUDFLARE_API_TOKEN: 'dns', CLOUDFLARE_ANALYTICS_TOKEN: 'analytics', CLOUDFLARE_ZONE_ID: 'abc' },
		{ days: 7, now: NOW.getTime() }
	);
	assert.equal(auth, 'Bearer analytics');
});

test('server: settings are cleaned on save and read back with defaults', async () => {
	const db = fakeDb({});
	const empty = await jarvis.readSettings(db);
	assert.deepEqual(empty.mail, jarvis.MAIL_DEFAULTS);
	assert.equal(empty.thresholds.tlsDays, 21);
	const saved = await jarvis.saveSettings(
		db,
		{
			goals: [{ product: 'review', metric: 'paid', period: 'week', target: 10 }, { product: 'x' }],
			thresholds: { tlsDays: 30, uptimeMs: 'abc' },
			mail: { daily: false, gemini: 'yes' },
		},
		'kaanmuar@gmail.com'
	);
	assert.equal(saved.goals.length, 1);
	assert.equal(saved.thresholds.tlsDays, 30);
	assert.equal(saved.thresholds.uptimeMs, 3000);
	assert.deepEqual(saved.mail, Object.assign({}, jarvis.MAIL_DEFAULTS, { daily: false }));
	assert.equal(jarvis.normalizeSettings(db.writes[0].value).mail.daily, false);
	assert.equal(db.writes[0].path, 'jarvis_settings/main');
	assert.equal(db.writes[0].value.by, 'kaanmuar@gmail.com');
});

test('section layout: saved order first, new panels at their default place, gone ids ignored, hidden apart (#2809)', () => {
	assert.deepEqual(core.applyLayout(['a', 'b', 'c'], null), {
		all: ['a', 'b', 'c'],
		order: ['a', 'b', 'c'],
		hidden: [],
	});
	assert.deepEqual(core.applyLayout(['a', 'b', 'c', 'd'], { order: ['c', 'gone', 'a'], hidden: ['d', 'gone'] }), {
		all: ['c', 'd', 'a', 'b'],
		order: ['c', 'a', 'b'],
		hidden: ['d'],
	});
	assert.deepEqual(core.applyLayout(['new', 'a', 'b'], { order: ['b', 'a'] }).order, ['new', 'b', 'a']);
	assert.deepEqual(core.applyLayout(['a', 'a', 'b'], { order: ['b', 5, 'bad id!'] }).all, ['a', 'b']);
	assert.deepEqual(core.layoutMove(['a', 'b', 'c', 'd'], ['b'], 'c', -1), ['c', 'a', 'b', 'd']);
	assert.deepEqual(core.layoutMove(['a', 'b', 'c', 'd'], ['c'], 'b', 1), ['a', 'c', 'd', 'b']);
	assert.deepEqual(core.layoutMove(['a', 'b'], [], 'a', -1), ['a', 'b']);
	assert.deepEqual(core.layoutMove(['a', 'b'], [], 'zz', 1), ['a', 'b']);
	const kept = core.keepLayout({ order: ['x', 'a', 'y', 'b'], hidden: ['y', 'a'] }, ['b', 'a'], ['b'], ['a', 'b']);
	assert.deepEqual(kept, { order: ['x', 'b', 'a', 'y'], hidden: ['y', 'b'] });
	assert.equal(core.panelSlug('Failing runs · 3'), 'failing-runs');
	assert.equal(core.panelSlug('Open bugs by area (12)'), 'open-bugs-by-area');
	assert.equal(core.panelSlug('Google Maps: local businesses'), 'google-maps-local-businesses');
	assert.equal(core.panelSlug('· ·'), 'panel');
});

test('panel size multipliers are cleaned and kept with stretch (#3611)', () => {
	assert.deepEqual(core.clampSize({ h: 1.555, w: 0.2 }), { h: 1.56, w: 0.5 });
	assert.deepEqual(core.clampSize({ h: 9, w: 'x' }), { h: 3, w: 1 });
	assert.deepEqual(core.cleanSize({ 'geo-map': { h: 1.5, w: 1 }, a: { h: 1, w: 1 }, 'bad id!': { h: 2, w: 1 } }), {
		'geo-map': { h: 1.5, w: 1 },
	});
	assert.equal(core.cleanSize({ a: { h: 1, w: 1 } }), undefined);
	assert.equal(core.sizeSpan(1.4, false), 2);
	assert.equal(core.sizeSpan(1.9, false), 2);
	assert.equal(core.sizeSpan(1, true), 2);
	assert.deepEqual(core.stepSize({ h: 1, w: 1 }, 'n', true), { h: 1.15, w: 1 });
	assert.deepEqual(core.stepSize({ h: 1, w: 1 }, 'e', false), { h: 1, w: 0.85 });
	assert.deepEqual(
		core.cleanLayout({
			geo: {
				order: ['geo-map'],
				size: { 'geo-map': { h: 1.25, w: 1.5 }, 'bad id!': { h: 4 } },
				stretch: { 'geo-map': 2, bad: 9 },
			},
		}),
		{ geo: { order: ['geo-map'], hidden: [], size: { 'geo-map': { h: 1.25, w: 1.5 } }, stretch: { 'geo-map': 2 } } }
	);
	const kept = core.keepLayout(
		{
			order: ['geo-map', 'web-x'],
			hidden: [],
			size: { 'geo-map': { h: 1.4, w: 1 }, 'web-x': { h: 2, w: 1 } },
			stretch: { 'geo-map': 3, 'web-x': 2 },
		},
		['geo-map'],
		[],
		['geo-map']
	);
	assert.deepEqual(kept.size, { 'geo-map': { h: 1.4, w: 1 } });
	assert.deepEqual(kept.stretch, { 'geo-map': 3 });
	assert.ok(kept.order.includes('web-x'));
});

test('chart prefs and layout stretch are cleaned (#3569)', () => {
	assert.deepEqual(core.cleanCharts({ grid: 'nope', fill: false, height: 'x' }), {
		grid: 'micro',
		fill: false,
		height: 'm',
	});
	assert.deepEqual(core.cleanCharts({ grid: 'off', height: 'l' }), { grid: 'off', fill: true, height: 'l' });
	assert.deepEqual(
		core.cleanLayout({ github: { order: ['github-ci'], hidden: [], stretch: { 'github-ci': 2, bad: 9, x: 'y' } } }),
		{ github: { order: ['github-ci'], hidden: [], stretch: { 'github-ci': 2 } } }
	);
	const kept = core.keepLayout(
		{ order: ['a', 'b'], hidden: ['c'], stretch: { a: 3, c: 2, gone: 1 } },
		['a', 'b'],
		['c'],
		['a', 'b']
	);
	assert.deepEqual(kept.stretch, { a: 3 });
});

test('server: the layout is cleaned, saved one tab at a time, kept by a settings save and read back in the settings (#2809)', async () => {
	assert.deepEqual(
		core.cleanLayout({
			review: { order: ['review-funnel', 'review-funnel', 7, '<b>', 'x'.repeat(81)], hidden: ['review-heat'] },
			nope: { order: ['a'] },
			cv: { order: [] },
			hub: 'x',
		}),
		{ review: { order: ['review-funnel'], hidden: ['review-heat'] } }
	);
	assert.equal(
		core.cleanLayout({ review: { order: Array.from({ length: 300 }, (_, i) => 'p' + i) } }).review.order.length,
		200
	);
	assert.deepEqual(core.cleanLayout([]), {});
	const db = fakeDb({
		docs: { 'jarvis_settings/main': { goals: [], mail: { daily: false }, updatedAt: '2026-11-01T00:00:00.000Z' } },
	});
	const one = await jarvis.saveLayout(
		db,
		{ review: { order: ['review-heat', 'review-funnel'], hidden: ['review-alerts'] }, bogus: { order: ['a'] } },
		'carlos'
	);
	assert.deepEqual(one.layout, { review: { order: ['review-heat', 'review-funnel'], hidden: ['review-alerts'] } });
	assert.equal(one.updatedAt, '2026-11-01T00:00:00.000Z');
	await jarvis.saveLayout(db, { systems: { order: ['systems-ci'], hidden: [] } }, 'carlos');
	const both = await jarvis.saveLayout(db, { review: null }, 'carlos');
	assert.deepEqual(both.layout, { systems: { order: ['systems-ci'], hidden: [] } });
	await assert.rejects(jarvis.saveLayout(db, { nope: {} }, 'carlos'), /No Jarvis tab/);
	const saved = await jarvis.saveSettings(db, { mail: { daily: true } }, 'carlos');
	assert.deepEqual(saved.layout, { systems: { order: ['systems-ci'], hidden: [] } });
	assert.deepEqual((await jarvis.readSettings(db)).layout, { systems: { order: ['systems-ci'], hidden: [] } });
	assert.deepEqual((await jarvis.saveSettings(db, { layout: {} }, 'carlos')).layout, {});
});

test("server: goal values come from count aggregations, and review goals count only people's runs (#3194)", async () => {
	const db = fakeDb({
		counts: {
			'site_events["site==cv","kind==visit","createdAt>=date","createdAt<date"]': 120,
			'url_review_opens["createdAt>=date","createdAt<date"]': 561,
		},
		rows: {
			url_reviews: [
				{ createdAt: '2026-10-20T10:00:00.000Z', email: 'ana@shop.co', status: 'complete', paid: true, priceUsd: 19 },
				{ createdAt: '2026-10-21T10:00:00.000Z', email: 'leo@real.co', status: 'complete' },
				{ createdAt: '2026-10-21T11:00:00.000Z', email: '', source: 'sweep', status: 'complete' },
				{
					createdAt: '2026-10-22T10:00:00.000Z',
					email: 'kaanmuar@gmail.com',
					source: 'jarvis',
					status: 'complete',
					paid: true,
					free: true,
					priceUsd: 0,
				},
				{
					createdAt: '2026-10-22T11:00:00.000Z',
					email: 'b@real.co',
					test: true,
					status: 'complete',
					paid: true,
					priceUsd: 9,
				},
				{
					createdAt: '2026-10-23T10:00:00.000Z',
					email: 'ana@shop.co',
					status: 'paid-report',
					paid: true,
					priceUsd: 15.2,
				},
				{ createdAt: '2026-10-27T10:00:00.000Z', email: 'zoe@real.co', status: 'complete' },
			],
		},
	});
	const start = new Date('2026-10-19T05:00:00Z');
	const end = new Date('2026-10-26T05:00:00Z');
	assert.equal(await jarvis.goalValue(db, { product: 'cv', metric: 'visits' }, start, end), 120);
	assert.equal(await jarvis.goalValue(db, { product: 'review', metric: 'reviews' }, start, end), 2);
	assert.equal(await jarvis.goalValue(db, { product: 'review', metric: 'paid' }, start, end), 2);
	assert.equal(await jarvis.goalValue(db, { product: 'review', metric: 'opens' }, start, end), 561);
	assert.equal(await jarvis.goalValue(db, { product: 'review', metric: 'usd' }, start, end), 34.2);
	const rows = await jarvis.goals(
		db,
		{ goals: [{ product: 'cv', metric: 'visits', period: 'week', target: 300 }] },
		{ now: Date.parse('2026-10-21T17:00:00Z') }
	);
	assert.deepEqual([rows[0].value, rows[0].status], [120, 'on-track']);
});

test('server: the daily briefing reads the last 24 hours, drops test emails and builds the mail', async () => {
	const now = Date.parse('2026-10-25T12:40:00Z');
	const ts = (h) => ({ toDate: () => new Date(now - h * 3600000) });
	const db = fakeDb({
		rows: {
			site_events: [
				{ site: 'cv', kind: 'visit', createdAt: ts(2) },
				{ site: 'cv', kind: 'visit', createdAt: ts(3) },
				{ site: 'cv', kind: 'visit', createdAt: ts(30) },
			],
			url_review_opens: [{ createdAt: ts(1) }],
			url_reviews: [
				{
					createdAt: new Date(now - 3600000).toISOString(),
					email: 'ana@shop.co',
					paid: true,
					priceUsd: 9,
					status: 'complete',
				},
			],
			messages: [
				{ email: 'a@real.co', createdAt: ts(2) },
				{ email: 'pw-bot@example.com', createdAt: ts(2) },
			],
			ratings: [{ id: 'r1', email: 'b@real.co', createdAt: ts(5), rating: 5, status: 'pending' }],
		},
	});
	const { products } = await jarvis.dailyProducts(db, { now });
	assert.equal(products.cv.totals.visits, 2);
	assert.equal(products.cv.kpis[0].prior, 1);
	assert.equal(products.inbox.totals.messages, 1);
	assert.equal(products.review.totals.usd, 9);
	const items = core.briefing({ products });
	const mail = jarvis.dailyMail({
		products,
		items,
		goalRows: [core.goalProgress({ product: 'cv', metric: 'visits', period: 'day', target: 4 }, 2, new Date(now))],
		aiText: 'Quiet day. Next: answer the inbox.',
		dateLabel: 'Sun, Oct 25',
	});
	assert.match(mail.subject, /^Jarvis daily briefing, Sun, Oct 25: 2 warnings$/);
	assert.ok(mail.rows.some((row) => row.label === 'CV' && /^Visits 2 \(\+100%\)/.test(row.value)));
	assert.ok(mail.rows.some((row) => row.label === 'Goal' && /CV visits today: 2 of 4/.test(row.value)));
	assert.match(mail.body, /^Quiet day\. Next: answer the inbox\.\n\nWARN {2}1 message/);
});

test('server: the snapshot reads only the summary fields of a review, not its report (#1579)', async () => {
	const now = Date.parse('2026-10-25T12:40:00Z');
	const iso = new Date(now - 3600000).toISOString();
	const db = fakeDb({
		rows: {
			url_reviews: [
				{
					createdAt: iso,
					email: 'ana@shop.co',
					paid: true,
					test: false,
					priceUsd: 19,
					status: 'complete',
					score: 80,
					requestedUrl: 'https://shop.example/',
					frameworks: ['WordPress'],
					query: 'utm_source=tiktok',
					report: 'x'.repeat(300000),
				},
				{
					createdAt: iso,
					email: '',
					source: 'sweep',
					sweep: { host: 'big.example' },
					status: 'complete',
					score: 30,
					requestedUrl: 'https://big.example/',
				},
			],
		},
	});
	const { products } = await jarvis.dailyProducts(db, { now, days: 7 });
	assert.ok(db.selects.url_reviews && !db.selects.url_reviews.includes('report'));
	assert.deepEqual(
		[
			products.review.totals.usd,
			products.review.totals.complete,
			products.review.totals.avgScore,
			products.review.totals.ours,
		],
		[19, 1, 80, 1]
	);
	assert.ok(db.selects.url_reviews.includes('source') && db.selects.url_reviews.includes('email'));
	assert.deepEqual(products.review.lists.hosts[0].label, 'shop.example');
	assert.match(products.review.lists.reviewSources[0].label, /^tiktok/);
});

test('server: the app snapshot widens the window to the range it asks for', async () => {
	const now = Date.parse('2026-10-25T12:40:00Z');
	const ts = (h) => ({ toDate: () => new Date(now - h * 3600000) });
	const db = fakeDb({
		rows: {
			site_events: [
				{ site: 'cv', kind: 'visit', createdAt: ts(2) },
				{ site: 'cv', kind: 'visit', createdAt: ts(30) },
				{ site: 'cv', kind: 'visit', createdAt: ts(200) },
			],
		},
	});
	const { window, products } = await jarvis.dailyProducts(db, { now, days: 7 });
	assert.equal(window.days, 7);
	assert.equal(products.cv.totals.visits, 2);
	assert.equal(products.cv.kpis[0].prior, 1);
});

test("server: Ask from the app gets the page's compact snapshot", () => {
	const snap = {
		products: {
			cv: {
				kpis: [{ label: 'Visits', value: 4, prior: 2, delta: '+100%' }],
				lists: { sources: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ label: 's' + n, value: n })) },
			},
		},
		briefing: [{ level: 'warn', text: '1 message waits.' }],
		external: { money: { ok: true, revenue: { usd: 9 } }, safety: { ok: false, error: 'x' } },
	};
	const out = jarvis.askSnapshot(snap, 7);
	assert.equal(out.range, 'last 7 days');
	assert.deepEqual(out.products.cv.kpis, [{ label: 'Visits', value: 4, delta: '+100%' }]);
	assert.equal(out.products.cv.name, 'CV');
	assert.equal(out.products.cv.top.sources.length, 5);
	assert.deepEqual(out.briefing, ['[warn] 1 message waits.']);
	assert.equal(out.external.money.revenue.usd, 9);
	assert.equal(out.external.safety, null);
	assert.equal(out.external.outreach, null);
});

test("server: the app snapshot carries outreach visits and Ask gets the page's outreach block", async () => {
	const now = Date.parse('2026-10-25T12:40:00Z');
	const ts = (h) => ({ toDate: () => new Date(now - h * 3600000) });
	const db = fakeDb({
		rows: {
			site_events: [
				{ site: 'review', kind: 'visit', query: '?utm_source=outreach&utm_campaign=unis', createdAt: ts(2) },
				{ site: 'review', kind: 'visit', query: '?utm_source=Outreach&utm_campaign=unis', createdAt: ts(3) },
				{ site: 'review', kind: 'visit', query: '?utm_source=outreach', createdAt: ts(4) },
				{ site: 'review', kind: 'visit', query: '?utm_source=outreach&utm_campaign=old', createdAt: ts(200) },
				{ site: 'cv', kind: 'visit', query: '?utm_source=linkedin', createdAt: ts(2) },
			],
		},
	});
	const { outreachVisits } = await jarvis.dailyProducts(db, { now, days: 7 });
	assert.deepEqual(outreachVisits, {
		total: 3,
		campaigns: [
			{ label: 'unis', value: 2 },
			{ label: 'no campaign', value: 1 },
		],
	});
	const outreach = {
		ok: true,
		pipeline: {
			ok: true,
			queued: 40,
			swept: 12,
			reviews: 9,
			thisWeek: 5,
			withLiveReport: 3,
			bySegment: [{ label: 'university', value: 30 }],
			daily: [],
		},
		instantly: {
			ok: true,
			status: [{ label: 'active', value: 1 }],
			sent: 80,
			rates: { open: 40, reply: 5, positive: 2, bounce: 1 },
			replies: 4,
			interested: 2,
			meetings: 1,
			accounts: [
				{ email: 'a@x.co', score: 92 },
				{ email: 'b@x.co', score: null },
			],
		},
		plan: { ok: false },
	};
	const out = jarvis.askSnapshot({ external: { outreach }, outreachVisits }, 7).external.outreach;
	assert.deepEqual(out.pipeline, {
		queued: 40,
		swept: 12,
		reviews: 9,
		thisWeek: 5,
		withLiveReport: 3,
		bySegment: [{ label: 'university', value: 30 }],
	});
	assert.deepEqual(out.instantly.warmup, [92, null]);
	assert.equal(out.plan, null);
	assert.equal(out.visits, 3);
});

test('server: the watch mails alerts only, once a day per issue', async () => {
	const external = {
		uptime: {
			ok: true,
			pages: [
				{ product: 'cv', name: 'CV', ok: false, status: 503 },
				{ product: 'lab', name: 'QA Lab', ok: true, ms: 9000 },
			],
			tlsDaysLeft: 50,
		},
	};
	const items = jarvis.watchItems(external, {});
	assert.deepEqual(
		items.map((row) => row.key),
		['uptime:cv']
	);
	const now = Date.parse('2026-10-25T15:00:00Z');
	const db = fakeDb({ docs: { 'jarvis_watch/2026-10-25': { sent: { 'uptime:cv': '2026-10-25T13:00:00Z' } } } });
	assert.equal((await jarvis.unsentToday(db, items, { now })).fresh.length, 0);
	assert.equal((await jarvis.unsentToday(fakeDb({}), items, { now })).fresh.length, 1);
});

test("server: Jarvis rules in functions are a byte copy of the admin page's", () => {
	const a = fs.readFileSync(path.join(__dirname, '../../js/admin-jarvis-core.js'), 'utf8');
	const b = fs.readFileSync(path.join(__dirname, '../../functions/jarvis-core.js'), 'utf8');
	assert.equal(a, b);
	assert.equal(core.isTestEmail('pw-bot@example.com'), true);
	assert.equal(core.isTestEmail('carlos@gmail.com'), false);
	const ops = require('../../functions/ops-schedule.js');
	assert.equal(ops.cron('jarvisDailyBriefing'), '40 7 * * *');
	assert.equal(ops.cron('jarvisWatch'), '5 * * * *');
	const index = fs.readFileSync(path.join(__dirname, '../../functions/index.js'), 'utf8');
	assert.match(index, /exports\.jarvisDailyBriefing = scheduled\(/);
	assert.match(index, /exports\.jarvisWatch = scheduled\(/);
	['settings', 'settings-save', 'goals', 'daily-now'].forEach((op) =>
		assert.match(index, new RegExp('op === [\'"]' + op + '[\'"]'))
	);
});

test('jarvisExternal has a loader for every op the snapshot, briefing and watch ask it for (#1837)', () => {
	const index = fs.readFileSync(path.join(__dirname, '../../functions/index.js'), 'utf8');
	const start = index.indexOf('async function jarvisExternal');
	const loaders = index.slice(start, index.indexOf('const out = {}', start));
	const known = new Set(
		[...loaders.matchAll(/^\s+"?([\w-]+)"?: \(\) =>/gm)].map((m) => m[1]).concat(Object.keys(sources.SOURCES))
	);
	const asked = [...index.matchAll(/jarvisExternal\(\[([^\]]+)\]/g)]
		.concat([...index.matchAll(/const JARVIS_(?:SNAPSHOT_)?OPS = \[([^\]]+)\]/g)])
		.flatMap((m) => m[1].match(/['\"][\w-]+['\"]/g).map((s) => s.slice(1, -1)));
	assert.ok(asked.includes('cloudflare'));
	assert.deepEqual(
		asked.filter((op) => !known.has(op)),
		[]
	);
});

const sources = require('../../functions/jarvis-sources.js');

test('money: sales, credit runs, refunds and test rows each land in the right place', () => {
	const start = daysAgo(7).getTime();
	const priorStart = daysAgo(14).getTime();
	const at = (n) => daysAgo(n).toISOString();
	const out = sources.moneyRows(
		[
			{ id: 'a', createdAt: at(1), paid: true, priceUsd: 9, provider: 'paypal' },
			{ id: 'b', createdAt: at(2), paid: true, priceUsd: 19, provider: 'paypal', status: 'refunded' },
			{ id: 'c', createdAt: at(2), paid: true },
			{ id: 'd', createdAt: at(3), paid: true, priceUsd: 9, requestedEmail: 'qa@example.com', test: true },
			{ id: 'e', createdAt: at(10), paid: true, priceUsd: 9, provider: 'paypal' },
		],
		{ start, priorStart }
	);
	assert.deepEqual(out.revenue, { usd: 28, count: 2, avgUsd: 14, paidRuns: 1 });
	assert.deepEqual(out.prior, { usd: 9, count: 1, paidRuns: 0 });
	assert.equal(out.refundsUsd, 19);
	assert.deepEqual(out.byProvider, [{ label: 'paypal', value: 28 }]);
});

test('money: a refused Transaction search still sums fees from confirmed PayPal payments', async () => {
	const calls = [];
	const fetch = async (url) => {
		calls.push(url);
		if (/disputes/.test(url)) return json({ items: [{ status: 'RESOLVED' }, { status: 'OPEN' }] });
		if (/reporting\/transactions/.test(url))
			return json({ name: 'NOT_AUTHORIZED', message: 'Authorization failed due to insufficient permissions.' }, 403);
		if (/captures\/CAP123456789012345/.test(url))
			return json({
				seller_receivable_breakdown: {
					gross_amount: { currency_code: 'USD', value: '16.15' },
					paypal_fee: { currency_code: 'USD', value: '0.82' },
					net_amount: { currency_code: 'USD', value: '15.33' },
				},
			});
		if (/orders\/ORD123456789012345/.test(url))
			return json({
				purchase_units: [
					{
						payments: {
							captures: [
								{
									seller_receivable_breakdown: {
										gross_amount: { currency_code: 'USD', value: '9.00' },
										paypal_fee: { currency_code: 'USD', value: '0.61' },
										net_amount: { currency_code: 'USD', value: '8.39' },
									},
								},
							],
						},
					},
				],
			});
		throw new Error('unexpected ' + url);
	};
	const rows = [
		{ id: 'a', createdAt: daysAgo(1).toISOString(), paid: true, priceUsd: 16.15, captureId: 'CAP123456789012345' },
		{
			id: 'b',
			createdAt: daysAgo(2).toISOString(),
			paid: true,
			priceUsd: 9,
			method: 'paypal',
			sessionId: 'ORD123456789012345',
		},
		{
			id: 'dup',
			createdAt: daysAgo(2).toISOString(),
			paid: true,
			priceUsd: 16.15,
			provider: 'paypal',
			captureId: 'CAP123456789012345',
		},
		{
			id: 'test',
			createdAt: daysAgo(1).toISOString(),
			paid: true,
			priceUsd: 9,
			provider: 'paypal',
			captureId: 'SANDBOXCAPTURE00001',
			paypalMode: 'sandbox',
		},
		{
			id: 'other',
			createdAt: daysAgo(1).toISOString(),
			paid: true,
			priceUsd: 3,
			provider: 'stripe',
			captureId: 'SHOULDNOTFETCH00001',
		},
	];
	const docsOf = (list) => ({ docs: list.map((row) => ({ id: row.id, data: () => row })) });
	let selected = null;
	const db = {
		collection() {
			return {
				where() {
					return this;
				},
				select(...fields) {
					selected = fields;
					return this;
				},
				limit() {
					return this;
				},
				get: async () => docsOf(rows),
			};
		},
	};
	const paypal = { host: 'api-m.paypal.com', token: async () => 'token' };
	const out = await sources.money({
		fetch,
		env: { STRIPE_SECRET_KEY: 'sk_test_x' },
		db,
		now: NOW.getTime(),
		days: 7,
		paypal,
	});
	// A url_reviews document carries the whole report (about 1.3 MB), so a week of them overflows the function (#1740).
	assert.ok(
		selected && selected.includes('captureId') && selected.includes('sessionId') && selected.includes('method')
	);
	assert.equal(out.paypal.disputesOpen, 1);
	assert.deepEqual(out.paypal.transactions, {
		count: 2,
		grossUsd: 25.15,
		feesUsd: 1.43,
		netUsd: 23.72,
		source: 'payments',
	});
	assert.deepEqual(out.needs, []);
	assert.equal(
		calls.some((url) => /SANDBOX|SHOULDNOT/.test(url)),
		false
	);
	const quiet = await sources.money({
		fetch: async (url) =>
			/reporting\/transactions/.test(url) ? json({ name: 'NOT_AUTHORIZED', message: 'no' }, 403) : json({ items: [] }),
		env: {},
		db: {
			collection() {
				return {
					where() {
						return this;
					},
					select() {
						return this;
					},
					limit() {
						return this;
					},
					get: async () => docsOf([]),
				};
			},
		},
		now: NOW.getTime(),
		days: 7,
		paypal,
	});
	assert.deepEqual(quiet.paypal.transactions, { count: 0, grossUsd: 0, feesUsd: 0, netUsd: 0, source: 'payments' });
	assert.deepEqual(quiet.needs, []);
	const blocked = await sources.money({
		fetch: async (url) => {
			if (/reporting\/transactions/.test(url) || /captures\//.test(url))
				return json({ name: 'NOT_AUTHORIZED', message: 'no' }, 403);
			return json({ items: [] });
		},
		env: {},
		db,
		now: NOW.getTime(),
		days: 7,
		paypal,
	});
	assert.equal(blocked.paypal.transactions, null);
	assert.equal(blocked.needs.length, 1);
});

test('money: rows saved before test and provider were recorded are read from the session and capture', () => {
	const start = daysAgo(7).getTime();
	const at = (n) => daysAgo(n).toISOString();
	const out = sources.moneyRows(
		[
			{
				id: 'stripe-test',
				createdAt: at(1),
				paid: true,
				priceUsd: 19,
				status: 'run-credit',
				sessionId: 'cs_test_a1iwBdIduHvq',
			},
			{
				id: 'paypal-sandbox',
				createdAt: at(1),
				paid: true,
				priceUsd: 9,
				paypalMode: 'sandbox',
				captureId: '7AB12345CD678901E',
			},
			{ id: 'stripe-live', createdAt: at(2), paid: true, priceUsd: 15, sessionId: 'cs_live_b2jxCe' },
			{ id: 'paypal-live', createdAt: at(2), paid: true, priceUsd: 9, captureId: '8BC23456DE789012F' },
		],
		{ start, priorStart: daysAgo(14).getTime() }
	);
	assert.deepEqual(out.revenue, { usd: 24, count: 2, avgUsd: 12, paidRuns: 0 });
	assert.deepEqual(out.byProvider, [
		{ label: 'stripe', value: 15 },
		{ label: 'paypal', value: 9 },
	]);
});

test('search console: a disabled API asks to enable it, a 403 without it asks to add the service account', async () => {
	const ctx = (answer) => ({
		now: NOW.getTime(),
		days: 28,
		fetch: async (url) => {
			if (/token\?scopes=/.test(url)) return json({ access_token: 't' });
			if (/service-accounts\/default\/email$/.test(url))
				return json('fn@carlosm-interactive-cv.iam.gserviceaccount.com');
			return answer;
		},
	});
	const disabled = await sources.searchConsole(
		ctx(
			json(
				{
					error: {
						code: 403,
						status: 'PERMISSION_DENIED',
						message: 'Google Search Console API has not been used in project 976558418058 before or it is disabled.',
					},
				},
				403
			)
		)
	);
	assert.match(disabled.error, /API is turned off/);
	assert.match(disabled.need, /searchconsole\.googleapis\.com/);
	const denied = await sources.searchConsole(
		ctx(
			json(
				{
					error: {
						code: 403,
						status: 'PERMISSION_DENIED',
						message: "User does not have sufficient permission for site 'sc-domain:carlosandmunoz.com'.",
					},
				},
				403
			)
		)
	);
	assert.match(denied.need, /Add user .* with Restricted permission/);
});

test('safety: DNS, DMARC, domain and TLS checks read their records and rank alerts first', async () => {
	const answers = {
		'carlosandmunoz.com/TXT': [{ type: 16, data: '"v=spf1 include:sendgrid.net ~all"' }],
		'_dmarc.carlosandmunoz.com/TXT': [{ type: 16, data: 'v=DMARC1; p=none; rua=mailto:x@y.z' }],
		's1._domainkey.carlosandmunoz.com/CNAME': [{ type: 5, data: 's1.sendgrid.net.' }],
		'carlosandmunoz.com/MX': [],
	};
	const fetch = async (url) => {
		if (/dns\.google/.test(url)) {
			const u = new URL(url);
			return json({ Answer: answers[u.searchParams.get('name') + '/' + u.searchParams.get('type')] || [] });
		}
		if (/rdap/.test(url))
			return json({ events: [{ eventAction: 'expiration', eventDate: daysAgo(-10).toISOString() }] });
		throw new Error('unexpected ' + url);
	};
	const out = await sources.safety({
		fetch,
		env: {},
		now: NOW.getTime(),
		thresholds: core.thresholds({}),
		tls: async () => 5,
	});
	const level = (name) => out.checks.find((c) => c.name === name).level;
	assert.equal(level('SPF'), 'good');
	assert.equal(level('DMARC'), 'warn');
	assert.equal(level('DKIM'), 'warn');
	assert.equal(level('MX'), 'alert');
	assert.equal(level('Domain'), 'alert');
	assert.equal(level('TLS'), 'alert');
	assert.equal(level('Web Risk'), 'info');
	assert.equal(out.checks[0].level, 'alert');
	assert.deepEqual(sources.dmarcPolicy('v=DMARC1; p=quarantine; pct=25'), { p: 'quarantine', pct: 25, rua: false });
});

test('brave: our place counts only our own domain, and a failed search does not stop the rest', async () => {
	const fetch = async (url) => {
		if (/q=broken/.test(url)) return json({ message: 'rate limited' }, 429);
		return json({
			web: {
				results: [
					{ url: 'https://rival.example/a' },
					{ url: 'https://notcarlosandmunoz.com.evil.io/' },
					{ url: 'https://www.carlosandmunoz.com/qa' },
				],
			},
		});
	};
	const out = await sources.brave({ fetch, env: { BRAVE_SEARCH_KEY: 'k' } }, ['qa review', 'broken']);
	assert.deepEqual(out.queries[0], {
		query: 'qa review',
		position: 3,
		url: 'https://www.carlosandmunoz.com/qa',
		leader: 'rival.example',
	});
	assert.equal(out.queries[1].position, null);
	assert.ok(out.queries[1].error);
	assert.equal((await sources.brave({ fetch, env: {} }, ['x'])).ok, false);
});

test('brave: past page one it pages to the top 100 once a week per search, and reuses that place in between', async () => {
	const asked = [];
	const page = (offset, ours) =>
		Array.from({ length: 20 }, (_, i) => ({
			url: ours === i ? 'https://carlosandmunoz.com/review' : `https://rival${offset}-${i}.example/`,
		}));
	const fetch = async (url) => {
		const u = new URL(url);
		const offset = Number(u.searchParams.get('offset'));
		asked.push(u.searchParams.get('q') + '@' + offset);
		if (u.searchParams.get('q') === 'deep')
			return json({ web: { results: page(offset, offset === 2 ? 4 : -1) }, query: { more_results_available: true } });
		return json({ web: { results: page(offset, -1) }, query: { more_results_available: offset < 1 } });
	};
	let saved = null;
	const db = {
		collection: () => ({
			doc: () => ({
				get: async () => ({ exists: !!saved, data: () => saved }),
				set: async (v) => {
					saved = v;
				},
			}),
		}),
	};
	const now = Date.parse('2026-11-03T12:00:00Z');
	const first = await sources.brave({ fetch, db, now, env: { BRAVE_SEARCH_KEY: 'k' } }, ['deep', 'short']);
	assert.equal(first.depth, 100);
	assert.equal(first.queries[0].position, 45);
	assert.equal(first.queries[0].url, 'https://carlosandmunoz.com/review');
	assert.equal(first.queries[1].position, null);
	assert.deepEqual(asked, ['deep@0', 'deep@1', 'deep@2', 'short@0', 'short@1']);
	asked.length = 0;
	const next = await sources.brave({ fetch, db, now: now + 3 * 86400000, env: { BRAVE_SEARCH_KEY: 'k' } }, [
		'deep',
		'short',
		'new',
	]);
	assert.equal(next.queries[0].position, 45);
	assert.equal(next.queries[0].checkedAt, '2026-11-03T12:00:00.000Z');
	assert.deepEqual(asked, ['deep@0', 'short@0', 'new@0', 'new@1']);
	asked.length = 0;
	await sources.brave({ fetch, db, now: now + 8 * 86400000, env: { BRAVE_SEARCH_KEY: 'k' } }, ['deep']);
	assert.deepEqual(asked, ['deep@0', 'deep@1', 'deep@2']);
});

test('platform: real failures come from the log lines, not from every non-2xx', async () => {
	const fetch = async () =>
		json({
			entries: [
				{
					timestamp: '2026-10-25T14:00:00Z',
					resource: { labels: { function_name: 'reviewUrl' } },
					textPayload: "Function execution took 540001 ms, finished with status: 'timeout'",
				},
				{
					timestamp: '2026-10-25T13:00:00Z',
					resource: { labels: { function_name: 'reviewUrl' } },
					textPayload: 'Function execution took 20 ms, finished with status code: 500',
				},
				{
					timestamp: '2026-10-25T12:00:00Z',
					resource: { labels: { function_name: 'jarvis' } },
					textPayload: "finished with status: 'crash'",
				},
			],
			nextPageToken: 'more',
		});
	const out = await sources.realFailures({ fetch }, 't', NOW.getTime() - core.DAY);
	assert.equal(out.total, 3);
	assert.equal(out.capped, true);
	assert.deepEqual(out.byFunction, [
		{ label: 'reviewUrl', value: 2 },
		{ label: 'jarvis', value: 1 },
	]);
	assert.deepEqual(out.kinds.map((k) => k.label).sort(), ['500', 'crash', 'timeout']);
});

test('connections and the new briefing rules read money, mail, search, social, safety and platform', () => {
	const external = {
		money: {
			ok: true,
			revenue: { usd: 0, count: 0 },
			prior: { usd: 18 },
			refundsUsd: 9,
			paypal: { disputesOpen: 1 },
			needs: ['PayPal: turn on Transaction Search.'],
		},
		email: {
			ok: true,
			totals: { processed: 40, bounces: 1, blocks: 3, spam_reports: 1 },
			rates: { bad: 12.5 },
			needs: [],
		},
		search: {
			ok: true,
			brave: {
				ok: true,
				queries: [
					{ query: 'qa', position: null },
					{ query: 'cv', position: 2 },
				],
			},
			console: { ok: false, need: 'x' },
			needs: ['x'],
		},
		social: { ok: true, sent: 4, failed: 2, needs: [] },
		safety: {
			ok: true,
			checks: [
				{ name: 'DMARC', key: 'dmarc', level: 'warn', ok: false, detail: 'monitor-only' },
				{ name: 'CAA', key: 'caa', level: 'info', ok: true, detail: '' },
			],
		},
		platform: {
			ok: true,
			functions: { failures: 30, failureRate: 2, byFunction: [{ label: 'reviewUrl', value: 30 }] },
			gemini: { requests: 92, ok: 10, errorRate: 89.1, failedMethods: [{ label: 'ListModels' }] },
			firestore: { reads: 45000, readsFreePct: 90 },
			needs: [],
		},
		github: { ok: false, error: 'rate limited' },
	};
	const states = Object.fromEntries(core.connections(external, { ga4: true }).map((c) => [c.key, c.state]));
	assert.equal(states.money, 'partial');
	assert.equal(states.email, 'live');
	assert.equal(states.github, 'down');
	assert.equal(states.ga4, 'loading');
	assert.equal(states.cloudflare, 'off');
	const rows = core.briefing({ external });
	const by = (key) => rows.find((r) => r.key === key) || {};
	assert.equal(by('money:none').text, 'No sales in range, after 18 USD the period before.');
	assert.equal(by('money:refunds').level, 'warn');
	assert.equal(by('money:disputes').level, 'alert');
	assert.equal(by('email:spam').level, 'alert');
	assert.equal(by('email:bad').text, '12.5% of emails bounced or were blocked (4 of 40).');
	assert.equal(by('search:brave').text, 'Not in Brave\'s top 20 for 1 of 2 searches, such as "qa".');
	assert.equal(by('social:failed').level, 'warn');
	assert.equal(by('safety:dmarc').text, 'DMARC: monitor-only');
	assert.ok(!rows.some((r) => r.key === 'safety:caa'));
	assert.equal(by('platform:failures').level, 'warn');
	assert.equal(by('platform:gemini').level, 'warn');
	assert.equal(by('platform:reads').level, 'warn');
	assert.equal(by('connections:needs').text, '2 connections wait for a one-time grant; see Systems > Connections.');
	assert.equal(
		core
			.briefing({
				external,
				thresholds: { fnFailures: 100, geminiErrorPct: 95, firestoreFreePct: 95, emailBadPct: 20 },
			})
			.filter((r) => /^platform:|^email:bad/.test(r.key)).length,
		0
	);
});

test('server: settings keep up to 8 distinct trimmed searches', () => {
	const many = Array.from({ length: 12 }, (_, i) => 'q' + i);
	assert.deepEqual(
		jarvis.normalizeSettings({ searchQueries: [' qa  review ', 'qa review', '', 5, 'x'.repeat(90)] }).searchQueries,
		['qa review', '5', 'x'.repeat(80)]
	);
	assert.equal(jarvis.normalizeSettings({ searchQueries: many }).searchQueries.length, 8);
	assert.deepEqual(jarvis.normalizeSettings({}).searchQueries, []);
});

test('admin.html loads the Jarvis files with a version that changes with their content', () => {
	const root = path.join(__dirname, '../..');
	const files = ['css/admin-jarvis.css', 'js/admin-jarvis-core.js', 'js/admin-jarvis.js'];
	const want = require('crypto')
		.createHash('sha1')
		.update(Buffer.concat(files.map((f) => fs.readFileSync(path.join(root, f)))))
		.digest('hex')
		.slice(0, 10);
	const html = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
	const seen = Array.from(html.matchAll(/admin-jarvis(?:-core)?\.(?:css|js)\?v=([^"]+)"/g)).map((m) => m[1]);
	assert.equal(seen.length, 6);
	assert.deepEqual(
		Array.from(new Set(seen)),
		[want],
		'set ?v=' +
			want +
			' on the Jarvis links in admin.html, then run node scripts/build-csp-hashes.js (the module import is an inline script)'
	);
});

test('costs: asks for the export, waits for its first rows, then sums net spend by service', async () => {
	const missing = await sources.costs(
		{ fetch: async () => json({ error: { message: 'Not found: Dataset' } }, 404), days: 30 },
		't'
	);
	assert.match(missing.need, /standard usage cost export/);
	const empty = await sources.costs({ fetch: async () => json({ tables: [] }), days: 30 }, 't');
	assert.equal(empty.pending, true);
	let sent = '';
	const fetch = async (url, init) => {
		if (/\/tables$/.test(url))
			return json({ tables: [{ tableReference: { tableId: 'gcp_billing_export_v1_01CFD3' } }] });
		sent = JSON.parse(init.body).query;
		return json({
			rows: [
				{ f: [{ v: 'Cloud Functions' }, { v: 'USD' }, { v: '1.25' }, { v: '3.5' }] },
				{ f: [{ v: 'Gemini API' }, { v: 'USD' }, { v: '0' }, { v: '0.4' }] },
			],
		});
	};
	const out = await sources.costs({ fetch, days: 400 }, 't');
	assert.match(sent, /jarvis_billing\.gcp_billing_export_v1_01CFD3/);
	assert.match(sent, /INTERVAL 90 DAY/);
	assert.deepEqual(out, {
		days: 90,
		currency: 'USD',
		net: 1.25,
		gross: 3.9,
		byService: [
			{ label: 'Cloud Functions', value: 1.25 },
			{ label: 'Gemini API', value: 0 },
		],
	});
});

test('email: refusals that name a blocklist are counted by list', async () => {
	const fetch = async (url) => {
		if (/suppression\/blocks/.test(url))
			return json([
				{ email: 'a@x.org', reason: '551 5.7.1 Your IP is black listed by SpamCop.org', created: 1761400000 },
				{ email: 'b@y.org', reason: '554 rejected: listed on a DNSBL', created: 1761400000 },
				{ email: 'c@z.org', reason: '550 mailbox full', created: 1761400000 },
			]);
		if (/suppression/.test(url)) return json([]);
		return json([]);
	};
	const out = await sources.email({
		fetch,
		env: { SENDGRID_API_KEY: 'k' },
		now: NOW.getTime(),
		days: 7,
		recentEmailEvents: [
			{
				isAlert: true,
				event: 'bounce',
				email: 'face@carlosandmunoz.com',
				ts: NOW.toISOString(),
				reason: '551 5.7.1 Your IP is black listed by SpamCop.org',
				ip: '149.72.40.63',
				category: ['mail-canary'],
			},
		],
	});
	assert.deepEqual(out.blocklisted, [
		{ label: 'spamcop', value: 2 },
		{ label: 'unnamed blocklist', value: 1 },
	]);
	assert.equal(out.recentAlerts.length, 1);
	assert.equal(out.recentAlerts[0].event, 'bounce');
	const rows = core.briefing({
		external: {
			email: Object.assign(out, {
				totals: { processed: 0, bounces: 0, blocks: 3, spam_reports: 0 },
				rates: { bad: 0 },
			}),
		},
	});
	assert.equal(
		rows.find((r) => r.key === 'email:blocklist').text,
		'3 emails were refused because the sending IP is on spamcop, unnamed blocklist.'
	);
});

test('social: posts scheduled for later are counted apart, not listed as recent', async () => {
	const at = (n) => daysAgo(n).toISOString();
	const buffer = {
		posts: {
			p1: [
				{ channel: 'x', result: 'sent', at: at(1) },
				{ channel: 'x', result: 'queued', at: at(-3) },
				{ channel: 'tiktok', result: 'queued', at: at(-1) },
			],
		},
	};
	const fetch = async (url) => (/buffer\.json/.test(url) ? json(buffer) : json({}, 404));
	const out = await sources.social({ fetch, env: {}, now: NOW.getTime(), days: 30 });
	assert.equal(out.sent, 1);
	assert.equal(out.latest.length, 1);
	assert.deepEqual(out.scheduled, { count: 2, next: at(-1) });
});

test("social: Facebook needs come from the daily metrics' word on each Page, not from a token in Jarvis", async () => {
	const run = (metrics) =>
		sources.social({
			fetch: async (url) => (/metrics\.json/.test(url) && metrics ? json(metrics) : json({}, 404)),
			env: {},
			now: NOW.getTime(),
			days: 30,
		});
	assert.deepEqual(
		(await run({ posts: {}, pages: { 'Facebook Page': { asked: 3, answered: 3 } } })).needs.filter((n) =>
			/Facebook/.test(n)
		),
		[]
	);
	assert.deepEqual(
		(await run(null)).needs.filter((n) => /Facebook/.test(n)),
		[]
	);
	assert.deepEqual(
		(await run({ posts: {}, pages: { 'Facebook Page': { asked: 3, answered: 3, insights: 3 } } })).needs.filter((n) =>
			/Facebook/.test(n)
		),
		[]
	);
	const needs = (
		await run({
			posts: {},
			pages: {
				'Facebook Page': { asked: 41, answered: 0, insights: 0, error: 'Graph 400: (#10) pages_read_user_content' },
				'Facebook Page ES': { skipped: 'no FACEBOOK_PAGE_TOKEN_ES' },
			},
		})
	).needs;
	assert.deepEqual(
		needs.filter((n) => /Facebook/.test(n)),
		[
			'Facebook Page: the Graph API answered 0 of 41 sent posts in the daily social numbers (Graph 400: (#10) pages_read_user_content); no post came back with views, so the Page token lacks read_insights. A new token with read_insights and pages_read_user_content fixes it; steps are at the top of scripts/meta-token.js.',
			'Facebook Page ES: the daily social numbers skipped it (no FACEBOOK_PAGE_TOKEN_ES repo secret). Steps are at the top of scripts/meta-token.js.',
		]
	);
	assert.ok(needs.every((n) => !/functions\/\.env/.test(n)));
});

test('a source that does not answer gets a briefing line, and test payments stay out of revenue', () => {
	const rows = core.briefing({ external: { cloudflare: { ok: false, error: 'Cloudflare 401: no answer' } } });
	assert.equal(
		rows.find((r) => r.key === 'connections:down:cloudflare').text,
		'Cloudflare did not answer: Cloudflare 401: no answer'
	);
	const sum = core.summarizeReview(
		{
			reviews: [
				{ email: 'ana@shop.co', paid: true, priceUsd: 19, createdAt: daysAgo(1) },
				{ email: 'ana@shop.co', paid: true, priceUsd: 15.2, test: true, createdAt: daysAgo(1) },
			],
		},
		core.windowFor(30, NOW)
	);
	assert.equal(sum.totals.usd, 19);
	assert.equal(sum.totals.paid, 1);
});

const outreachSrc = require('../../functions/jarvis-outreach.js');
const outreachPlan = require('../../scripts/jarvis-outreach-plan.js');

test('outreach: the week starts Monday in Bogota and the pipeline counts only outreach sweep reviews', () => {
	assert.equal(new Date(outreachSrc.weekStart(NOW.getTime())).toISOString(), '2026-10-19T05:00:00.000Z');
	const queue = {
		hosts: [
			{ host: 'uni.edu.co', sector: 'university' },
			{ host: 'tvet.example', sector: 'tvet' },
			{ host: 'agency.example', sector: 'agency' },
		],
	};
	const reviews = [
		{
			createdAt: daysAgo(1).toISOString(),
			status: 'complete',
			score: 70,
			sweep: { host: 'uni.edu.co', outreach: true, sector: 'university' },
		},
		{
			createdAt: daysAgo(2).toISOString(),
			status: 'failed',
			sweep: { host: 'tvet.example', outreach: true, sector: 'tvet' },
		},
		{
			createdAt: daysAgo(10).toISOString(),
			status: 'complete',
			score: 90,
			sweep: { host: 'agency.example', outreach: true, sector: 'agency' },
		},
		{ createdAt: daysAgo(1).toISOString(), status: 'complete', score: 50, sweep: { host: 'other.example' } },
	];
	const p = outreachSrc.pipelineRows(
		queue,
		{ outreachAt: 2, days: { '2026-10-24': { outreach: 1 }, '2026-10-01': { outreach: 9 } } },
		reviews,
		['www.uni.edu.co'],
		{ now: NOW.getTime(), days: 7 }
	);
	assert.equal(p.queued, 3);
	assert.equal(p.swept, 2);
	assert.equal(p.left, 1);
	assert.equal(p.reviews, 2);
	assert.equal(p.thisWeek, 2);
	assert.deepEqual(p.results, [
		{ label: 'failed', value: 1 },
		{ label: 'reviewed', value: 1 },
	]);
	assert.equal(p.avgScore, 70);
	assert.equal(p.withLiveReport, 1);
	assert.equal(p.reviewedHosts, 3);
	assert.equal(p.reviewedWithLiveReport, 1);
	assert.equal(
		p.daily.reduce((n, d) => n + d.reviews, 0),
		2
	);
	assert.equal(p.daily.find((d) => d.date === '2026-10-24').reviews, 1);
	assert.equal(p.daily.find((d) => d.date === '2026-10-23').reviews, 1);
	assert.ok(p.daily.length >= 7);
	assert.equal(p.priorReviews, 1);
	const capped = Array.from({ length: 3000 }, () => ({
		createdAt: daysAgo(1).toISOString(),
		status: 'complete',
		sweep: { host: 'x.example', outreach: true },
	}));
	assert.equal(outreachSrc.pipelineRows(queue, {}, capped, [], { now: NOW.getTime(), days: 7 }).priorReviews, null);
	// Non-outreach reviews must not blank the % change once the shared day-rows read is large (#3653).
	const crowded = reviews.concat(
		Array.from({ length: 3000 }, () => ({
			createdAt: daysAgo(1).toISOString(),
			status: 'complete',
			sweep: { host: 'other.example' },
		}))
	);
	assert.equal(outreachSrc.pipelineRows(queue, {}, crowded, [], { now: NOW.getTime(), days: 7 }).priorReviews, 1);
});

test('Social hub: views and interactions in range carry the period before, and lead with hub + post views', () => {
	const w = core.windowFor('7', NOW);
	const ev = (name, n) => ({ name, site: 'hub', createdAt: daysAgo(n).toISOString() });
	const rows = [
		ev('hub_view', 1),
		ev('post_view', 1),
		ev('post_view', 2),
		ev('hub_share', 1),
		{ name: 'visit', site: 'cv', kind: 'visit', createdAt: daysAgo(1).toISOString() },
	];
	const prior = [ev('hub_view', 9), ev('hub_copy', 9)];
	const hub = core.summarizeHub({ totals: { gaViews: 40 } }, rows, w, prior);
	assert.deepEqual(
		hub.kpis.map((k) => [k.label, k.value, k.prior, k.delta]),
		[
			['Hub + post views', 3, 1, '+200%'],
			['Hub views', 1, 1, '0%'],
			['Post views', 2, 0, 'new'],
			['Interactions', 1, 1, '0%'],
			['GA4 views', 40, undefined, ''],
		]
	);
	assert.equal(
		hub.series.values.reduce((a, b) => a + b, 0),
		3
	);
	assert.equal(core.summarizeHub(null, rows, w).kpis[0].delta, '');
});

test('outreach: Instantly numbers become rates, campaign states and mailbox warm-up', () => {
	const x = outreachSrc.instantlyRows(
		[{ status: 0 }, { status: 0 }, { status: 1 }],
		{
			emails_sent_count: 200,
			contacted_count: 100,
			open_count_unique: 50,
			reply_count_unique: 8,
			reply_count_automatic_unique: 2,
			total_interested: 3,
			bounced_count: 10,
		},
		[
			{
				campaign_name: 'TVET wave 1',
				emails_sent_count: 200,
				open_count_unique: 50,
				reply_count_unique: 8,
				bounced_count: 10,
			},
			{ campaign_name: 'Draft', emails_sent_count: 0 },
		],
		[
			{ email: 'carlos@qalabreview.com', status: 1, warmup_status: 1, stat_warmup_score: 62, daily_limit: 30 },
			{
				email: 'hello@qalabreview.com',
				status: -1,
				warmup_status: 1,
				stat_warmup_score: 100,
				daily_limit: 10,
				status_message: {
					e_message:
						'Permanent OAuth failure: AADSTS50076: you must use multi-factor authentication. Trace ID: c32b Correlation ID: 5c1d',
				},
			},
		]
	);
	assert.deepEqual(x.status, [
		{ label: 'draft', value: 2 },
		{ label: 'active', value: 1 },
	]);
	assert.deepEqual(x.rates, { open: 50, reply: 8, positive: 3, bounce: 5 });
	assert.equal(x.byCampaign.length, 1);
	assert.deepEqual(x.accounts[0], {
		email: 'carlos@qalabreview.com',
		status: 'active',
		warmup: 'on',
		score: 62,
		dailyLimit: 30,
		error: '',
	});
	assert.equal(x.accounts[1].status, 'error');
	assert.equal(x.accounts[1].error, 'Permanent OAuth failure: AADSTS50076: you must use multi-factor authentication.');
	assert.equal(x.prior, null);
	const y = outreachSrc.instantlyRows([], { emails_sent_count: 200 }, [], [], {
		emails_sent_count: 100,
		contacted_count: 50,
		reply_count_unique: 2,
	});
	assert.deepEqual([y.sent, y.prior.sent, y.prior.rates.reply], [200, 100, 4]);
	assert.equal(x.openTracking, false);
	assert.equal(
		outreachSrc.instantlyRows(
			[
				{ status: 1, open_tracking: false },
				{ status: 1, open_tracking: true },
			],
			{},
			[],
			[]
		).openTracking,
		true
	);
});

test('outreach: the plan knows the day, phase, next milestone and sorted deadlines', () => {
	const plan = {
		start: '2026-10-20',
		end: '2027-01-17',
		phases: [
			{ name: 'Set up', start: '2026-10-20', end: '2026-11-02' },
			{ name: 'Test', start: '2026-11-03', end: '2026-11-30' },
		],
		milestones: [
			{ date: '2026-10-22', label: 'Domain ready' },
			{ date: '2026-10-30', label: 'First wave' },
		],
		deadlines: [
			{ date: '2027-10-25', label: 'Domain renewal' },
			{ date: '2026-10-31', label: 'Instantly trial ends' },
		],
	};
	const now = outreachSrc.planNow(plan, NOW.getTime());
	assert.equal(now.day, 6);
	assert.equal(now.length, 90);
	assert.equal(now.phase.name, 'Set up');
	assert.deepEqual(now.next, { date: '2026-10-30', label: 'First wave', daysLeft: 5 });
	assert.equal(now.milestones[0].past, true);
	assert.equal(now.deadlines[0].label, 'Instantly trial ends');
	assert.equal(outreachSrc.planNow(null, NOW.getTime()), null);
});

test('outreach: the plan script folds the weekly KPI tracker into target actuals', () => {
	const rows = outreachPlan.parseCsv(
		'week,paid_reviews,backlinks,emails_sent\n2026-10-26,2,1,40\n2026-11-02,3,"2",60\n'
	);
	const track = outreachPlan.tracker(rows);
	const doc = outreachPlan.build(
		{
			start: '2026-10-26',
			end: '2027-01-24',
			targets: [
				{ key: 'unlocks', label: 'Paid unlocks', target: 30 },
				{ key: 'links', label: 'Backlinks', target: 15 },
				{ key: 'talks', label: 'Talks', target: 6 },
			],
		},
		track
	);
	assert.deepEqual(
		doc.targets.map((t) => t.actual),
		[5, 3, null]
	);
	assert.equal(doc.tracker.emailsSent, 100);
});

test('outreach: visits from outreach links are counted by campaign', () => {
	const v = core.outreachVisits([
		{ kind: 'visit', query: '?utm_source=outreach&utm_campaign=tvet-1' },
		{ kind: 'visit', query: '?utm_source=Outreach&utm_campaign=tvet-1' },
		{ query: '?utm_source=outreach' },
		{ kind: 'click', query: '?utm_source=outreach' },
		{ kind: 'visit', query: '?utm_source=linkedin' },
	]);
	assert.equal(v.total, 3);
	assert.deepEqual(v.campaigns, [
		{ label: 'tvet-1', value: 2 },
		{ label: 'no campaign', value: 1 },
	]);
});

test('outreach briefing: close deadlines, bounces, replies, cold mailboxes and DNS gaps', () => {
	const th = core.thresholds();
	const ext = {
		outreach: {
			ok: true,
			needs: [],
			plan: {
				day: 10,
				deadlines: [
					{ date: '2026-10-30', label: 'Instantly trial ends', daysLeft: 5 },
					{ date: '2026-11-05', label: 'M365 trial ends', daysLeft: 11 },
					{ date: '2027-10-25', label: 'Renewal', daysLeft: 365 },
				],
				next: { date: '2026-10-28', label: 'First wave', daysLeft: 3 },
				weekly: { prospects: 40 },
			},
			pipeline: { ok: true, left: 0, thisWeek: 4 },
			instantly: {
				ok: true,
				sent: 100,
				bounced: 6,
				replies: 5,
				autoReplies: 1,
				interested: 2,
				rates: { bounce: 6 },
				status: [{ label: 'active', value: 1 }],
				accounts: [{ email: 'a@q.com', status: 'active', warmup: 'on', score: 40 }],
			},
			mail: {
				domain: 'qalabreview.com',
				checks: [
					{ name: 'DMARC', ok: false, detail: 'p=none (monitor only)' },
					{ name: 'SPF', ok: true, detail: '' },
				],
			},
		},
	};
	const items = core
		.briefing({ external: ext, thresholds: th, now: NOW, products: {} })
		.filter((i) => i.product === 'outreach');
	const byKey = Object.fromEntries(items.map((i) => [i.key, i.level]));
	assert.equal(byKey['outreach:deadline:2026-10-30'], 'warn');
	assert.equal(byKey['outreach:deadline:2026-11-05'], 'info');
	assert.equal(byKey['outreach:deadline:2027-10-25'], undefined);
	assert.equal(byKey['outreach:milestone'], 'info');
	assert.equal(byKey['outreach:queue'], 'warn');
	assert.equal(byKey['outreach:bounce'], 'alert');
	assert.equal(byKey['outreach:replies'], 'info');
	assert.equal(byKey['outreach:warmup'], 'warn');
	assert.equal(byKey['outreach:dns:DMARC'], 'warn');
	assert.equal(byKey['outreach:dns:SPF'], undefined);
});

test('qalabreview.com links: visits, reviews and payments per prospect, paid credited through the review it unlocked', () => {
	const ctx = { now: NOW.getTime(), days: 7 };
	const at = (h) => new Date(NOW.getTime() - h * 3600 * 1000).toISOString();
	const q = (campaign, host) =>
		'?utm_source=qalabreview&utm_campaign=' + campaign + (host ? '&utm_content=' + host : '') + '&utm_medium=email';
	const opens = [
		{ query: q('outreach', 'upb.edu.co'), createdAt: at(2) },
		{ query: q('outreach', 'upb.edu.co'), createdAt: at(30) },
		{ query: q('qr'), createdAt: at(5) },
		{ query: '?utm_source=outreach', createdAt: at(1) },
		{ query: q('outreach', 'old.edu'), createdAt: at(24 * 9) },
	];
	const reviews = [
		{ id: 'r1', query: q('outreach', 'upb.edu.co'), email: 'a@upb.edu.co', status: 'complete', createdAt: at(2) },
		{
			id: 'p1',
			status: 'paid-report',
			paid: true,
			reportId: 'r1',
			email: 'a@upb.edu.co',
			priceUsd: 12,
			createdAt: at(1),
		},
		{ id: 'p2', status: 'paid-report', paid: true, refunded: true, reportId: 'r1', priceUsd: 12, createdAt: at(1) },
		{ id: 'r2', query: q('outreach-new', 'acme.io'), status: 'complete', test: true, createdAt: at(3) },
		{ id: 'p3', status: 'paid-report', paid: true, reportId: 'elsewhere', priceUsd: 9, createdAt: at(1) },
	];
	const x = outreachSrc.linkRows(opens, reviews, ctx);
	assert.deepEqual([x.visits, x.reviews, x.paid, x.usd], [3, 1, 1, 12]);
	assert.deepEqual(x.byCampaign, [
		{ label: 'Outreach email', value: 2, campaign: 'outreach' },
		{ label: 'QR code', value: 1, campaign: 'qr' },
	]);
	assert.deepEqual(x.prospects, [{ host: 'upb.edu.co', visits: 2, reviews: 1, paid: 1, usd: 12, last: at(2) }]);
	assert.equal(x.reviewRate, 33.3);
	assert.deepEqual(outreachSrc.linkPrior(opens, reviews, ctx), {
		visits: 1,
		reviews: 0,
		paid: 0,
		usd: 0,
		reviewRate: 0,
		payRate: 0,
	});
	assert.equal(
		outreachSrc.linkPrior(
			Array.from({ length: 10000 }, () => opens[0]),
			reviews,
			ctx
		),
		null
	);
	assert.equal(outreachSrc.linkTags('?utm_source=youtube'), null);
	assert.deepEqual(x.social, { visits: 0, reviews: 0, paid: 0, usd: 0, networks: [], posts: [] });
});

test('report replies (#2471): named campaigns, and clicks, runs and payments per network and per post', () => {
	const ctx = { now: NOW.getTime(), days: 7 };
	const at = (h) => new Date(NOW.getTime() - h * 3600 * 1000).toISOString();
	const q = (net, term, host) =>
		'?utm_source=qalabreview&utm_campaign=social-reply-' +
		net +
		(term ? '&utm_term=' + term : '') +
		'&utm_content=' +
		host +
		'&utm_medium=social';
	const opens = [
		{ query: q('bluesky', 'a1b2c3', 'upb.edu.co'), createdAt: at(2) },
		{ query: q('bluesky', 'a1b2c3', 'upb.edu.co'), createdAt: at(3) },
		{ query: q('mastodon', '', 'acme.io'), createdAt: at(4) },
		{ query: q('bluesky', 'no!', 'upb.edu.co'), createdAt: at(5) },
	];
	const reviews = [
		{
			id: 'r1',
			query: q('bluesky', 'a1b2c3', 'upb.edu.co'),
			email: 'a@upb.edu.co',
			status: 'complete',
			createdAt: at(2),
		},
		{
			id: 'p1',
			status: 'paid-report',
			paid: true,
			reportId: 'r1',
			email: 'a@upb.edu.co',
			priceUsd: 19,
			createdAt: at(1),
		},
	];
	const x = outreachSrc.linkRows(opens, reviews, ctx);
	assert.deepEqual(
		x.byCampaign.map((c) => c.label),
		['Report replies on Bluesky', 'Report replies on Mastodon']
	);
	assert.deepEqual([x.social.visits, x.social.reviews, x.social.paid, x.social.usd], [4, 1, 1, 19]);
	assert.deepEqual(
		x.social.networks.map((n) => [n.name, n.campaign, n.visits, n.reviews, n.paid, n.usd]),
		[
			['Bluesky', 'social-reply-bluesky', 3, 1, 1, 19],
			['Mastodon', 'social-reply-mastodon', 1, 0, 0, 0],
		]
	);
	assert.deepEqual(x.social.posts, [
		{ network: 'bluesky', name: 'Bluesky', ref: 'a1b2c3', host: 'upb.edu.co', visits: 2, reviews: 1, paid: 1, usd: 19 },
	]);
	const joined = outreachSrc.socialPosts(x.social.posts, [
		{
			key: 'bluesky_a1b2c3d4e5f60718293a',
			network: 'bluesky',
			url: 'https://bsky.app/profile/ana/post/1',
			author: { handle: 'ana' },
			text: "UPB's new site https://upb.edu.co",
			report: { host: 'upb.edu.co' },
			actions: { reply: { status: 'posted', url: 'https://bsky.app/profile/us/post/2', lang: 'es' } },
		},
		{ key: 'mastodon_a1b2c3000000000000', network: 'mastodon', url: 'https://m.s/1' },
	]);
	assert.deepEqual(
		[joined[0].url, joined[0].title, joined[0].status, joined[0].replyUrl, joined[0].lang],
		['https://bsky.app/profile/ana/post/1', "UPB's new site", 'posted', 'https://bsky.app/profile/us/post/2', 'es']
	);
	assert.equal(outreachSrc.postRef('bluesky_a1b2c3d4e5f60718293a'), 'a1b2c3');
	assert.equal(outreachSrc.campaignName('social-reply-x'), 'Report replies on X');
	assert.equal(outreachSrc.campaignName('brand-new'), 'brand-new');
});

test('qalabreview.com briefing: a dead Worker alerts once campaigns send, and link revenue is reported', () => {
	const th = core.thresholds();
	const brief = (links, active) =>
		Object.fromEntries(
			core
				.briefing({
					thresholds: th,
					now: NOW,
					products: {},
					external: {
						outreach: {
							ok: true,
							needs: [],
							links: Object.assign({ ok: true }, links),
							instantly: {
								ok: true,
								sent: 0,
								replies: 0,
								interested: 0,
								rates: {},
								accounts: [],
								status: [{ label: active ? 'active' : 'draft', value: 1 }],
							},
						},
					},
				})
				.filter((i) => i.product === 'outreach')
				.map((i) => [i.key, i.level])
		);
	assert.equal(brief({ live: false, workerStatus: 301, visits: 0, paid: 0 }, false)['outreach:links-down'], 'warn');
	assert.equal(brief({ live: false, workerStatus: 301, visits: 0, paid: 0 }, true)['outreach:links-down'], 'alert');
	const ok = brief({ live: true, visits: 4, reviews: 1, paid: 1, usd: 12 }, true);
	assert.equal(ok['outreach:links-down'], undefined);
	assert.equal(ok['outreach:links-paid'], 'info');
});

const parity = require('../../scripts/check-jarvis-parity.js');

test("parity: a web Jarvis change needs an android/ change or 'no app change' in the PR body", () => {
	assert.equal(parity.check(['functions/url-review.js', 'admin.html'], '').ok, true);
	assert.equal(parity.check(['js/admin-jarvis.js'], '').ok, false);
	assert.equal(parity.check(['functions/jarvis-sources.js', 'css/admin-jarvis.css'], 'Fixes #1').ok, false);
	assert.equal(
		parity.check(['js/admin-jarvis-core.js', 'android/app/src/main/java/com/carlosandmunoz/jarvis/ui/Screens.kt'], '')
			.ok,
		true
	);
	assert.deepEqual(parity.check(['functions/jarvis.js'], 'No app change: the app reads it through snapshot.'), {
		ok: true,
		web: ['functions/jarvis.js'],
		optOut: true,
	});
	assert.equal(parity.check(['functions/jarvis.js'], 'no app change:').ok, false);
});

test('parity: base and head refs default to origin/main and HEAD (#3989)', () => {
	assert.deepEqual(parity.refs([]), { base: 'origin/main', head: 'HEAD' });
	assert.deepEqual(parity.refs(['abc']), { base: 'abc', head: 'HEAD' });
	assert.deepEqual(parity.refs(['abc', 'def']), { base: 'abc', head: 'def' });
});

test('parity: the script runs without refs and fails cleanly on a bad ref (#3989)', () => {
	const { spawnSync } = require('child_process');
	const script = require('path').join(__dirname, '../../scripts/check-jarvis-parity.js');
	const bad = spawnSync('node', [script, 'no-such-ref-3989', 'HEAD'], { encoding: 'utf8' });
	assert.equal(bad.status, 2);
	assert.match(bad.stderr, /Usage: node scripts\/check-jarvis-parity\.js/);
	assert.doesNotMatch(bad.stderr, /undefined|at Object|node:internal/);
});

const push = require('../../functions/jarvis-push.js');

function pushDb() {
	const docs = {};
	const col = {
		doc: (id) => ({
			set: async (row, o) => {
				docs[id] = Object.assign(o && o.merge ? docs[id] || {} : {}, row);
			},
			delete: async () => {
				delete docs[id];
			},
		}),
		get: async () => ({ docs: Object.keys(docs).map((id) => ({ id, data: () => docs[id] })) }),
	};
	return { docs, collection: () => col };
}

test('push: phones register with their kinds, and each kind reaches only the phones that keep it on', async () => {
	const db = pushDb();
	const a = 'a'.repeat(40),
		b = 'b'.repeat(40);
	await push.register(db, { token: a, name: 'Pixel' }, 'owner', Date.parse('2026-10-25T12:00:00Z'));
	await push.register(db, { token: b, kinds: { briefing: false } }, 'owner', Date.parse('2026-10-25T12:00:00Z'));
	assert.deepEqual((await push.list(db)).find((d) => d.token === b).kinds, {
		alerts: true,
		briefing: false,
		money: true,
		reviews: true,
		outreach: true,
		inbox: true,
		desk: true,
		social: true,
		codes: true,
		engagement: true,
	});
	assert.deepEqual(await push.targets(db, 'briefing'), [a]);
	assert.deepEqual((await push.targets(db, 'alerts')).sort(), [a, b]);
	await assert.rejects(push.register(db, { token: 'short' }, 'owner', 0), /not a device token/);
	await push.unregister(db, b);
	assert.deepEqual(await push.targets(db, 'test'), [a]);
});

test('push: alert and briefing messages, and dead tokens are dropped after a send', async () => {
	const m = push.alertMessage([{ text: 'CV is down (503).' }, { text: 'TLS expires in 5 days.' }]);
	assert.equal(m.title, 'Jarvis alerts: 2');
	assert.equal(m.body, 'CV is down (503). (+1 more)');
	assert.equal(m.tab, 'systems');
	const b = push.briefingMessage({
		items: [
			{ level: 'alert', text: 'x' },
			{ level: 'warn', text: 'y' },
			{ level: 'info', text: 'z' },
		],
		aiText: '\nQuiet day overall.\nMore.',
		dateLabel: 'Sun, Oct 25',
	});
	assert.equal(b.title, 'Jarvis briefing, Sun, Oct 25: 1 alert, 1 warning');
	assert.equal(b.body, 'Quiet day overall.');
	assert.deepEqual(b.lines, ['x', 'y']);
	assert.match(push.briefingMessage({ items: [], aiText: '', dateLabel: 'Mon' }).title, /All clear$/);

	const db = pushDb();
	const ok = 'o'.repeat(40),
		dead = 'd'.repeat(40);
	await push.register(db, { token: ok }, 'owner', 0);
	await push.register(db, { token: dead }, 'owner', 0);
	let seen;
	const messaging = {
		sendEachForMulticast: async (msg) => {
			seen = msg;
			return {
				successCount: 1,
				failureCount: 1,
				responses: [
					{ success: true },
					{ success: false, error: { code: 'messaging/registration-token-not-registered' } },
				],
			};
		},
	};
	const out = await push.send(messaging, db, [ok, dead], m);
	assert.deepEqual(out, { sent: 1, failed: 1, removed: 1 });
	assert.equal(seen.android.priority, 'high');
	assert.equal(seen.data.kind, 'alerts');
	assert.deepEqual(JSON.parse(seen.data.lines), ['CV is down (503).', 'TLS expires in 5 days.']);
	assert.deepEqual(await push.targets(db, 'alerts'), [ok]);
	assert.deepEqual(await push.send(messaging, db, [], m), { sent: 0, failed: 0, removed: 0 });
});

test('app release push: the newest Jarvis APK release from GitHub is pushed to every phone once', async () => {
	const releases = [
		{ tag_name: 'jarvis-android-v1.0.35', html_url: 'https://gh/35' },
		{ tag_name: 'jarvis-android-v1.0.120', html_url: 'https://gh/120' },
		{ tag_name: 'jarvis-android-v1.0.200', draft: true },
		{ tag_name: 'live-reports-2026-10-26' },
	];
	assert.deepEqual(push.newestRelease(releases), { code: 120, name: '1.0.120', url: 'https://gh/120' });
	assert.equal(push.newestRelease([]), null);

	const devices = pushDb();
	const tok = 'p'.repeat(40);
	await push.register(devices, { token: tok, kinds: { alerts: false, briefing: false } }, 'owner', 0);
	let cache = {};
	const db = {
		collection: (name) => (name === 'jarvis_cache' ? { doc: () => 'ref' } : devices.collection(name)),
		runTransaction: async (fn) =>
			fn({
				get: async () => ({ data: () => cache.row }),
				set: (ref, row) => {
					cache.row = row;
				},
			}),
	};
	let calls = 0,
		auth;
	const fetchFn = async (url, opts) => {
		calls++;
		auth = opts.headers.authorization;
		return { ok: true, json: async () => releases };
	};
	let seen;
	const messaging = {
		sendEachForMulticast: async (msg) => {
			seen = msg;
			return { successCount: 1, failureCount: 0, responses: [{ success: true }] };
		},
	};
	const now = Date.parse('2026-10-26T15:00:00Z');

	assert.deepEqual(await push.releasePush(fetchFn, db, messaging, { token: 't', now }), {
		pushed: true,
		version: '1.0.120',
		sent: 1,
		failed: 0,
		removed: 0,
	});
	assert.equal(auth, 'Bearer t');
	assert.deepEqual(seen.tokens, [tok]);
	assert.equal(seen.data.kind, 'update');
	assert.equal(seen.android.ttl, 24 * 3600 * 1000);
	assert.deepEqual(cache.row, { code: 120, name: '1.0.120', at: '2026-10-26T15:00:00.000Z' });
	assert.deepEqual(await push.releasePush(fetchFn, db, messaging, { now }), {
		pushed: false,
		version: '1.0.120',
		reason: 'Already pushed.',
	});
	assert.equal(calls, 2);
	await assert.rejects(
		push.releasePush(async () => ({ ok: false, status: 403 }), db, messaging, { now }),
		/answered 403/
	);
});

const review = require('../../functions/jarvis-review.js');

test('share-to-review: the shared text becomes a clean URL and a queued owner review', async () => {
	assert.equal(
		review.cleanUrl('Look at this https://example.com/pricing?x=1). Nice'),
		'https://example.com/pricing?x=1'
	);
	assert.equal(review.cleanUrl('example.org'), 'https://example.org/');
	assert.throws(() => review.cleanUrl('just words'), /web address/);
	assert.equal(review.cleanLang('pt-BR'), 'pt');
	assert.equal(review.cleanLang('nl'), 'en');
	const added = [];
	const db = {
		collection: (name) => ({
			add: async (row) => {
				added.push([name, row]);
				return { id: 'r1' };
			},
		}),
	};
	const out = await review.enqueue(
		db,
		{ url: 'https://shop.example.com', lang: 'es', token: 'tok' },
		'owner@example.com',
		NOW.getTime()
	);
	assert.deepEqual(out, { id: 'r1', url: 'https://shop.example.com/', lang: 'es', host: 'shop.example.com' });
	assert.equal(added[0][0], 'jarvis_reviews');
	assert.equal(added[0][1].status, 'queued');
	assert.equal(review.intake(added[0][1]).email, 'owner@example.com');
});

test('share-to-review: the done push names the score and the failing checks, and opens the report', () => {
	const report = {
		host: 'shop.example.com',
		limits: { pagesRead: 12 },
		insights: {
			score: { overall: 71, grade: 'C', totals: { fail: 2, risk: 1, pass: 30 } },
			findings: [
				{ verdict: 'fail', title: 'No HTTPS redirect' },
				{ verdict: 'pass', title: 'Has a title' },
				{ verdict: 'risk', title: 'Slow LCP' },
			],
		},
	};
	const m = review.doneMessage(report, 'https://carlosandmunoz.com/qa-review.html?report=abc');
	assert.equal(m.title, 'Review done: shop.example.com scored 71 (C)');
	assert.match(m.body, /^12 pages analyzed: 2 failing, 1 at risk, 30 passing/);
	assert.deepEqual(m.lines, ['No HTTPS redirect', 'Slow LCP']);
	assert.equal(m.url, 'https://carlosandmunoz.com/qa-review.html?report=abc');
	assert.equal(review.failedMessage('https://x.example.com/', 'Timed out').title, 'Review failed: x.example.com');
});

test("voice: spoken asks answer in the phone's language, plain text for speech", async () => {
	let prompt = '';
	const fetchImpl = async (url, init) => {
		prompt = JSON.parse(init.body).contents[0].parts[0].text;
		return json({ candidates: [{ content: { parts: [{ text: 'Vas bien.' }] } }] });
	};
	const out = await jarvis.ask(
		fetchImpl,
		{ GEMINI_API_KEY: 'k' },
		'¿Cómo va?',
		{ a: 1 },
		{ lang: 'es-ES', spoken: true }
	);
	assert.deepEqual(out, { text: 'Vas bien.', lang: 'es' });
	assert.match(prompt, /Answer in Spanish\./);
	assert.match(prompt, /spoken sentences/);
	await jarvis.ask(fetchImpl, { GEMINI_API_KEY: 'k' }, 'How is it going?', {});
	assert.doesNotMatch(prompt, /Answer in [A-Z]/);
	assert.equal(jarvis.langCode('pt_BR'), 'pt');
	assert.equal(jarvis.langCode('??'), 'en');
});

test("voice: speak strips markdown, uses the language's default voice, and falls back to any male voice", async () => {
	assert.equal(
		jarvis.speakable('**Revenue** is up.\n- 3 sales\n# Next: [post](https://x.y)'),
		'Revenue is up. 3 sales Next: post'
	);
	const calls = [];
	const fetchImpl = async (url, init) => {
		if (/metadata/.test(url)) return json({ access_token: 't' });
		const body = JSON.parse(init.body);
		calls.push([body.voice, body.audioConfig.speakingRate]);
		return body.voice.name ? json({ error: { message: 'no such voice' } }, 400) : json({ audioContent: 'QUJD' });
	};
	const out = await jarvis.speak(fetchImpl, '*Hola*', 'es');
	assert.deepEqual(out, { audio: 'QUJD', format: 'mp3', lang: 'es', voice: null, rate: 0.95 });
	const latam = { languageCode: 'es-US', name: 'es-US-Chirp3-HD-Algenib' };
	assert.deepEqual(calls, [
		[latam, 0.95],
		[latam, undefined],
		[{ languageCode: 'es-US', ssmlGender: 'MALE' }, undefined],
	]);
	await assert.rejects(jarvis.speak(fetchImpl, '  ', 'en'), /Nothing to say/);
});

test('voice: a picked voice is used only for its own language, and the speed is clamped (#1674)', async () => {
	assert.deepEqual(jarvis.voiceFor('en'), { languageCode: 'en-GB', name: 'en-GB-Chirp3-HD-Orus' });
	assert.deepEqual(jarvis.voiceFor('en', 'en-US-Chirp3-HD-Charon'), {
		languageCode: 'en-US',
		name: 'en-US-Chirp3-HD-Charon',
	});
	assert.deepEqual(jarvis.voiceFor('es', 'en-US-Chirp3-HD-Charon'), {
		languageCode: 'es-US',
		name: 'es-US-Chirp3-HD-Algenib',
	});
	assert.deepEqual(jarvis.voiceFor('de', 'made-up'), { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Charon' });
	assert.equal(jarvis.voiceRate(3), 1.25);
	assert.equal(jarvis.voiceRate(0.5), 0.75);
	assert.equal(jarvis.voiceRate('x'), 0.95);
	let sent;
	const fetchImpl = async (url, init) =>
		/metadata/.test(url)
			? json({ access_token: 't' })
			: ((sent = JSON.parse(init.body)), json({ audioContent: 'QUJD' }));
	const out = await jarvis.speak(fetchImpl, 'Hello', 'en-GB', { voice: 'en-US-Chirp3-HD-Charon', rate: 1.1 });
	assert.equal(sent.voice.name, 'en-US-Chirp3-HD-Charon');
	assert.equal(sent.audioConfig.speakingRate, 1.1);
	assert.equal(out.voice, 'en-US-Chirp3-HD-Charon');
});

test("voice: the web offers the server's voices, and saved choices are made safe (#1674)", () => {
	assert.deepEqual(core.VOICES, jarvis.VOICES);
	assert.deepEqual(core.VOICE_RATE.default, 0.95);
	assert.deepEqual(core.voicePrefs({}, 'es-CO'), {
		lang: null,
		speak: 'es',
		en: 'en-GB-Chirp3-HD-Orus',
		es: 'es-US-Chirp3-HD-Algenib',
		rate: 0.95,
	});
	const p = core.voicePrefs({ lang: 'en', en: 'en-US-Chirp3-HD-Charon', es: 'en-GB-Chirp3-HD-Orus', rate: 9 }, 'es-CO');
	assert.equal(p.speak, 'en');
	assert.equal(p.en, 'en-US-Chirp3-HD-Charon');
	assert.equal(p.es, 'es-US-Chirp3-HD-Algenib');
	assert.equal(p.rate, 1.25);
	assert.equal(core.voicePrefs({ lang: 'fr' }, 'pt-BR').speak, 'pt');
});

const notify = require('../../functions/jarvis-notify.js');

test('a live payment pushes amount, what and who; test and free ones stay quiet', () => {
	const note = { name: 'Ana', email: 'ana@shop.com', url: 'https://www.shop.com/' };
	const msg = notify.paymentMessage('paid', { id: 'r1', priceUsd: 19, via: 'webhook' }, note);
	assert.equal(msg.kind, 'money');
	assert.equal(msg.title, '$19 · Report paid · shop.com');
	assert.equal(msg.body, 'Ana · ana@shop.com');
	assert.equal(msg.tab, 'business');
	assert.equal(notify.paymentMessage('run-paid', { priceUsd: 4.5, competitors: 3 }, {}).lines[1], '3 competitor runs');
	assert.equal(notify.paymentMessage('paid', { priceUsd: 19, test: true }, note), null);
	assert.equal(notify.paymentMessage('paid', { priceUsd: 0 }, note), null);
	assert.equal(notify.paymentMessage('report', { priceUsd: 19 }, note), null);
});

test('only customer reviews push, with who, plan and the score', () => {
	const report = {
		host: 'shop.com',
		limits: { pagesRead: 12 },
		insights: {
			score: { overall: 81, grade: 'B', totals: { fail: 2, risk: 3, pass: 30 } },
			findings: [{ verdict: 'fail', title: 'No HTTPS redirect' }],
		},
	};
	const msg = notify.reviewMessage('report', { id: 'x', report, name: 'Ana', free: true });
	assert.equal(msg.kind, 'reviews');
	assert.equal(msg.title, 'New review: shop.com scored 81 (B)');
	assert.equal(msg.body, 'Ana · free. 12 pages analyzed: 2 failing, 3 at risk, 30 passing.');
	assert.deepEqual(msg.lines, ['No HTTPS redirect']);
	assert.match(notify.reviewMessage('stopped', { report, passId: 'p' }).title, /^Review stopped early/);
	for (const row of [
		{ report, source: 'sweep' },
		{ report, source: 'jarvis' },
		{ report, test: true },
	])
		assert.equal(notify.reviewMessage('report', row), null);
	assert.equal(notify.reviewMessage('failed', { report }), null);
});

test('outreach notices push what is new, at most once an hour', () => {
	const now = Date.parse('2026-10-25T15:00:00Z');
	const pending = [
		{ status: 'pending', host: 'a.com', email: 'x@a.com', createdAt: '2026-10-25T14:30:00Z', critical: true },
		{ status: 'pending', host: 'b.com', email: 'y@b.com', createdAt: '2026-10-25T12:00:00Z' },
	];
	assert.equal(notify.noticesDue(pending, '', now).length, 2);
	assert.deepEqual(
		notify.noticesDue(pending, '2026-10-25T13:00:00Z', now).map((n) => n.host),
		['a.com']
	);
	assert.deepEqual(notify.noticesDue(pending, '2026-10-25T14:10:00Z', now), []);
	assert.deepEqual(
		notify
			.noticesDue(
				pending.map((n) => Object.assign({ domain: n.host }, n)),
				'2026-10-25T13:00:00Z',
				now,
				['b.com']
			)
			.map((n) => n.host),
		['a.com', 'b.com'],
		'one held back for its Live Reports card comes again'
	);
	const msg = notify.noticesMessage([pending[0]], 2);
	assert.equal(msg.title, '2 outreach notices waiting for you');
	assert.equal(msg.body, '1 new: a.com. 1 critical security finding. Send or drop each one.');
	assert.deepEqual(msg.lines, ['a.com → x@a.com · critical']);
});

test('phones keep the new push kinds on unless turned off', () => {
	assert.deepEqual(push.cleanKinds({ money: false }), {
		alerts: true,
		briefing: true,
		money: false,
		reviews: true,
		outreach: true,
		inbox: true,
		desk: true,
		social: true,
		codes: true,
		engagement: true,
	});
});

test('the approvals list shows pending notices newest first, with the review link', () => {
	const rows = notify.noticeRows(
		[
			{
				domain: 'a.com',
				status: 'pending',
				host: 'a.com',
				email: 'x@a.com',
				candidates: [{ email: 'x@a.com', sources: ['footer'], onDomain: true, extra: 1 }],
				reviewId: 'r1',
				lang: 'es',
				createdAt: '2026-10-25T10:00:00Z',
			},
			{ domain: 'b.com', status: 'sent', createdAt: '2026-10-25T12:00:00Z' },
			{ domain: 'c.com', status: 'pending', createdAt: '2026-10-25T11:00:00Z', lastError: 'Not public yet.' },
		],
		(n) => 'https://site/' + n.lang + '?report=' + n.reviewId
	);
	assert.deepEqual(
		rows.map((r) => r.domain),
		['c.com', 'a.com']
	);
	assert.deepEqual(rows[1].candidates, [
		{ email: 'x@a.com', sources: ['footer'], url: '', onDomain: true, stopped: false },
	]);
	assert.equal(rows[1].report, 'https://site/es?report=r1');
	assert.equal(rows[0].report, '');
	assert.equal(rows[0].host, 'c.com');
	assert.equal(rows[0].lastError, 'Not public yet.');
});

test('the approvals list puts ready notices first and those without a Live Report last, with their badges', () => {
	const index = {
		reports: [
			{ id: 'u-a', host: 'a.com' },
			{ id: 'u-d', host: 'd.com' },
		],
	};
	const rows = notify.noticeRows(
		[
			{
				domain: 'a.com',
				status: 'pending',
				host: 'a.com',
				email: 'x@a.com',
				candidates: [{ email: 'x@a.com' }, { email: 'y@a.com' }],
				createdAt: '2026-10-25T09:00:00Z',
			},
			{
				domain: 'b.com',
				status: 'pending',
				host: 'b.com',
				email: 'x@b.com',
				createdAt: '2026-10-25T12:00:00Z',
				tries: 2,
				lastError: 'Not public yet.',
			},
			{ domain: 'c.com', status: 'pending', host: 'c.com', email: 'x@c.com', createdAt: '2026-10-25T11:00:00Z' },
			{ domain: 'd.com', status: 'pending', host: 'd.com', email: 'x@d.com', createdAt: '2026-10-25T10:00:00Z' },
		],
		null,
		{ index, unlisted: ['c.com'], stopped: new Set(['y@a.com']) }
	);
	assert.deepEqual(
		rows.map((r) => r.domain + ':' + r.state),
		['d.com:ready', 'a.com:ready', 'c.com:unlisted', 'b.com:waiting']
	);
	assert.deepEqual(
		rows[1].candidates.map((c) => c.email + (c.stopped ? ' stopped' : '')),
		['x@a.com', 'y@a.com stopped']
	);
	assert.equal(rows[3].tries, 2);
});

const social = require('../../functions/jarvis-social.js');

test("server: the social hub rules in functions are a byte copy of the hub page's", () => {
	assert.equal(
		fs.readFileSync(path.join(__dirname, '../../js/social-hub-admin.js'), 'utf8'),
		fs.readFileSync(path.join(__dirname, '../../functions/social-hub-admin.js'), 'utf8')
	);
});

test('social: each channel shows what is next, what went out last and what failed', () => {
	const now = Date.parse('2026-10-25T15:00:00Z');
	const buffer = {
		posts: {
			'b/one': [
				{ channel: 'linkedin', at: '2026-10-26T15:00:00Z', result: 'queued' },
				{ channel: 'x', at: '2026-10-24T15:00:00Z', result: 'sent', url: 'https://x.com/1' },
			],
			'b/two': [
				{ channel: 'linkedin', at: '2026-10-25T18:00:00Z', result: 'queued' },
				{ channel: 'x', at: '2026-10-23T15:00:00Z', result: 'failed' },
				{ channel: 'nope', at: '2026-10-26T15:00:00Z' },
			],
		},
	};
	const open = {
		posts: {
			'b/one': [
				{ channel: 'bluesky', at: '2026-10-24T15:01:00Z', result: 'sent', url: 'https://bsky.app/profile/q/post/1' },
				{ channel: 'mastodon', at: '2026-10-24T15:02:00Z', result: 'failed' },
			],
		},
	};
	const telegram = {
		posts: {
			'live/2026-10-24': [
				{ channel: 'telegram', at: '2026-10-24T18:38:14Z', result: 'sent', url: 'https://t.me/qalab_live/3' },
			],
		},
	};
	const reddit = {
		posts: {
			'live/2026-10-24': [
				{
					channel: 'reddit',
					at: '2026-10-24T16:20:05Z',
					result: 'sent',
					url: 'https://www.reddit.com/r/QALabLiveReports/comments/abc/x/',
				},
			],
			'live/2026-10-23': [
				{ channel: 'reddit', at: '2026-10-23T16:20:05Z', result: 'failed', error: 'Removed on Reddit (moderator)' },
			],
		},
	};
	const rows = social.byChannel([buffer, null, open, telegram, reddit], now, now - 7 * 86400000);
	assert.deepEqual(
		rows.map((r) => r.channel),
		[
			'linkedin',
			'x',
			'bluesky',
			'mastodon',
			'threads',
			'instagram',
			'instagram-story',
			'facebook',
			'youtube',
			'tiktok',
			'telegram',
			'reddit',
			'devto',
			'qiita',
		]
	);
	assert.deepEqual(
		[rows[11].name, rows[11].sent, rows[11].failed, rows[11].last.url],
		['Reddit', 1, 1, 'https://www.reddit.com/r/QALabLiveReports/comments/abc/x/']
	);
	assert.deepEqual(
		rows[0].next.map((n) => n.post),
		['b/two', 'b/one']
	);
	assert.equal(rows[0].scheduled, 2);
	assert.deepEqual([rows[1].sent, rows[1].failed, rows[1].last.url], [1, 1, 'https://x.com/1']);
	assert.deepEqual([rows[2].sent, rows[2].last.url, rows[3].failed], [1, 'https://bsky.app/profile/q/post/1', 1]);
	assert.deepEqual([rows[10].name, rows[10].sent, rows[10].last.post], ['Telegram', 1, 'live/2026-10-24']);
	assert.deepEqual(rows[10].numbers, {});
	assert.deepEqual([rows[12].name, rows[13].name], ['DEV', 'Qiita']);
});

test('social: each channel adds up the numbers of the posts it sent in the range', () => {
	const now = Date.parse('2026-11-05T15:00:00Z');
	const telegram = {
		posts: {
			'live/2026-11-04': [{ channel: 'telegram', at: '2026-11-04T18:38:14Z', result: 'sent' }],
			'live/2026-11-03': [{ channel: 'telegram', at: '2026-11-03T18:38:14Z', result: 'sent' }],
			'live/2026-10-01': [{ channel: 'telegram', at: '2026-10-01T18:38:14Z', result: 'sent' }],
		},
	};
	const reddit = { posts: { 'live/2026-11-04': [{ channel: 'reddit', at: '2026-11-04T16:20:05Z', result: 'sent' }] } };
	const metricsBook = {
		posts: {
			'live/2026-11-04': { telegram: { views: 12, likes: 2 }, reddit: { likes: 7, comments: 3 } },
			'live/2026-11-03': { telegram: { views: 30 } },
			'live/2026-10-01': { telegram: { views: 500 } },
		},
	};
	const rows = social.byChannel([telegram, reddit], now, now - 7 * 86400000, metricsBook);
	const by = Object.fromEntries(rows.map((r) => [r.channel, r.numbers]));
	assert.deepEqual(by.telegram, { views: 42, likes: 2 }, 'the post before the range is left out');
	assert.deepEqual(by.reddit, { likes: 7, comments: 3 });
	assert.deepEqual(by.linkedin, {});
});

test('social: Telegram members show the count now and the change since the range began, or a need line', () => {
	const since = Date.parse('2026-10-28T12:00:00Z');
	const history = [
		{ date: '2026-10-20', members: 10 },
		{ date: '2026-10-27', members: 14 },
		{ date: '2026-10-30', members: 18 },
		{ date: '2026-11-04', members: 25 },
	];
	const tg = social.telegramMembers(
		{ channels: { telegram: { chat: '@qalab_live', members: 25, at: '2026-11-04T15:00:00Z', history } } },
		since
	);
	assert.deepEqual([tg.members, tg.change, tg.from, tg.need], [25, 11, { date: '2026-10-27', members: 14 }, '']);
	assert.deepEqual(
		tg.history.map((p) => p.date),
		['2026-10-30', '2026-11-04']
	);
	const young = social.telegramMembers({ channels: { telegram: { members: 25, history: history.slice(2) } } }, since);
	assert.deepEqual([young.change, young.from.date], [7, '2026-10-30']);
	const first = social.telegramMembers({ channels: { telegram: { members: 25, history: history.slice(3) } } }, since);
	assert.deepEqual([first.change, first.from], [null, null]);
	assert.match(
		social.telegramMembers({ posts: {} }, since).need,
		/^Telegram members: .*no member count.*TELEGRAM_BOT_TOKEN repo secret and the TELEGRAM_CHANNEL repo variable/
	);
	assert.match(social.telegramMembers(null, since).need, /no member count/);
	assert.match(
		social.telegramMembers({ channels: { telegram: { skipped: 'no TELEGRAM_BOT_TOKEN secret', history: [] } } }, since)
			.need,
		/skipped it \(no TELEGRAM_BOT_TOKEN secret\)/
	);
	const failed = social.telegramMembers(
		{
			channels: {
				telegram: { members: 25, at: '2026-11-03T15:00:00Z', error: 'Telegram 403: bot is not a member', history },
			},
		},
		since
	);
	assert.equal(failed.members, 25);
	assert.match(
		failed.need,
		/showing the count from 2026-11-03 because the last run failed \(Telegram 403: bot is not a member\)/
	);
});

test("social: subreddit members come from the Reddit ledger like Telegram's, with a need line when missing or old", () => {
	const since = Date.parse('2026-10-28T12:00:00Z');
	const now = Date.parse('2026-11-04T18:00:00Z');
	const history = [
		{ date: '2026-10-27', members: 9 },
		{ date: '2026-11-04', members: 12 },
	];
	const rd = social.redditMembers(
		{ posts: {}, members: { chat: 'r/QALabLiveReports', members: 12, at: '2026-11-04T16:20:04.000Z', history } },
		since,
		now
	);
	assert.deepEqual(
		[rd.channel, rd.members, rd.change, rd.from, rd.need],
		['r/QALabLiveReports', 12, 3, { date: '2026-10-27', members: 9 }, '']
	);
	assert.match(
		social.redditMembers({ posts: {} }, since, now).need,
		/^Reddit members: the Reddit ledger has no member count yet\. .*reddit-live\.yml/
	);
	assert.equal(social.redditMembers(null, since, now).members, null);
	const old = social.redditMembers(
		{ posts: {}, members: { members: 12, at: '2026-11-01T16:20:04.000Z', history } },
		since,
		now
	);
	assert.equal(old.members, 12);
	assert.match(old.need, /showing the count from 2026-11-01, more than two days old/);
});

test('social: Jarvis can start the Bluesky and Mastodon poster with the Buffer and Page ones, and watches the Reddit app', () => {
	assert.deepEqual(
		social.WORKFLOWS.map((w) => w.file),
		['buffer-batch.yml', 'buffer-media-scout.yml', 'facebook-page.yml', 'open-social.yml', 'reddit-live.yml']
	);
	assert.deepEqual(
		social.WORKFLOWS.filter((w) => !w.watch).map((w) => w.file),
		['buffer-batch.yml', 'buffer-media-scout.yml', 'facebook-page.yml', 'open-social.yml']
	);
	social.WORKFLOWS.forEach((w) =>
		assert.ok(fs.existsSync(path.join(__dirname, '../../.github/workflows', w.file)), w.file)
	);
});

test("social: each proposal carries its card image as https, the round-up's site path made absolute (#2248)", () => {
	assert.equal(
		social.cardImage('assets/social/sweep-roundup/2026-11-02.jpg'),
		'https://carlosandmunoz.com/assets/social/sweep-roundup/2026-11-02.jpg'
	);
	assert.equal(social.cardImage('/assets/social/a.jpg'), 'https://carlosandmunoz.com/assets/social/a.jpg');
	assert.equal(social.cardImage('https://cdn.example/card.png'), 'https://cdn.example/card.png');
	[
		'',
		null,
		undefined,
		'http://cdn.example/card.png',
		'data:image/png;base64,AAAA',
		'javascript:alert(1)',
		'https://x.co/' + 'a'.repeat(1000),
	].forEach((v) => assert.equal(social.cardImage(v), '', String(v).slice(0, 40)));
	const live = social.state({ json: JSON.stringify({ version: 1, edits: {}, items: [] }) });
	const rows = social.pending(
		[
			{
				id: '675190976b59',
				title: 'Sweep round-up',
				url: 'https://carlosandmunoz.com/r',
				image: 'assets/social/sweep-roundup/2026-11-02.jpg',
				score: 9,
			},
			{ id: 'bbbbbb123456', title: 'No card', url: 'https://blog.example/x', score: 3 },
		],
		live
	);
	assert.deepEqual(
		rows.map((r) => r.image),
		['https://carlosandmunoz.com/assets/social/sweep-roundup/2026-11-02.jpg', '']
	);
});

test('social: the web panel shows the card and swaps a failed one for a note (#2248)', () => {
	const js = fs.readFileSync(path.join(__dirname, '../../js/admin-jarvis.js'), 'utf8');
	const panel = js.slice(js.indexOf('function socialProposalsPanel'), js.indexOf('async function decideSocial'));
	assert.match(panel, /\$\{proposalCard\(p\)\}/);
	assert.match(
		js,
		/root\.addEventListener\(\s*['"]error['"],[\s\S]{0,200}img\[data-card\][\s\S]{0,120}brokenCards\.add/
	);
	const kt = fs.readFileSync(
		path.join(__dirname, '../../android/app/src/main/java/com/carlosandmunoz/jarvis/ui/Social.kt'),
		'utf8'
	);
	assert.match(kt, /ProposalCard\(p\.str\("image"\)/);
});

test('social: approving a proposal adds the hub item and the decision; dismissing only records it', () => {
	const p = {
		id: 'abcdef123456',
		title: 'Playwright 2.0 ships',
		url: 'https://blog.example/pw2',
		source: 'Example',
		author: 'Ana',
		date: '2026-10-20',
		topic: 'testing',
		lang: 'en',
		summary: 'Big release.',
		score: 9,
	};
	const other = { id: 'bbbbbb123456', title: 'Older', url: 'https://blog.example/old', score: 3 };
	const live = social.state({ json: JSON.stringify({ version: 1, edits: {}, items: [] }) });
	assert.deepEqual(
		social.pending([other, p], live).map((x) => x.id),
		[p.id, other.id]
	);
	const next = social.decide(live, p, 'approved', '2026-10-25');
	assert.equal(next.decisions[p.id], 'approved');
	assert.equal(next.items.length, 1);
	assert.equal(next.items[0].id, 'pick/playwright-2-0-ships');
	assert.equal(next.items[0].url, p.url);
	assert.deepEqual(
		social.pending([other, p], next).map((x) => x.id),
		[other.id]
	);
	const dropped = social.decide(next, other, 'dismissed', '2026-10-25');
	assert.equal(dropped.items.length, 1);
	assert.equal(dropped.decisions[other.id], 'dismissed');
	assert.throws(() => social.decide(live, { id: 'bad' }, 'approved', '2026-10-25'), /no longer/);
	assert.throws(() => social.decide(live, p, 'maybe', '2026-10-25'), /approved or dismissed/);
	assert.equal(social.state({ json: '{not json' }).items.length, 0);
});

test('rerunCi re-runs the failed jobs of the newest failed run on main, and says when the token cannot (#1695)', async () => {
	const calls = [];
	const workflows = {
		workflows: [
			{ id: 1, name: 'Buffer batch queue' },
			{ id: 2, name: 'Deploy' },
		],
	};
	const runs = {
		1: {
			workflow_runs: [
				{ id: 11, name: 'Buffer batch queue', status: 'completed', conclusion: 'skipped' },
				{ id: 10, name: 'Buffer batch queue', status: 'completed', conclusion: 'cancelled' },
				{
					id: 9,
					name: 'Buffer batch queue',
					status: 'completed',
					conclusion: 'failure',
					html_url: 'https://github.com/r/9',
				},
			],
		},
		2: {
			workflow_runs: [
				{ id: 7, name: 'Deploy', status: 'completed', conclusion: 'success', html_url: 'https://github.com/r/7' },
			],
		},
	};
	const route = (url) =>
		/actions\/workflows\?/.test(url)
			? json(workflows)
			: json(runs[(/workflows\/(\d+)\/runs\?branch=main/.exec(url) || [])[1]] || {});
	const fetchOk = async (url, opts) => {
		calls.push([url, (opts || {}).method || 'GET']);
		return /rerun-failed-jobs/.test(url) ? json({}, 201) : route(url);
	};
	const out = await jarvis.rerunCi(fetchOk, 't', 'Buffer batch queue');
	assert.equal(out.run, 9, 'the newest run that was not cancelled or skipped (#2775)');
	assert.match(calls[1][0], /actions\/workflows\/1\/runs\?branch=main&status=completed/);
	assert.match(calls[2][0], /actions\/runs\/9\/rerun-failed-jobs$/);
	assert.equal(calls[2][1], 'POST');
	assert.equal((await jarvis.rerunCi(fetchOk, 't', 'Deploy', { prs: false })).already, 'success');
	await assert.rejects(() => jarvis.rerunCi(fetchOk, 't', 'Nope'), /No finished run/);
	const fetchNo = async (url) =>
		/rerun-failed-jobs/.test(url) ? json({ message: 'Resource not accessible' }, 403) : route(url);
	await assert.rejects(() => jarvis.rerunCi(fetchNo, 't', 'Buffer batch queue'), /Actions: write/);
	await assert.rejects(() => jarvis.rerunCi(fetchOk, '', 'Deploy'), /No GitHub token/);
});

test('rerunCi re-runs the failed main run the briefing shows red, past newer skipped runs (#2775)', async () => {
	const posts = [];
	const runs = {
		workflow_runs: [
			{ id: 3, name: 'Studio issue_comment', status: 'completed', conclusion: 'skipped' },
			{ id: 2, name: 'Studio issue_comment', status: 'completed', conclusion: 'skipped' },
			{ id: 1, name: 'Studio mail render', status: 'completed', conclusion: 'failure', html_url: 'u/1' },
		],
	};
	const fetchFake = async (url, opts) => {
		if ((opts || {}).method === 'POST') {
			posts.push(url);
			return json({}, 201);
		}
		return json(/actions\/workflows\?/.test(url) ? { workflows: [{ id: 4, name: 'Studio render' }] } : runs);
	};
	const out = await jarvis.rerunCi(fetchFake, 't', 'Studio render');
	assert.equal(out.already, undefined);
	assert.equal(out.run, 1);
	assert.deepEqual(
		posts.map((url) => url.replace(/^.*actions\//, '')),
		['runs/1/rerun-failed-jobs']
	);
});

test('stalePrs keeps open, non-draft PRs whose newest run at their head failed before main went green (#2245)', () => {
	const pr = (number, sha, draft) => ({
		number,
		title: 'PR ' + number,
		html_url: 'u/' + number,
		draft: !!draft,
		head: { sha },
	});
	const run = (id, sha, conclusion, at, status) => ({
		id,
		name: 'Tests',
		head_sha: sha,
		conclusion,
		status: status || 'completed',
		created_at: at,
	});
	const runs = [
		run(9, 'e', 'failure', '2026-11-02T12:00:00Z'),
		run(8, 'd', null, '2026-11-02T08:00:00Z', 'in_progress'),
		run(7, 'c', 'success', '2026-11-02T07:00:00Z'),
		run(6, 'a', 'cancelled', '2026-11-02T06:00:00Z'),
		run(5, 'a', 'failure', '2026-11-02T05:00:00Z'),
		run(4, 'f', 'failure', '2026-11-02T05:00:00Z'),
		run(3, 'd', 'failure', '2026-11-02T04:00:00Z'),
	];
	const pulls = [pr(1, 'a'), pr(2, 'c'), pr(3, 'd'), pr(4, 'e'), pr(5, 'f', true), pr(6, 'old')];
	assert.deepEqual(jarvis.stalePrs(pulls, runs, 'Tests', '2026-11-02T10:00:00Z'), [
		{ number: 1, title: 'PR 1', url: 'u/1', run: 5 },
	]);
	assert.deepEqual(jarvis.stalePrs(pulls, runs, 'Lint', '2026-11-02T10:00:00Z'), []);
});

test('rerunCi on a green main closes and reopens the stale PRs, spaced, skipping conflicts and keeping the cap (#2245)', async () => {
	const calls = [],
		slept = [];
	const mainRuns = {
		workflow_runs: [
			{
				id: 50,
				name: 'E2E',
				status: 'completed',
				conclusion: 'success',
				workflow_id: 11,
				created_at: '2026-11-02T10:00:00Z',
				html_url: 'https://github.com/r/50',
			},
		],
	};
	const prRuns = {
		workflow_runs: [1, 2, 3, 4].map((n) => ({
			id: 100 + n,
			workflow_id: 11,
			name: 'E2E',
			head_sha: 's' + n,
			status: 'completed',
			conclusion: 'failure',
			created_at: '2026-11-02T09:00:00Z',
		})),
	};
	const pulls = [1, 2, 3, 4].map((n) => ({
		number: n,
		title: 'PR ' + n,
		html_url: 'u/' + n,
		draft: false,
		head: { sha: 's' + n },
	}));
	const looks = {};
	const mergeable = (n) => (n === 2 ? false : n === 3 && (looks[n] = (looks[n] || 0) + 1) === 1 ? null : true);
	const fetchFake = async (url, opts) => {
		const method = (opts || {}).method || 'GET';
		calls.push(
			method +
				' ' +
				url.replace('https://api.github.com/repos/kaanmuar/kaanmuar.github.io/', '') +
				(opts && opts.body ? ' ' + opts.body : '')
		);
		if (/actions\/workflows\?/.test(url)) return json({ workflows: [{ id: 11, name: 'E2E' }] });
		if (/actions\/workflows\/11\/runs\?branch=main/.test(url)) return json(mainRuns);
		if (/actions\/workflows\/11\/runs\?per_page/.test(url)) return json(prRuns);
		if (/pulls\?state=open/.test(url)) return json(pulls);
		const n = Number((/pulls\/(\d+)$/.exec(url) || [])[1]);
		if (method === 'PATCH') return json({}, 200);
		return json({ number: n, state: 'open', mergeable: mergeable(n) });
	};
	const budget = { left: 3, until: Infinity, seen: new Set() };
	const out = await jarvis.rerunCi(fetchFake, 't', 'E2E', {
		budget,
		sleep: async (ms) => {
			slept.push(ms);
		},
	});
	assert.deepEqual(out.prs.refreshed, [1, 3]);
	assert.deepEqual(out.prs.conflicts, [2]);
	assert.deepEqual(out.prs.left, [4]);
	assert.equal(
		out.note,
		'Closed and reopened #1, #3. Skipped for conflicts with main: #2. Left for the next click: #4.'
	);
	assert.deepEqual(
		calls.filter((c) => c.startsWith('PATCH')),
		[
			'PATCH pulls/1 {"state":"closed"}',
			'PATCH pulls/1 {"state":"open"}',
			'PATCH pulls/3 {"state":"closed"}',
			'PATCH pulls/3 {"state":"open"}',
		]
	);
	assert.deepEqual(
		slept,
		[1000, 3000, 3000, 2000, 1000],
		'1 s between close and reopen, 3 s between PRs, 2 s for a second mergeability look'
	);
	assert.ok(!calls.some((c) => /rerun-failed-jobs/.test(c)), "a PR's jobs are never re-run");

	const noPrs = await jarvis.rerunCi(fetchFake, 't', 'E2E', { prs: false });
	assert.equal(noPrs.already, 'success');
	assert.equal(noPrs.prs, undefined);
});

test('refreshPr retries a failed reopen once and says loudly when a PR stays closed (#2245)', async () => {
	let opens = 0;
	const fetchFake = (fail) => async (url, opts) => {
		if ((opts || {}).method !== 'PATCH') return json({ state: 'open', mergeable: true });
		if (/"open"/.test(opts.body)) {
			opens += 1;
			return json({}, opens <= fail ? 502 : 200);
		}
		return json({}, 200);
	};
	const sleep = async () => {};
	assert.deepEqual(await jarvis.refreshPr(fetchFake(1), 't', 7, { sleep }), { number: 7, refreshed: true });
	opens = 0;
	await assert.rejects(() => jarvis.refreshPr(fetchFake(2), 't', 7, { sleep }), /#7 is closed and did not reopen/);
	const refused = async (url, opts) =>
		(opts || {}).method === 'PATCH' ? json({}, 403) : json({ state: 'open', mergeable: true });
	await assert.rejects(() => jarvis.refreshPr(refused, 't', 7, { sleep }), /Pull requests: write/);
});

test('rerunCi with rerunMain false refuses while main is red (scripts/refresh-prs.sh, #2245)', async () => {
	const runs = {
		workflow_runs: [
			{ id: 9, name: 'E2E', status: 'completed', conclusion: 'failure', html_url: 'https://github.com/r/9' },
		],
	};
	const posts = [];
	const fetchFake = async (url, opts) => {
		if ((opts || {}).method === 'POST') posts.push(url);
		return json(/actions\/workflows\?/.test(url) ? { workflows: [{ id: 3, name: 'E2E' }] } : runs);
	};
	await assert.rejects(
		() => jarvis.rerunCi(fetchFake, 't', 'E2E', { rerunMain: false }),
		/E2E is failure on main .*fix main before refreshing PRs/
	);
	assert.deepEqual(posts, []);
});

test('rerunCi finds CodeQL and Studio render by the workflow names the CI rows show, not their run-names (#2287)', async () => {
	const workflows = {
		workflows: [
			{ id: 3, name: 'CodeQL', state: 'active' },
			{ id: 4, name: 'Studio render', state: 'active' },
		],
	};
	const calls = [];
	const fake = (mainConclusion) => async (url, opts) => {
		const method = (opts || {}).method || 'GET';
		calls.push(method + ' ' + url.replace('https://api.github.com/repos/kaanmuar/kaanmuar.github.io/', ''));
		if (/actions\/workflows\?/.test(url)) return json(workflows);
		if (/actions\/workflows\/3\/runs\?branch=main/.test(url))
			return json({
				workflow_runs: [
					{
						id: 30,
						workflow_id: 3,
						name: 'Push on main',
						event: 'dynamic',
						status: 'completed',
						conclusion: mainConclusion,
						created_at: '2026-11-02T10:00:00Z',
						html_url: 'u/30',
					},
				],
			});
		if (/actions\/workflows\/3\/runs\?per_page/.test(url))
			return json({
				workflow_runs: [
					{
						id: 31,
						workflow_id: 3,
						name: 'PR #1',
						event: 'dynamic',
						head_sha: 's1',
						status: 'completed',
						conclusion: 'failure',
						created_at: '2026-11-02T09:00:00Z',
					},
					{
						id: 30,
						workflow_id: 3,
						name: 'Push on main',
						event: 'dynamic',
						head_sha: 'm',
						status: 'completed',
						conclusion: mainConclusion,
						created_at: '2026-11-02T10:00:00Z',
					},
				],
			});
		if (/pulls\?state=open/.test(url))
			return json([{ number: 1, title: 'PR 1', html_url: 'u/1', draft: false, head: { sha: 's1' } }]);
		if (method === 'PATCH' || method === 'POST') return json({}, 200);
		return json({ number: 1, state: 'open', mergeable: true });
	};
	await jarvis.rerunCi(fake('failure'), 't', 'CodeQL', { sleep: async () => {} });
	assert.ok(calls.includes('POST actions/runs/30/rerun-failed-jobs'), calls.join('\n'));
	const green = await jarvis.rerunCi(fake('success'), 't', 'CodeQL', { sleep: async () => {} });
	assert.deepEqual(green.prs.refreshed, [1], 'a PR whose CodeQL run is dynamic and named PR #1 is refreshed');

	const fetch = async (url) => {
		if (/actions\/workflows\?/.test(url)) return json(workflows);
		if (/actions\/workflows\/4\/runs\?branch=main/.test(url))
			return json({
				workflow_runs: [
					{
						id: 40,
						workflow_id: 4,
						name: 'Studio push',
						status: 'completed',
						conclusion: 'success',
						created_at: '2026-11-02T10:00:00Z',
					},
				],
			});
		if (/actions\/workflows\/\d+\/runs/.test(url)) return json({ workflow_runs: [] });
		if (/actions\/runs\?event=pull_request/.test(url))
			return json({
				workflow_runs: [
					{
						id: 41,
						workflow_id: 4,
						name: 'Studio pull_request',
						head_sha: 's1',
						status: 'completed',
						conclusion: 'failure',
						created_at: '2026-11-02T09:00:00Z',
					},
				],
			});
		if (/actions\/runs/.test(url))
			return json({
				workflow_runs: [
					{
						id: 40,
						workflow_id: 4,
						name: 'Studio push',
						status: 'completed',
						conclusion: 'success',
						created_at: '2026-11-02T10:00:00Z',
					},
				],
			});
		if (/pulls\?state=open/.test(url))
			return json([{ number: 1, title: 'PR 1', html_url: 'u/1', draft: false, head: { sha: 's1' } }]);
		if (/search/.test(url)) return json({ total_count: 0, items: [] });
		return json([]);
	};
	const out = await jarvis.github(fetch, 'token', { now: NOW.getTime() });
	assert.deepEqual(
		out.ci.map((run) => run.name),
		['Studio render']
	);
	assert.deepEqual(
		out.prsStale.map((w) => [w.workflow, w.prs.map((pr) => pr.number)]),
		[['Studio render', [1]]]
	);
});

test('decideRatings approves or rejects pending ratings only, and briefItems lists them without test senders', async () => {
	const store = {
		r1: { status: 'pending', name: 'Ana', email: 'ana@real.co', rating: 5, comment: 'Great', createdAt: daysAgo(1) },
		r2: { status: 'approved', email: 'b@real.co' },
		r3: { status: 'pending', email: 'qa@example.com', rating: 1, createdAt: daysAgo(2) },
	};
	const db = {
		collection: () => ({
			doc: (id) => ({
				get: async () => ({ exists: !!store[id], data: () => store[id] }),
				update: async (change) => {
					Object.assign(store[id], change);
				},
			}),
			where: () => ({
				limit: () => ({
					get: async () => ({
						docs: Object.keys(store)
							.filter((id) => store[id].status === 'pending')
							.map((id) => ({ id, data: () => store[id] })),
					}),
				}),
			}),
		}),
	};
	const listed = await jarvis.briefItems(db, { list: 'ratings', days: 7, now: NOW.getTime() });
	assert.deepEqual(
		listed.rows.map((r) => r.id),
		['r1']
	);
	assert.equal(listed.rows[0].text, 'Great');
	const out = await jarvis.decideRatings(db, { ids: ['r1', 'r2', '../bad'], decision: 'approved-anon' });
	assert.deepEqual([out.done, out.skipped], [1, 1]);
	assert.deepEqual([store.r1.status, store.r1.isAnonymous], ['approved', true]);
	assert.equal(store.r2.isAnonymous, undefined, 'an approved rating is left alone');
	await assert.rejects(() => jarvis.decideRatings(db, { ids: ['r3'], decision: 'maybe' }), /Approve or reject/);
});

const marketingSrc = require('../../functions/jarvis-marketing.js');

test('marketing (#1722): campaigns read their week, sequence, language, region, window and the first send day', () => {
	assert.deepEqual(marketingSrc.parseName('W1 E-pt Brazil'), {
		week: 'W1',
		sequence: 'E',
		lang: 'pt',
		region: 'Brazil',
	});
	assert.deepEqual(marketingSrc.parseName('Newsletter'), { week: '', sequence: '', lang: '', region: '' });
	assert.deepEqual(marketingSrc.parseName('Agency buy-click HTML'), {
		week: 'Agency',
		sequence: 'Agency',
		lang: 'multi',
		region: 'Worldwide',
	});
	assert.equal(
		marketingSrc.windowOf({
			schedules: [
				{
					timing: { from: '08:00', to: '10:30' },
					days: { 0: false, 2: true, 3: true, 4: true },
					timezone: 'America/Bogota',
				},
			],
		}),
		'Tue-Thu 08:00-10:30 America/Bogota'
	);
	assert.equal(marketingSrc.windowOf({ schedules: [{ days: { 1: true, 3: true } }] }), 'Mon, Wed');
	const sched = (start) => ({ start_date: start, schedules: [] });
	const out = marketingSrc.campaignRows(
		[
			{
				id: 'a',
				name: 'W1 B-es Americas',
				status: 0,
				campaign_schedule: sched('2026-11-10'),
				sequences: [{ steps: [1, 2, 3] }],
			},
			{ id: 'b', name: 'W1 E-pt Brazil', status: 1, campaign_schedule: sched('2026-11-03') },
			{ id: 'c', name: 'W0 A-en UK', status: 3, campaign_schedule: sched('2026-10-01') },
		],
		[{ campaign_id: 'b', leads_count: 5, emails_sent_count: 9, reply_count_unique: 2 }],
		NOW.getTime()
	);
	assert.equal(out.firstStart, '2026-11-03');
	assert.equal(out.leads, 5);
	assert.equal(out.steps, 3);
	assert.deepEqual(
		out.rows.find((r) => r.id === 'b') && [
			out.rows.find((r) => r.id === 'b').status,
			out.rows.find((r) => r.id === 'b').sent,
			out.rows.find((r) => r.id === 'b').replies,
		],
		['active', 9, 2]
	);
	assert.deepEqual(out.byLang.map((r) => r.label).sort(), ['en', 'es', 'pt']);
	assert.deepEqual(
		out.byStatus.find((r) => r.label === 'completed'),
		{ label: 'completed', value: 1 }
	);
});

// Instantly answers leads/list a page at a time and campaigns/analytics only for campaigns with activity.
function instantlyFake(campaigns, leads, acted) {
	return async (url, init) => {
		const path = url.replace('https://api.instantly.ai/api/v2/', '');
		let body = {};
		if (path === 'campaigns?limit=100') body = { items: campaigns };
		else if (path === 'campaigns/analytics') body = [];
		else if (path === 'leads/list') {
			const after = JSON.parse(init.body).starting_after;
			const from = after ? Number(after) : 0;
			body = {
				items: leads.slice(from, from + 100),
				next_starting_after: from + 100 < leads.length ? String(from + 100) : undefined,
			};
		} else if (/\/activate$/.test(path)) {
			const id = path.split('/')[1];
			acted.push(id);
			campaigns.find((c) => c.id === id).status = 1;
		} else if (/^campaigns\/[^/]+$/.test(path)) body = campaigns.find((c) => c.id === path.split('/')[1]);
		return { ok: true, json: async () => body };
	};
}

test('marketing (#2475): leads come from the leads list, and Jarvis launches only drafts with leads, steps, a mailbox and a start within a week', async () => {
	const id = (n) => n + '0000000-0000-4000-8000-000000000000';
	const camp = (n, name, status, start, extra) =>
		Object.assign(
			{
				id: id(n),
				name,
				status,
				campaign_schedule: { start_date: start, schedules: [] },
				sequences: [{ steps: [1, 2, 3] }],
				email_list: ['carlos@qalabreview.com'],
			},
			extra || {}
		);
	const campaigns = [
		camp(1, 'W1 F-es Americas', 0, '2026-11-01'),
		camp(2, 'W1 D-en Europe', 0, '2026-11-01'),
		camp(3, 'W1 A-en US', 1, '2026-11-01'),
		camp(4, 'W2 A-en US', 0, '2026-11-20'),
		camp(5, 'W1 F-en US', 0, '2026-11-01', { email_list: [] }),
		camp(6, 'W1 E-en US', 0, '2026-11-01', { sequences: [] }),
	];
	const leads = [];
	for (let i = 0; i < 150; i++) leads.push({ campaign: id(1) });
	[3, 4, 5, 6].forEach((n) => leads.push({ campaign: id(n) }));
	const acted = [];
	const ctx = { fetch: instantlyFake(campaigns, leads, acted), env: { INSTANTLY_API_KEY: 'k' }, now: NOW.getTime() };
	const counts = await marketingSrc.leadCounts(ctx);
	assert.equal(counts[id(1)], 150, 'every page is counted');
	const rows = marketingSrc.campaignRows(campaigns, [], ctx.now, counts).rows;
	assert.deepEqual(
		rows.map((r) => [r.name, r.leads]).filter((r) => r[1]),
		[
			['W1 A-en US', 1],
			['W1 E-en US', 1],
			['W1 F-en US', 1],
			['W1 F-es Americas', 150],
			['W2 A-en US', 1],
		]
	);
	assert.deepEqual(
		(await marketingSrc.launchReady(ctx)).map((r) => [r.name, r.leads]),
		[['W1 F-es Americas', 150]]
	);
	const res = await marketingSrc.launch(ctx, [id(1), id(2), id(3)]);
	assert.deepEqual(acted, [id(1)]);
	assert.deepEqual(res.launched, ['W1 F-es Americas']);
	assert.deepEqual(res.left, [
		'W1 D-en Europe: no longer ready (0 leads, 3 steps, start 2026-11-01)',
		'W1 A-en US: already active',
	]);
});

test('marketing (#1722): follow-up notes count sent and stopped per day, and prospects split by country and segment', () => {
	const notes = marketingSrc.noteRows(
		[
			{ status: 'follow-note', email: 'A@x.com', kind: 'return', scene: 'free', createdAt: daysAgo(1).toISOString() },
			{ status: 'follow-note', email: 'a@x.com', kind: 'return', scene: 'paid', createdAt: daysAgo(2).toISOString() },
			{ status: 'follow-stop', email: 'b@x.com', createdAt: daysAgo(1).toISOString() },
			{ status: 'follow-note', email: 'c@x.com', kind: 'old', createdAt: daysAgo(40).toISOString() },
		],
		{ now: NOW.getTime(), days: 7 }
	);
	assert.deepEqual([notes.sent, notes.stopped, notes.people], [2, 1, 1]);
	assert.equal(
		notes.daily.reduce((n, d) => n + d.sent, 0),
		2
	);
	assert.deepEqual(notes.byKind, [{ label: 'return', value: 2 }]);
	const pros = marketingSrc.prospectRows({
		hosts: [
			{ host: 'a.co', cc: 'co', sector: 'university' },
			{ host: 'b.co', cc: 'co', sector: 'tvet' },
			{ host: 'c.mx', cc: 'mx' },
		],
	});
	assert.deepEqual(pros.byCountry, [
		{ label: 'CO', value: 2 },
		{ label: 'MX', value: 1 },
	]);
	assert.equal(pros.bySegment.find((r) => r.label === 'other').value, 1);
});

test('marketing (#1722): pause or activate checks the id and action, and block takes only an email or a domain', async () => {
	const calls = [];
	const ctx = {
		env: { INSTANTLY_API_KEY: 'k' },
		now: NOW.getTime(),
		fetch: async (url, init) => {
			calls.push([init.method || 'GET', url.replace('https://api.instantly.ai/api/v2/', ''), init.body]);
			return json(/\/campaigns\/[^/]+$/.test(url) ? { name: 'W1 B-es Americas', status: 1 } : {});
		},
	};
	const id = '11111111-2222-3333-4444-555555555555';
	assert.deepEqual(await marketingSrc.campaignAct(ctx, { id, action: 'activate' }), {
		id,
		name: 'W1 B-es Americas',
		status: 'active',
	});
	assert.deepEqual(
		calls.map((c) => c.slice(0, 2)),
		[
			['POST', 'campaigns/' + id + '/activate'],
			['GET', 'campaigns/' + id],
		]
	);
	await assert.rejects(marketingSrc.campaignAct(ctx, { id: '../accounts', action: 'pause' }), /campaign id/);
	await assert.rejects(marketingSrc.campaignAct(ctx, { id, action: 'delete' }), /Pause or activate/);
	await assert.rejects(marketingSrc.campaignAct({ env: {} }, { id, action: 'pause' }), /INSTANTLY_API_KEY/);
	assert.deepEqual(await marketingSrc.block(ctx, { value: ' No@Example.edu ' }), { blocked: 'no@example.edu' });
	assert.equal(JSON.parse(calls[calls.length - 1][2]).bl_value, 'no@example.edu');
	await assert.rejects(marketingSrc.block(ctx, { value: 'not an address' }), /email address or a domain/);
});

test("marketing (#1722): queued prospects append once, take the form's country and segment, and skip what the sweep refuses", async () => {
	const parsed = marketingSrc.prospectLines(
		'https://www.Uni.edu.co/admisiones, co, University\nshop.example.mx\ncasino.example.com, co\nlocalhost',
		{ cc: 'mx', sector: 'startup' }
	);
	assert.deepEqual(parsed.hosts, [
		{ host: 'www.uni.edu.co', cc: 'co', sector: 'university' },
		{ host: 'shop.example.mx', cc: 'mx', sector: 'startup' },
	]);
	assert.deepEqual(
		parsed.skipped.map((s) => s.why),
		['blocked', 'no host']
	);
	const docs = { 'url_review_sweep/outreach': { hosts: [{ host: 'uni.edu.co', cc: 'co', sector: 'university' }] } };
	const db = {
		collection: (name) => ({ doc: (id) => ({ path: name + '/' + id }) }),
		runTransaction: async (fn) =>
			fn({
				get: async (ref) => ({ data: () => docs[ref.path] }),
				set: (ref, value) => {
					docs[ref.path] = value;
				},
			}),
	};
	const out = await marketingSrc.queueProspects(
		db,
		{ hosts: 'uni.edu.co, co\nnew.edu.co', cc: 'co', sector: 'tvet' },
		NOW.getTime()
	);
	assert.deepEqual([out.added, out.already], [1, 1]);
	assert.deepEqual(
		docs['url_review_sweep/outreach'].hosts.map((h) => h.host),
		['uni.edu.co', 'new.edu.co']
	);
	await assert.rejects(marketingSrc.queueProspects(db, { hosts: 'nothing here' }, NOW.getTime()), /Nothing to add/);
});

test("the LinkedIn Send button copies the note line of the day's list (#2479)", () => {
	assert.equal(
		core.linkedinLine(
			{
				lines: [
					'Profile: [https://www.linkedin.com/in/ana](https://www.linkedin.com/in/ana)',
					'Note: Hola Ana, vi el sitio de la UPB.',
				],
			},
			'Note'
		),
		'Hola Ana, vi el sitio de la UPB.'
	);
	assert.equal(core.linkedinLine({ lines: ['note:   Hi Leo'] }, 'Note'), 'Hi Leo');
	assert.equal(core.linkedinLine({ lines: ['Profile: https://www.linkedin.com/in/leo'] }, 'Note'), '');
	assert.equal(core.linkedinLine({}, 'Note'), '');
	assert.equal(core.linkedinLine(null, 'Note'), '');
	assert.equal(
		core.linkedinLine({ lines: ['Check first: confirm the role.', 'Note: Hi'] }, 'Check first'),
		'confirm the role.'
	);
});

test('the web Jarvis reads no Firestore: it loads from the snapshot op the app reads (#2102)', () => {
	const src = ['admin-jarvis.js', 'admin-jarvis-push.js']
		.map((f) => fs.readFileSync(path.join(__dirname, '../../js', f), 'utf8'))
		.join('\n');
	assert.doesNotMatch(src, /firebase-firestore\.js|\bgetDocs?\(|\bonSnapshot\(|\bcollection\(db/);
	assert.match(src, /call\('snapshot'[,)]/);
	assert.doesNotMatch(src, /call\('rows'/);
	const index = fs.readFileSync(path.join(__dirname, '../../functions/index.js'), 'utf8');
	assert.doesNotMatch(index, /op === "rows"/);
	const sections = fs.readFileSync(path.join(__dirname, '../../functions/jarvis-snapshot.js'), 'utf8');
	const snapshot = sections.slice(sections.indexOf('function compose('), sections.indexOf('async function load('));
	['feed', 'socialHeat', 'reports', 'outreachVisits'].forEach((key) =>
		assert.match(snapshot, new RegExp('\\b' + key + '\\b'), key)
	);
});

test("the live feed and the social heat map come from the range's rows, newest first (#2102)", () => {
	const at = (h) => new Date(NOW.getTime() - h * 3600000);
	const events = [
		{ site: 'cv', kind: 'visit', createdAt: at(1), query: '?utm_source=linkedin' },
		{ site: 'cv', kind: 'export', name: 'pdf', createdAt: at(3) },
		{ site: 'lab', kind: 'visit', createdAt: at(5), query: '?utm_source=outreach&utm_campaign=w1' },
		{ site: 'studio', kind: 'visit', createdAt: at(6), referrerHost: 'www.google.com' },
	];
	const lines = core.feed({
		events,
		opens: [{ createdAt: at(2) }],
		reviews: [
			{
				createdAt: at(4).toISOString(),
				email: 'ana@shop.co',
				paid: true,
				requestedUrl: 'https://shop.example/?a=1&b=2',
				status: 'complete',
			},
			{ createdAt: at(4).toISOString(), email: 'ana@shop.co', status: 'checkout-open' },
		],
	});
	assert.deepEqual(
		lines.map((l) => l.text.split(':')[0]),
		['CV', 'URL Review', 'CV', 'URL Review', 'QA Lab', 'QA Studio']
	);
	assert.equal(lines[3].text, 'URL Review: paid review of shop.example/?a=1&b=2 (complete)');
	assert.equal(
		core.feed({
			reviews: [
				{
					createdAt: at(1).toISOString(),
					email: '',
					source: 'sweep',
					requestedUrl: 'https://big.example/',
					status: 'complete',
				},
			],
		})[0].text,
		'URL Review: our review of big.example/ (country sweep, complete)'
	);
	assert.ok(lines.every((l) => typeof l.at === 'string' && !Number.isNaN(Date.parse(l.at))));
	assert.equal(
		core.feed({ events: Array.from({ length: 50 }, (_, i) => ({ site: 'cv', kind: 'visit', createdAt: at(i + 1) })) })
			.length,
		18
	);
	const grid = core.socialHeat(events);
	assert.equal(
		grid.flat().reduce((a, b) => a + b, 0),
		2,
		'the LinkedIn and outreach visits, not Google or the export'
	);
});

test('the 3×1 / 3×2 / 3×3 plate: 2 on a phone and 3 wider unless saved; charts match on wide (#3984 / #4207)', () => {
	assert.equal(core.plateLevel(undefined, true), 2);
	assert.equal(core.plateLevel(undefined, false), 3);
	assert.equal(core.plateLevel(1, true), 1);
	assert.equal(core.plateLevel(2, false), 2);
	assert.equal(core.plateLevel(3, false), 3, 'saved 3 is the 3×3 plate');
	assert.equal(core.chartLevel(undefined, true), 1);
	assert.equal(core.chartLevel(undefined, false), 3);
	assert.equal(core.chartLevel(2, true), 2);
	const wrapped = core.plateWrap(
		'<p>Legend</p><svg class="jv-geo-map" viewBox="0 0 1 1"><g/></svg><svg class="jv-spark"></svg>'
	);
	assert.equal(wrapped.match(/jv-plate-strip/g).length, 1, 'only the map svg is wrapped, not a sparkline');
	assert.match(
		wrapped,
		/<p>Legend<\/p><div class="jv-plate-strip"><div class="jv-plate-inner"><svg class="jv-geo-map"/
	);
});
