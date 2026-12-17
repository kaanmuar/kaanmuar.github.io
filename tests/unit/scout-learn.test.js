'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Learn = require('../../functions/scout-learn');

const NOW = Date.parse('2026-11-22T18:00:00Z');

test('SCOUTS and ask cadences are defined', () => {
	assert.deepEqual(Learn.SCOUTS, [
		'tool',
		'engagement',
		'field-sweep',
		'trending',
		'hound',
		'buffer-media',
		'promoter',
		'agency-prospect',
		'live-reports',
		'pages-weight',
		'url-run',
		'repo-clones',
		'marketing-health',
		'destacadas',
	]);
	for (const scout of Learn.SCOUTS) assert.ok(Learn.ASK_EVERY_MS[scout] >= 86400000);
	assert.equal(Learn.normalizeScout('field'), 'field-sweep');
	assert.equal(Learn.normalizeScout('agency'), 'agency-prospect');
	assert.equal(Learn.normalizeScout('promoters'), 'promoter');
	assert.equal(Learn.normalizeScout('pages'), 'pages-weight');
	assert.equal(Learn.normalizeScout('url-run-scout'), 'url-run');
	assert.equal(Learn.normalizeScout('clones'), 'repo-clones');
	assert.equal(Learn.normalizeScout('marketing'), 'marketing-health');
	assert.equal(Learn.normalizeScout('linkedin-health'), 'marketing-health');
	assert.equal(Learn.normalizeScout('highlights'), 'destacadas');
	assert.equal(Learn.normalizeScout('ig-highlights'), 'destacadas');
});

test('tool learnFile asks about candidates with decision options (private)', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-learn-'));
	const prev = Learn.DIR;
	Learn.DIR = dir;
	try {
		const learned = Learn.learnFile(
			'tool',
			{ drift: 2, candidates: 3, traps: 1, flags: 1, corners: [{ id: 'B', name: 'GEO', usable: 3, traps: 1 }] },
			NOW
		);
		assert.equal(learned.slice.scout, 'tool');
		assert.equal(learned.slice.runs, 1);
		assert.equal(learned.private, true);
		assert.ok(learned.asked.some((q) => /candidates|drift/i.test(q.text)));
		assert.ok(learned.asked[0].options.some((o) => o.id === 'ticket'));
		assert.ok(learned.slice.odds.some((o) => o.id === 'usable-candidates'));
		assert.match(learned.markdown, /private/i);
		assert.ok(fs.existsSync(path.join(dir, 'tool.json')));
	} finally {
		Learn.DIR = prev;
	}
});

test('ask cadence suppresses new questions until the window passes', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-learn-'));
	const prev = Learn.DIR;
	Learn.DIR = dir;
	try {
		Learn.learnFile('engagement', { fresh: 1, drafted: 1, needs: ['Mac agent: not paired'] }, NOW);
		const again = Learn.learnFile(
			'engagement',
			{ fresh: 2, drafted: 6, needs: ['Mac agent: not paired'] },
			NOW + 3600000
		);
		assert.equal(again.asked.length, 0);
	} finally {
		Learn.DIR = prev;
	}
});

test('field-sweep and trending learnFile expand knowledge under their scopes', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-learn-'));
	const prev = Learn.DIR;
	Learn.DIR = dir;
	try {
		const field = Learn.learnFile('field-sweep', { proposed: 4, sources: 6, failedSources: 1 }, NOW);
		assert.ok(field.asked.some((q) => /field-sweep|source/i.test(q.text)));
		const trend = Learn.learnFile('trending', { drafts: 2, tags: 2 }, NOW);
		assert.ok(trend.asked.some((q) => /#3814|trending/i.test(q.text)));
	} finally {
		Learn.DIR = prev;
	}
});

test('promoter and agency-prospect learnFile stay human-gated (#4714 / #4641)', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-learn-'));
	const prev = Learn.DIR;
	Learn.DIR = dir;
	try {
		const promo = Learn.learnFile('promoter', { candidates: 8, reachable: 5, discovered: 3, langs: ['en', 'es'] }, NOW);
		assert.ok(promo.asked.some((q) => /promoter|reachable|intro/i.test(q.text)));
		assert.ok(promo.slice.exceptions.some((e) => e.id === 'human-gate-promoter'));
		assert.ok(promo.asked[0].id.startsWith('promoter:'));
		const agency = Learn.learnFile(
			'agency-prospect',
			{ added: 12, rows: 1300, metros: 4, withEmail: 400, sheetOk: true },
			NOW
		);
		assert.ok(agency.asked.some((q) => /agency|domains|metro/i.test(q.text)));
		assert.ok(agency.slice.odds.some((o) => o.id === 'sheet-growth'));
		assert.ok(agency.slice.exceptions.some((e) => e.id === 'no-auto-email'));
		assert.ok(agency.asked[0].id.startsWith('agency-prospect:'));
		assert.equal(Learn.normalizeScout(agency.asked[0].id.split(':')[0]), 'agency-prospect');
	} finally {
		Learn.DIR = prev;
	}
});

test('tool learnFile merges teach knowledge without a quiet-week lesson (#4839)', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-learn-'));
	const prev = Learn.DIR;
	Learn.DIR = dir;
	try {
		const learned = Learn.learnFile(
			'tool',
			{
				teach: true,
				drift: [
					{
						id: 'critical-css-deps',
						note: 'Critical CSS CI uses --deps (caret-stripped); local node_modules lag makes --check lie.',
					},
				],
				knowledge: [
					{
						key: 'ci:qa-review-lang-rebuild',
						text: 'After merging main that edits qa-review.html, always rebuild review langs before push.',
					},
				],
				flags: [{ id: 'arena-4839', note: 'Arena: plate>CSS, FACTS scrims, pin lab skin in Playwright.' }],
			},
			NOW
		);
		assert.ok(!learned.slice.lessons.some((l) => /Arsenal checked clean/i.test(l)));
		const keys = learned.state.knowledge.map((k) => k.key);
		assert.ok(keys.includes('ci:critical-css-deps'));
		assert.ok(keys.includes('ci:qa-review-lang-rebuild'));
		assert.ok(keys.includes('tool:flag:arena-4839'));
	} finally {
		Learn.DIR = prev;
	}
});

test('analyze is pure and jarvisSlice is bounded', () => {
	const a = Learn.analyze('tool', { drift: 0, candidates: 0 }, Learn.emptyState('tool'), NOW);
	assert.equal(a.askDue, true);
	assert.ok(a.lessons.some((l) => /clean|quiet|no new/i.test(l)));
	const slice = Learn.jarvisSlice(
		Object.assign(Learn.emptyState('tool'), { runs: 3, lessons: ['a', 'b'], openQuestions: [{ id: '1', text: 'q' }] })
	);
	assert.equal(slice.runs, 3);
	assert.equal(slice.openQuestions.length, 1);
});

test('board builds study stats and chart series (#4240)', () => {
	const scouts = [
		Learn.jarvisSlice(
			Object.assign(Learn.emptyState('tool'), {
				runs: 4,
				lessons: ['a', 'b'],
				odds: [{ id: 'usable-candidates', p: 0.7, claim: 'candidates may deserve a ticket' }],
				openQuestions: [{ id: 'tool:x', text: 'Ticket?' }],
				asked: [{ id: 'tool:y', option: 'ticket', status: 'answered', at: '2026-11-20T00:00:00Z' }],
			})
		),
		Learn.jarvisSlice(Object.assign(Learn.emptyState('engagement'), { runs: 2, lessons: ['c'], openQuestions: [] })),
	];
	const asked = [
		{ option: 'ticket', status: 'answered' },
		{ option: 'later', status: 'later' },
		{ option: 'skip', status: 'dismissed' },
	];
	const runs = [
		{ at: '2026-11-20T12:00:00Z', questions: [{ id: '1' }] },
		{ at: '2026-11-21T12:00:00Z', questions: [] },
		{ at: '2026-11-21T18:00:00Z', questions: [{ id: '2' }, { id: '3' }] },
	];
	const b = Learn.board(scouts, asked, runs);
	assert.equal(b.totals.runs, 6);
	assert.equal(b.totals.open, 1);
	assert.ok(b.runsByScout.some((r) => r.scout === 'tool' && r.value === 4));
	assert.ok(b.odds[0].value === 70);
	assert.ok(b.decisions.some((d) => d.label === 'ticket'));
	assert.equal(b.daily.length, 2);
	assert.ok(b.study.length >= 2);
	assert.match(b.study.join(' '), /open ask/i);
});

test('pages-weight learns size, the no-rerun exception, and asks to offload the heaviest group (#4740)', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-learn-'));
	const prev = Learn.DIR;
	Learn.DIR = dir;
	try {
		const learned = Learn.learnFile(
			'pages-weight',
			{
				level: 'warn',
				bytes: 900 * 1048576,
				pct: 88,
				top: 'media/social-posts/*/feed',
				topBytes: 500 * 1048576,
				perDay: 1048576,
				daysToGate: 80,
			},
			NOW
		);
		const slice = learned.slice;
		assert.equal(slice.scout, 'pages-weight');
		assert.match(
			slice.lessons[0],
			/^Pages artifact 900\.0 MB \(88% of 1 GiB\); heaviest media\/social-posts\/\*\/feed 500\.0 MB\.$/
		);
		assert.ok(slice.exceptions.some((e) => e.id === 'pages-no-rerun'));
		const q = slice.openQuestions.find((x) => x.id === 'pages-weight:offload:media/social-posts/*/feed');
		assert.ok(q);
		assert.deepEqual(
			q.options.map((o) => o.id),
			['offload', 'ticket', 'ignore', 'later']
		);
	} finally {
		Learn.DIR = prev;
	}
});

test('url-run learns a soft-403 and asks to fix (#5044)', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-learn-'));
	const prev = Learn.DIR;
	Learn.DIR = dir;
	try {
		const learned = Learn.learnFile(
			'url-run',
			{
				ok: false,
				level: 'soft-403',
				why: 'Soft preview failed: Forbidden',
				canary: 'https://example.com/',
				acted: 'filed issue #1',
			},
			NOW
		);
		const slice = learned.slice;
		assert.equal(slice.scout, 'url-run');
		assert.ok(slice.lessons.some((l) => /soft-403/i.test(l)));
		assert.ok(slice.exceptions.some((e) => e.id === 'url-run-example-canary'));
		const q = slice.openQuestions.find((x) => x.id === 'url-run:soft-403');
		assert.ok(q);
		assert.deepEqual(
			q.options.map((o) => o.id),
			['fix', 'ticket', 'ignore', 'later']
		);
	} finally {
		Learn.DIR = prev;
	}
});

test('marketing-health learns pool exhaustion and asks to refill or scrape (#5352)', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-learn-'));
	const prev = Learn.DIR;
	Learn.DIR = dir;
	try {
		const learned = Learn.learnFile(
			'marketing-health',
			{
				ok: false,
				level: 'exhausted',
				why: 'LinkedIn pool exhausted since 2026-11-17 · 21 empty working-day files · 103 company URLs',
				playbook: 'Scrape personal linkedin.com/in/ URLs for company-only rows.',
				emptyStreak: 21,
				companyUrls: 103,
				left: 0,
				items: 0,
				date: '2026-12-16',
			},
			NOW
		);
		const slice = learned.slice;
		assert.equal(slice.scout, 'marketing-health');
		assert.ok(slice.lessons.some((l) => /exhausted/i.test(l)));
		assert.ok(slice.exceptions.some((e) => e.id === 'linkedin-no-company-as-in'));
		const q = slice.openQuestions.find((x) => x.id === 'marketing-health:linkedin:exhausted');
		assert.ok(q);
		assert.deepEqual(
			q.options.map((o) => o.id),
			['refill-in', 'scrape-company', 'ignore', 'later']
		);
	} finally {
		Learn.DIR = prev;
	}
});

test('destacadas learns missing trays and asks remedia-live (#5380)', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-learn-'));
	const prev = Learn.DIR;
	Learn.DIR = dir;
	try {
		const learned = Learn.learnFile(
			'destacadas',
			{
				ok: false,
				user: 'qaurlreview',
				presentTrays: ['Comparar ES'],
				missingTrays: ['Comparar PT'],
				liveStories: 0,
				added: 0,
				unresolved: 2,
				errors: ['No live Story to create "Comparar PT"'],
			},
			NOW
		);
		const slice = learned.slice;
		assert.equal(slice.scout, 'destacadas');
		assert.ok(slice.lessons.some((l) => /Comparar PT|need attention/i.test(l)));
		assert.ok(slice.exceptions.some((e) => e.id === 'graph-fbid'));
		assert.ok(slice.knowledge.some((k) => k.key === 'destacadas:playbook'));
		const q = slice.openQuestions.find((x) => x.id === 'destacadas:remedia');
		assert.ok(q);
		assert.deepEqual(
			q.options.map((o) => o.id),
			['remedia-live', 'ticket', 'ignore', 'later']
		);
	} finally {
		Learn.DIR = prev;
	}
});

test('repo-clones learns Blindar hits without touching the tool scout (#4988)', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-learn-'));
	const prev = Learn.DIR;
	Learn.DIR = dir;
	try {
		const learned = Learn.learnFile(
			'repo-clones',
			{
				forkCount: 2,
				hitCount: 1,
				alertCount: 1,
				clones: [
					{
						score: 80,
						reasons: ['fingerprint'],
						repo: { full_name: 'evil/engine', html_url: 'https://github.com/evil/engine' },
					},
				],
				blindar: true,
			},
			NOW
		);
		const slice = learned.slice;
		assert.equal(slice.scout, 'repo-clones');
		assert.match(slice.lessons[0], /2 fork/);
		assert.ok(slice.exceptions.some((e) => e.id === 'repo-clones-human-gate'));
		const q = slice.openQuestions.find((x) => String(x.id).startsWith('repo-clones:alert:'));
		assert.ok(q);
		assert.deepEqual(
			q.options.map((o) => o.id),
			['ticket', 'ignore', 'later']
		);
		assert.equal(fs.existsSync(path.join(dir, 'tool.json')), false);
		assert.equal(fs.existsSync(path.join(dir, 'repo-clones.json')), true);
	} finally {
		Learn.DIR = prev;
	}
});
