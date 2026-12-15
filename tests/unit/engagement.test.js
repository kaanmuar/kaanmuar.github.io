// Social engagement (#1988): scoring, guardrails, the plan per post, caps, reply decisions, reports, and the
// scout run against an in-memory Firestore.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../functions/engagement.js');
const S = require('../../functions/engagement-sources.js');
const J = require('../../functions/jarvis-engagement.js');
const push = require('../../functions/jarvis-mail-push.js');
const { fakeDb } = require('./fixtures/fake-firestore.js');

const NOW = Date.parse('2026-11-01T22:00:00Z');
const hoursAgo = (h) => new Date(NOW - h * 3600000).toISOString();
const post = (o) =>
	Object.assign(
		{
			network: 'mastodon',
			id: 'https://x.social/1',
			url: 'https://x.social/@a/1',
			author: { handle: 'ana@x.social', name: 'Ana' },
			text: '',
			lang: 'en',
			createdAt: hoursAgo(2),
			isReply: false,
			metrics: { likes: 0, replies: 0, reposts: 0, views: 0 },
			tags: [],
		},
		o
	);
const scored = (o) => {
	const p = post(o);
	return Object.assign({ key: E.keyOf(p.network, p.id) }, p, E.score(p, NOW));
};

test('settings fill defaults, clamp numbers and merge a patch', () => {
	const s = E.settings(null);
	assert.equal(s.paused, false);
	assert.deepEqual(s.caps, { like: 75, repost: 19, follow: 19, reply: 19, join: 2 });
	assert.ok(s.competitors.includes('semrush'));
	assert.equal(E.settings({ caps: { like: -4, reply: 9999 } }).caps.like, 0);
	assert.equal(E.settings({ caps: { reply: 9999 } }).caps.reply, 500);
	const next = E.settingsPatch(s, { paused: true, caps: { reply: 5 }, competitors: 'acme, Foo\nbar' });
	assert.equal(next.paused, true);
	assert.equal(next.caps.reply, 5);
	assert.equal(next.caps.like, 75);
	assert.deepEqual(next.competitors, ['acme', 'foo', 'bar']);
	assert.throws(() => E.settingsPatch(s, {}), /Nothing to change/);
});

test('a saved competitor list keeps its own names and picks up defaults added later, but not removed ones', () => {
	const saved = E.settings({ competitors: ['Acme', 'semrush', 'moz'] });
	assert.deepEqual(saved.competitors.slice(0, 3), ['acme', 'semrush', 'moz']);
	['sucuri', 'wordfence', 'mxtoolbox', 'detectify', 'upguard'].forEach((name) =>
		assert.ok(saved.competitors.includes(name), name)
	);
	assert.equal(new Set(saved.competitors).size, saved.competitors.length);

	const posted = E.settingsPatch(saved, {
		competitors: saved.competitors.filter((c) => c !== 'moz' && c !== 'sucuri'),
	});
	assert.deepEqual(posted.competitorsDropped, ['moz', 'sucuri']);
	const reread = E.settings(posted);
	assert.ok(!reread.competitors.includes('moz') && !reread.competitors.includes('sucuri'));
	assert.ok(reread.competitors.includes('acme') && reread.competitors.includes('wordfence'));
	const post = (handle) => ({ author: { handle }, text: 'hello', createdAt: new Date().toISOString() });
	assert.notEqual(E.guard(post('Sucuri'), reread), 'competitor');
	assert.equal(E.guard(post('wordfence'), reread), 'competitor');

	const back = E.settings(E.settingsPatch(reread, { competitors: reread.competitors.concat('moz') }));
	assert.ok(back.competitors.includes('moz'));
	assert.deepEqual(back.competitorsDropped, ['sucuri']);
});

test("relevance counts our field's keywords and hashtags, and nothing else", () => {
	const r = E.relevance('Our #a11y audit: WCAG 2.2 contrast fails and the screen reader skips the menu');
	assert.equal(r.topic, 'Accessibility');
	assert.ok(r.hits >= 3);
	assert.ok(r.words.includes('screen readers'));
	assert.equal(E.relevance('Lovely sunset at the beach today').hits, 0);
	assert.equal(E.relevance('geography class').hits, 0);
	assert.equal(E.relevance('Core Web Vitals: INP is the new FID').topic, 'Performance');
});

test('score rises with engagement and falls with age', () => {
	const quiet = scored({ text: 'Playwright tip for flaky tests' });
	const busy = scored({ text: 'Playwright tip for flaky tests', metrics: { likes: 40, replies: 10, reposts: 8 } });
	const old = scored({
		text: 'Playwright tip for flaky tests',
		metrics: { likes: 40, replies: 10, reposts: 8 },
		createdAt: hoursAgo(40),
	});
	assert.ok(busy.score > quiet.score);
	assert.ok(busy.score > old.score);
	assert.ok(busy.trend > 0);
});

test('cyber field-sweep posts reach the scouts with their credit and never get an automatic reply (#3940)', () => {
	const FS = require('../../functions/engagement-field-sweep.js');
	const c = E.settings(null);
	const cve = FS.toPost(
		{
			id: 'abcabcabcabc',
			url: 'https://github.com/advisories/GHSA-xxxx-yyyy-zzzz',
			title: 'CVE-2026-1: Example flaw',
			summary: 'Example.',
			topic: 'Security',
			source: 'GitHub Advisories',
			date: new Date(NOW).toISOString().slice(0, 10),
			credit: 'GitHub Advisory Database (CC BY 4.0)',
			discoveryOnly: false,
		},
		NOW
	);
	assert.equal(cve.discoveryOnly, false);
	assert.equal(cve.credit, 'GitHub Advisory Database (CC BY 4.0)');
	assert.equal(E.guard(cve, c, NOW), 'discovery');
	assert.equal(
		E.postDoc(cve, null, { verdict: 'skip', skip: 'discovery', actions: [] }, NOW).credit,
		'GitHub Advisory Database (CC BY 4.0)'
	);
	assert.ok(
		!(
			'credit' in
			E.postDoc(Object.assign({}, cve, { credit: '' }), null, { verdict: 'skip', skip: 'discovery', actions: [] }, NOW)
		)
	);
});

test('guard leaves alone our own posts, competitors, sensitive news, hashtag spam and old posts', () => {
	const c = E.settings(null);
	assert.equal(E.guard(post({ author: { handle: 'carlosandmunoz@mastodon.social' } }), c, NOW), 'own');
	assert.equal(E.guard(post({ text: 'see carlosandmunoz.com' }), c, NOW), 'own');
	assert.equal(E.guard(post({ author: { handle: 'semrush', name: 'Semrush' } }), c, NOW), 'competitor');
	assert.equal(E.guard(post({ text: 'RIP to a legend #qa' }), c, NOW), 'sensitive');
	assert.equal(E.guard(post({ text: 'Election night SEO' }), c, NOW), 'sensitive');
	assert.equal(E.guard(post({ text: 'Broken images and dead internal links for weeks' }), c, NOW), '');
	assert.equal(E.guard(post({ text: 'x #a #b #c #d #e #f #g #h #i' }), c, NOW), 'spam');
	assert.equal(E.guard(post({ createdAt: hoursAgo(72) }), c, NOW), 'old');
});

test('Telegram soft-pull classifies chats, prefers pull replies, and leaves spam markets alone (#5133)', () => {
	const c = E.settings(null);
	const tg = (id, extra) =>
		scored(
			Object.assign(
				{
					network: 'telegram',
					id: id + '/1',
					url: 'https://t.me/' + id + '/1',
					author: { handle: id, name: id },
					text: 'How do you check accessibility in CI with Playwright?',
					metrics: { likes: 12, replies: 4, reposts: 0, views: 400 },
				},
				extra || {}
			)
		);
	assert.equal(E.telegramPull(tg('playwright')), 'pull');
	assert.equal(E.telegramPull(tg('software_testing_jobs', { text: 'QA job in Bangalore' })), 'listen');
	assert.equal(
		E.telegramPull(tg('topbacklinks', { author: { handle: 'topbacklinks', name: 'SEO Backlinks' } })),
		'avoid'
	);
	assert.equal(E.telegramChatId(tg('playwright')), 'playwright');
	assert.equal(
		E.guard(tg('topbacklinks', { author: { handle: 'topbacklinks', name: 'SEO Backlinks Marketplace' } }), c, NOW),
		'tg_spam'
	);

	const ai = { worth: 0.85, reply: 'We run axe in the same Playwright job.', lang: 'en', sentiment: 'positive' };
	const pullPost = tg('playwright');
	const pull = E.decide(pullPost, ai, c, {}, NOW, new Set());
	assert.equal(pull.actions.reply.status, 'waiting');
	assert.equal(pull.actions.reply.pull, 'pull');
	assert.ok(E.replyNeed(pullPost, c) < c.thresholds.reply);

	const job = tg('software_testing_jobs', { text: 'Hiring manual QA — DM resume' });
	assert.equal(E.telegramPull(job), 'listen');
	assert.equal(E.decide(job, ai, c, {}, NOW, new Set()).actions.reply, undefined, 'job chats get no soft reply');
	assert.equal(
		E.decide(job, Object.assign({}, ai, { asksForTool: true }), c, {}, NOW, new Set()).actions.reply.status,
		'waiting',
		'a tool ask in a job chat may still get a reply'
	);

	const prompt = E.aiPrompt([pullPost, job]);
	assert.match(prompt, /@qalab_live/);
	assert.match(prompt, /"pull":"pull"/);
	assert.match(prompt, /"pull":"listen"/);

	const listenHigh = Object.assign({}, job, { score: 5 });
	const pullModest = Object.assign({}, pullPost, { score: 2.5 });
	assert.deepEqual(
		E.forAi([listenHigh, pullModest], c, NOW).map((p) => E.telegramChatId(p)),
		['playwright', 'software_testing_jobs'],
		'pull chats sort ahead of listen when both clear the floor'
	);
});

test('parseAi keeps rows by id, strips links unless a tool was asked for, drops hashtags and cuts to the limit', () => {
	const a = scored({ id: 'a', text: 'SEO question' });
	const b = scored({ id: 'b', network: 'bluesky', text: 'Which tool checks WCAG?' });
	const long = 'x '.repeat(400);
	const text = JSON.stringify([
		{
			id: a.key,
			about: 'SEO',
			lang: 'EN',
			sentiment: 'positive',
			worth: 0.9,
			reply: 'Check the canonical first — see https://example.com/x and www.foo.com #seo',
		},
		{
			id: b.key,
			asksForTool: true,
			worth: 2,
			sentiment: 'weird',
			reply: 'Our free review at carlosandmunoz.com covers it. ' + long,
		},
		{ id: 'unknown', reply: 'ignored' },
	]);
	const out = E.parseAi('```json\n' + text + '\n```', [a, b]);
	assert.deepEqual(Object.keys(out).sort(), [a.key, b.key].sort());
	assert.equal(out[a.key].reply, 'Check the canonical first, see and');
	assert.equal(out[a.key].lang, 'en');
	assert.ok(out[b.key].reply.includes('carlosandmunoz.com'));
	assert.ok(out[b.key].reply.length <= 300);
	assert.equal(out[b.key].worth, 1);
	assert.equal(out[b.key].sentiment, 'neutral');
	assert.deepEqual(E.parseAi('not json', [a]), {});
});

test('decide plans likes, reposts and follows by score, waits on replies, and respects caps and pause', () => {
	const c = E.settings({ caps: { like: 1 } });
	const p = scored({
		text: 'Playwright and WCAG: accessibility testing in CI',
		metrics: { likes: 300, replies: 40, reposts: 60 },
	});
	assert.ok(p.score >= c.thresholds.follow, 'fixture scores high: ' + p.score);
	const ai = { worth: 0.8, reply: 'We run axe in the same Playwright job.', lang: 'en', sentiment: 'positive' };
	const used = {};
	const d = E.decide(p, ai, c, used, NOW, new Set());
	assert.equal(d.verdict, 'engage');
	assert.equal(d.actions.like.status, 'planned');
	assert.equal(d.actions.repost.status, 'planned');
	assert.equal(d.actions.follow.status, 'planned');
	assert.equal(d.actions.reply.status, 'waiting');
	assert.equal(d.actions.reply.expiresAt, new Date(NOW + E.REPLY_TTL).toISOString());
	assert.deepEqual(used.mastodon, { like: 1, repost: 1, follow: 1, reply: 1 });
	const again = E.decide(p, ai, c, used, NOW, new Set(['mastodon:ana@x.social']));
	assert.equal(again.actions.like.status, 'capped');
	assert.equal(again.actions.follow, undefined);
	const paused = E.decide(p, ai, E.settings({ paused: true }), {}, NOW, new Set());
	assert.equal(paused.verdict, 'watch');
	assert.equal(paused.actions.reply.status, 'paused');
});

test('the default thresholds act on the posts a live run scores, not only on viral ones (#2001)', () => {
	const c = E.settings({});
	const modest = scored({
		text: 'How do you check accessibility in CI?',
		createdAt: hoursAgo(12),
		metrics: { likes: 2, replies: 1, reposts: 1, views: 0 },
	});
	const ai = { worth: 0.8, reply: 'We run axe in the same Playwright job.', lang: 'en', sentiment: 'positive' };
	const d = E.decide(modest, ai, c, {}, NOW, new Set());
	assert.ok(modest.score > 2 && modest.score < 3, 'a live-like score: ' + modest.score);
	assert.equal(d.actions.like.status, 'planned');
	assert.equal(d.actions.repost, undefined);
	assert.equal(d.actions.reply.status, 'waiting');
	assert.equal(E.forAi([modest], c, NOW).length, 1);
	const quiet = scored({ text: 'testing', createdAt: hoursAgo(40) });
	assert.equal(E.decide(quiet, null, c, {}, NOW, new Set()).verdict, 'watch');
});

test('decide skips political, angry and promo posts, replies in any post language, and only reads trend networks', () => {
	const c = E.settings(null);
	const p = scored({ text: 'WCAG accessibility', metrics: { likes: 300, replies: 40, reposts: 60 } });
	assert.equal(E.decide(p, { political: true }, c, {}, NOW).skip, 'political');
	assert.equal(E.decide(p, { sentiment: 'angry' }, c, {}, NOW).skip, 'angry');
	assert.equal(E.decide(p, { promo: true }, c, {}, NOW).skip, 'promo');
	const th = E.decide(
		p,
		{ worth: 0.9, reply: 'เราทดสอบด้วยโปรแกรมอ่านหน้าจอ', lang: 'th', english: 'We test with a screen reader.' },
		c,
		{},
		NOW
	);
	assert.equal(th.actions.reply.status, 'waiting');
	assert.equal(th.actions.reply.lang, 'th');
	assert.equal(th.actions.reply.english, 'We test with a screen reader. #a11y');
	assert.equal(th.actions.like.status, 'planned');
	assert.equal(E.decide(Object.assign({}, p, { network: 'hn' }), null, c, {}, NOW).verdict, 'trend');
});

test("a reply in a language Carlos may not read carries Gemini's English to the draft, the push and until an edit (#2630)", () => {
	const p = scored({
		id: 'ja',
		text: 'Playwright と WCAG のアクセシビリティテスト',
		metrics: { likes: 300, replies: 40, reposts: 60 },
	});
	const en = scored({ id: 'en', text: 'WCAG accessibility' });
	const out = E.parseAi(
		JSON.stringify([
			{
				id: p.key,
				lang: 'ja',
				worth: 0.9,
				reply: '私たちは同じ Playwright ジョブで axe を実行しています。',
				english: 'We run axe in the same Playwright job — see https://x.com #a11y',
			},
			{
				id: en.key,
				lang: 'en',
				worth: 0.9,
				reply: 'We run axe in the same Playwright job.',
				english: 'We run axe in the same Playwright job.',
			},
		]),
		[p, en]
	);
	assert.equal(out[p.key].english, 'We run axe in the same Playwright job, see');
	assert.equal(out[en.key].english, '');
	assert.ok(E.REPLY_LANGS.includes('ja') && E.REPLY_LANGS.includes('hi') && !E.REPLY_LANGS.includes('th'));
	assert.match(E.aiPrompt([p]), /"english"/);
	assert.match(E.aiPrompt([p]), /any ISO 639-1/);
	assert.match(E.chainPrompt([Object.assign({ parent: {} }, p)]), /any ISO 639-1/);
	const d = E.decide(p, out[p.key], E.settings(null), {}, NOW, new Set());
	assert.equal(d.actions.reply.status, 'waiting');
	assert.equal(d.actions.reply.lang, 'ja');
	assert.equal(d.actions.reply.english, 'We run axe in the same Playwright job, see #a11y');
	assert.equal(E.decide(en, out[en.key], E.settings(null), {}, NOW, new Set()).actions.reply.english, undefined);
	const doc = Object.assign({ key: 'mastodon_0123456789abcdef0123', seenAt: hoursAgo(1) }, p, { actions: d.actions });
	assert.ok(E.replyPush(doc).lines.includes('In English: We run axe in the same Playwright job, see #a11y'));
	assert.equal(
		E.decideReply(doc, 'approve', '', 'c', NOW).reply.english,
		'We run axe in the same Playwright job, see #a11y'
	);
	assert.equal(E.decideReply(doc, 'edit', '私たちは CI で axe を実行します。', 'c', NOW).reply.english, '');
	const chain = E.chainDecide(
		Object.assign({}, p, { answered: false, liked: true }),
		{ worth: 0.9, reply: 'はい、そうです。ありがとう。', lang: 'ja', english: "Yes, that's right. Thanks." },
		E.settings(null),
		NOW
	);
	assert.equal(chain.actions.reply.english, "Yes, that's right. Thanks.");
});

test("decideReply approves, takes an edit within the network's limit, dismisses, and refuses stale or decided replies", () => {
	const doc = {
		network: 'bluesky',
		seenAt: hoursAgo(1),
		actions: { reply: { status: 'waiting', draft: 'Draft.', expiresAt: hoursAgo(-5) } },
	};
	const ok = E.decideReply(doc, 'approve', '', 'carlos', NOW);
	assert.equal(ok.reply.status, 'approved');
	assert.equal(ok.counter, 'approved');
	assert.equal(ok.waited, 3600000);
	const ed = E.decideReply(doc, 'edit', 'My own words here.', 'carlos', NOW);
	assert.equal(ed.reply.draft, 'My own words here.');
	assert.equal(ed.reply.original, 'Draft.');
	assert.equal(ed.counter, 'edited');
	assert.throws(() => E.decideReply(doc, 'edit', 'y'.repeat(301), 'c', NOW), /at most 300/);
	assert.equal(E.decideReply(doc, 'dismiss', '', 'c', NOW).reply.status, 'dismissed');
	assert.throws(
		() =>
			E.decideReply(
				{ actions: { reply: Object.assign({}, doc.actions.reply, { expiresAt: hoursAgo(1) }) } },
				'approve',
				'',
				'c',
				NOW
			),
		/expired/
	);
	assert.throws(
		() => E.decideReply({ actions: { reply: { status: 'approved' } } }, 'approve', '', 'c', NOW),
		/already approved/
	);
	assert.throws(() => E.decideReply({ actions: {} }, 'approve', '', 'c', NOW), /no reply draft/);
});

test('expiryWarnAt uses Chicago windows: overnight previous night, otherwise one hour before (#4579)', () => {
	// 2026-12-02 10:00 America/Chicago (CST = UTC-6) → warn at 09:00 Chicago.
	const morning = Date.parse('2026-12-02T16:00:00Z');
	assert.equal(E.expiryWarnAt(morning), Date.parse('2026-12-02T15:00:00Z'));
	assert.equal(E.chicagoParts(morning).hour, 10);
	// 2026-12-02 03:00 America/Chicago → previous night 20:00 Chicago (2026-12-01).
	const overnight = Date.parse('2026-12-02T09:00:00Z');
	assert.equal(E.chicagoParts(overnight).hour, 3);
	assert.equal(E.expiryWarnAt(overnight), E.chicagoAt(2026, 12, 1, 20, 0));
	assert.equal(
		E.needsExpiryWarn({ status: 'waiting', expiresAt: new Date(morning).toISOString() }, morning - 30 * 60 * 1000),
		true
	);
	assert.equal(
		E.needsExpiryWarn({ status: 'waiting', expiresAt: new Date(morning).toISOString() }, morning - 2 * 3600000),
		false
	);
	assert.equal(
		E.needsExpiryWarn(
			{ status: 'waiting', expiresAt: new Date(overnight).toISOString(), expiryWarnedAt: '2026-12-01T20:05:00Z' },
			E.chicagoAt(2026, 12, 1, 21, 0)
		),
		false
	);
});

test('rollup, report and the report mail add up across days and against the window before', () => {
	const docs = [
		{
			network: 'mastodon',
			verdict: 'engage',
			topic: 'Accessibility',
			lang: 'en',
			words: ['wcag'],
			actions: { like: { status: 'planned' }, reply: { status: 'waiting' } },
		},
		{ network: 'mastodon', verdict: 'skip', skip: 'competitor', topic: 'SEO', lang: 'es', words: ['seo'], actions: {} },
		{
			network: 'bluesky',
			verdict: 'engage',
			topic: 'Accessibility',
			lang: 'en',
			words: ['a11y'],
			actions: { like: { status: 'capped' } },
		},
	];
	const r1 = E.rollup({ mastodon: 50, bluesky: 30 }, docs, { errors: 1 });
	assert.equal(r1.n.mastodon.read, 50);
	assert.equal(r1.n.mastodon.candidates, 2);
	assert.equal(r1.n.mastodon.like, 1);
	assert.equal(r1.n.mastodon.drafted, 1);
	assert.equal(r1.skip.competitor, 1);
	assert.equal(r1.skip.cap_like, 1);
	const day1 = E.sumInto({ day: '2026-10-31' }, r1);
	const day2 = E.sumInto({ day: '2026-11-01' }, E.sumInto({}, r1));
	day2.n.mastodon.approved = 1;
	day2.decided = 1;
	day2.decideMs = 30 * 60000;
	const r = E.report(
		'weekly',
		[day1, day2],
		[E.sumInto({}, r1)],
		[{ key: 'k', network: 'mastodon', url: 'https://u', title: 'WCAG 2.2', score: 9, author: { handle: 'ana' } }],
		NOW
	);
	assert.equal(r.totals.read, 160);
	assert.equal(r.totals.drafted, 2);
	assert.equal(r.delta.read, 100);
	assert.equal(r.approvalRate, 100);
	assert.equal(r.avgDecideMin, 30);
	assert.equal(r.topics[0].label, 'accessibility');
	assert.equal(r.networks.find((n) => n.network === 'mastodon').approved, 1);
	const mail = E.reportMail(r);
	assert.match(mail.subject, /^Weekly social engagement/);
	assert.match(mail.body, /Mastodon: 100 read/);
	assert.match(mail.body, /WCAG 2\.2/);
	const p = E.reportPush(r);
	assert.equal(p.kind, 'engagement');
	assert.equal(p.tab, 'products:engagement');
});

test('report lists format signals from top posts (#3558)', () => {
	const top = [
		{ network: 'x', title: 'Short hook', text: 'Short hook', url: 'https://x.com/a/1', topic: 'SEO' },
		{
			network: 'x',
			title: 'A longer post that links out https://example.com/a11y for more',
			text: 'A longer post that links out https://example.com/a11y for more',
			url: 'https://x.com/a/2',
			topic: 'A11y',
			isReply: true,
		},
		{
			network: 'linkedin',
			title: 'Medium length LinkedIn note without a raw URL in the body text here',
			text: 'Medium length LinkedIn note without a raw URL in the body text here',
			url: 'https://linkedin.com/x',
			topic: 'QA',
		},
	];
	const r = E.report('weekly', [], [], top, NOW);
	assert.ok(r.formats.length >= 1);
	assert.equal(E.formatOf(top[0]).band, 'short');
	assert.equal(E.formatOf(top[1]).link, true);
	assert.equal(E.formatOf(top[1]).thread, true);
	assert.match(E.reportMail(r).body, /Formats in our field/);
});

test('reply pushes carry Approve, Edit inline and Dismiss, which notify-act accepts', () => {
	const msg = E.replyPush({
		key: 'mastodon_0123456789abcdef0123',
		network: 'mastodon',
		url: 'https://x.social/@a/1',
		score: 7,
		topic: 'SEO',
		about: 'Canonical tags',
		author: { name: 'Ana' },
		text: 't',
		actions: { reply: { draft: 'Our draft', lang: 'en' } },
	});
	assert.equal(msg.ref, 'engagement:mastodon_0123456789abcdef0123');
	assert.deepEqual(
		msg.actions.map((a) => a.act),
		['approve', 'edit', 'dismiss']
	);
	assert.equal(msg.actions[1].input, 'Your reply');
	assert.deepEqual(push.parseAct(msg.ref, 'edit'), {
		type: 'engagement',
		id: 'mastodon_0123456789abcdef0123',
		act: 'edit',
	});
	assert.throws(() => push.parseAct(msg.ref, 'approved'));
});

test('readers turn Mastodon and Bluesky posts into the common shape', () => {
	const m = S.mastodonPost({
		id: '9',
		uri: 'https://m.s/u/1',
		url: 'https://m.s/@a/1',
		content: "<p>Hi &amp; <a href='#'>#a11y</a></p>",
		language: 'en',
		created_at: hoursAgo(1),
		favourites_count: 3,
		reblogs_count: 2,
		replies_count: 1,
		in_reply_to_id: null,
		account: { acct: 'a@m.s', display_name: 'A', followers_count: 10 },
		tags: [{ name: 'a11y' }],
	});
	assert.equal(m.text, 'Hi & #a11y');
	assert.deepEqual(m.metrics, { likes: 3, replies: 1, reposts: 2, views: 0 });
	const b = S.blueskyPost({
		uri: 'at://did:plc:x/app.bsky.feed.post/3abc',
		cid: 'c1',
		author: { handle: 'ana.bsky.social', did: 'did:plc:x' },
		record: { text: 'WCAG', langs: ['es'], createdAt: hoursAgo(1), reply: { parent: {} } },
		likeCount: 4,
		repostCount: 1,
		quoteCount: 1,
		replyCount: 2,
	});
	assert.equal(b.url, 'https://bsky.app/profile/ana.bsky.social/post/3abc');
	assert.equal(b.isReply, true);
	assert.equal(b.metrics.reposts, 2);
	assert.deepEqual(S.pick(['a', 'b', 'c'], 1, 2), ['c', 'a']);
	assert.deepEqual(
		S.readable({})
			.filter((r) => !r.ok)
			.map((r) => r.network)
			.sort(),
		['bluesky', 'youtube']
	);
});

test('monthly reports cover the calendar month before, against the one before it', () => {
	const w = J.windowOf('monthly', Date.parse('2026-11-01T13:10:00Z'));
	assert.equal(w.days[0], '2026-10-01');
	assert.equal(w.days[w.days.length - 1], '2026-10-31');
	assert.equal(w.prior.length, 30);
	assert.equal(w.prior[0], '2026-09-01');
	const wk = J.windowOf('weekly', NOW);
	assert.equal(wk.days.length, 7);
	assert.equal(wk.days[6], '2026-11-01');
});

// --- The scout end to end, on an in-memory Firestore ------------------------------------------------------

function fakeFetch(gemini) {
	const toot = (id, text, likes) => ({
		id,
		uri: 'https://m.s/u/' + id,
		url: 'https://m.s/@a/' + id,
		content: '<p>' + text + '</p>',
		language: 'en',
		created_at: hoursAgo(1),
		favourites_count: likes,
		reblogs_count: likes,
		replies_count: 5,
		account: { acct: 'ana' + id + '@m.s', display_name: 'Ana' },
	});
	return async (url, opts) => {
		const json = (body) => ({ ok: true, status: 200, json: async () => body });
		if (url.includes('/timelines/tag/'))
			return json([
				toot('1', 'Playwright and WCAG accessibility testing in CI', 200),
				toot('2', 'Pictures of my cat', 900),
			]);
		if (url.includes('/trends/statuses'))
			return json(
				[toot('3', 'Semrush says SEO is changing', 50)].map((t) =>
					Object.assign(t, { account: { acct: 'semrush@m.s', display_name: 'Semrush' } })
				)
			);
		if (url.includes('generativelanguage')) {
			const keys = JSON.parse(JSON.parse(opts.body).contents[0].parts[0].text.split('\n').pop()).map((p) => p.id);
			return json({
				candidates: [
					{
						content: {
							parts: [
								{
									text: JSON.stringify(
										keys.map((id) =>
											Object.assign(
												{
													id,
													about: 'a11y in CI',
													lang: 'en',
													sentiment: 'positive',
													worth: 0.9,
													reply: 'We run axe in the same Playwright job.',
												},
												gemini || {}
											)
										)
									),
								},
							],
						},
					},
				],
			});
		}
		return { ok: false, status: 503, json: async () => ({}) };
	};
}

test("a scout run stores the field's posts, plans actions, pushes reply drafts, counts the day, and a decision moves the funnel", async () => {
	const db = fakeDb();
	const pushed = [];
	const deps = {
		db,
		fetch: fakeFetch(),
		env: { GEMINI_API_KEY: 'k' },
		now: NOW,
		inc: (n) => ({ inc: n }),
		push: async (m) => {
			pushed.push(m);
		},
	};
	const run = await J.scout(deps);
	assert.equal(run.fresh, 2, 'the cat post is not in our field');
	assert.equal(run.drafted, 1, "the competitor's post gets no draft");
	assert.equal(pushed.length, 1);
	assert.deepEqual(Object.keys(run.errors).sort(), ['devto', 'hn', 'lobsters', 'qiita', 'stackexchange', 'zenn']);
	const kept = Array.from(db.data.entries())
		.filter(([p]) => p.startsWith('engagement_posts/'))
		.map(([, d]) => d);
	assert.equal(kept.find((d) => d.author.handle === 'semrush@m.s').skip, 'competitor');
	const day = db.data.get('engagement_daily/' + E.bogotaDay(NOW));
	assert.equal(day.runs, 1);
	assert.equal(day.n.mastodon.drafted, 1);
	assert.equal(day.skip.competitor, 1);
	assert.match(
		J.runNote(run),
		/2 new in field, 1 to engage, 1 replies drafted; dry run 3; report replies: The Live Reports index answered 503; failed: /
	);
	assert.equal(day.n.mastodon.like_dry, 1, 'a dry run logs the like it would have done');

	const again = await J.scout(Object.assign({}, deps, { now: NOW + 60000 }));
	assert.equal(again.fresh, 0);
	assert.equal(again.updated, 2);

	const key = pushed[0].ref.split(':')[1];
	const out = await J.decide(
		Object.assign({}, deps, { now: NOW + 600000 }),
		{ key, decision: 'edit', text: 'We run axe-core inside the Playwright job.' },
		'carlos'
	);
	assert.equal(out.status, 'approved');
	assert.match(out.message, /Your version is approved/);
	const doc = db.data.get('engagement_posts/' + key);
	assert.equal(doc.actions.reply.draft, 'We run axe-core inside the Playwright job.');
	assert.equal(db.data.get('engagement_daily/' + E.bogotaDay(NOW)).n.mastodon.edited, 1);
	await assert.rejects(J.decide(deps, { key, decision: 'approve' }, 'carlos'), /already approved/);

	const src = await J.source({ db, now: NOW + 700000, days: 7, env: {} });
	assert.equal(src.ok, true);
	assert.equal(src.waiting.length, 0);
	assert.equal(src.approved.length, 1);
	assert.equal(src.report.totals.edited, 1);
	assert.equal(src.stale, false);
	assert.equal(src.live, false, 'a dry run until Carlos turns it live');
	assert.equal(src.accounts.length, 4);
	// Full setup strings stay on needsAll; rolled needs may group credentials (#5275).
	assert.ok((src.needsAll || src.needs).some((n) => /Bluesky: paste an app password/.test(n)));
	assert.ok((src.needsAll || src.needs).some((n) => /Telegram: paste the bot's token/.test(n)));
	assert.ok(src.needs.some((n) => /Reddit sync has not run yet/.test(n)));
	assert.match(
		src.networks.find((n) => n.network === 'reddit').acts,
		/^Reddit app: replies under our subreddit's posts; waiting for the first sync/
	);
	assert.equal(src.networks.find((n) => n.network === 'linkedin').reads, 'Mac browser, not set up');
	assert.ok(
		src.needs.some((n) =>
			/X, LinkedIn, Facebook, Instagram, Threads, TikTok, Telegram and Reddit wait for the Mac's browser agent/.test(n)
		)
	);
	assert.ok(
		src.needs.some((n) => /accounts need credentials or connect steps/.test(n)) ||
			src.needs.some((n) => /Bluesky: paste an app password/.test(n)),
		'rolled or raw credential needs surface on Engagement'
	);
});

test('our X, TikTok and Bluesky account @qalaburlreview counts as our own (#1991)', () => {
	assert.equal(
		E.guard(
			post({ network: 'x', author: { handle: 'qalaburlreview', name: 'QA-lab URL Review' } }),
			E.settings(null),
			NOW
		),
		'own'
	);
});

test("a browser network's own daily ceiling holds under the settings' caps (#1991)", () => {
	const conf = E.settings({ caps: { like: 500, repost: 500, follow: 500, reply: 500 } });
	const used = { tiktok: { like: 50 }, x: { like: 49 } };
	const post = (network) => ({
		network,
		id: '1',
		score: 100,
		text: 'accessibility',
		author: { handle: 'ana' },
		createdAt: new Date(NOW).toISOString(),
	});
	assert.equal(E.decide(post('tiktok'), null, conf, used, NOW).actions.like.status, 'capped');
	assert.equal(E.decide(post('x'), null, conf, used, NOW).actions.like.status, 'planned');
	assert.equal(
		E.decide(post('linkedin'), null, conf, used, NOW).actions.repost,
		undefined,
		'our LinkedIn page likes and replies only'
	);
	assert.equal(
		E.decide(post('facebook'), null, conf, used, NOW).actions.follow,
		undefined,
		'Facebook takes likes and replies only'
	);
});

test('a post first seen quiet is decided again once it starts to trend, counted once in the field, and not again for 6 hours (#2001)', async () => {
	const db = fakeDb();
	await db
		.collection('jarvis_settings')
		.doc('engagement')
		.set({ thresholds: { like: 50, repost: 1000, follow: 1000, reply: 1000 } });
	const deps = {
		db,
		fetch: fakeFetch(),
		env: { GEMINI_API_KEY: 'k' },
		now: NOW,
		inc: (n) => ({ inc: n }),
		push: async () => {},
	};
	const first = await J.scout(deps);
	assert.equal(first.engaged, 0);
	const key = Array.from(db.data.keys()).find(
		(p) => p.startsWith('engagement_posts/') && db.data.get(p).author.handle === 'ana1@m.s'
	);
	assert.equal(db.data.get(key).verdict, 'watch');

	await db
		.collection('jarvis_settings')
		.doc('engagement')
		.set({ thresholds: { like: 4, repost: 1000, follow: 1000, reply: 4 } });
	const risen = await J.scout(Object.assign({}, deps, { now: NOW + 1800000 }));
	assert.equal(risen.risen, 1);
	assert.equal(risen.asked, 1, 'Gemini never read it, so it gets a read and a draft now');
	const doc = db.data.get(key);
	assert.equal(doc.verdict, 'engage');
	assert.equal(doc.actions.like.status, 'dry', 'planned, then logged by the dry-run poster in the same run');
	assert.equal(doc.actions.reply.status, 'waiting');
	assert.equal(doc.seenAt, new Date(NOW).toISOString(), 'first seen stays');
	const day = db.data.get('engagement_daily/' + E.bogotaDay(NOW));
	assert.equal(day.n.mastodon.candidates, 2, 'not counted twice in the field');
	assert.equal(day.n.mastodon.like, 1);

	assert.equal(
		E.rises(
			Object.assign({}, doc, { verdict: 'watch' }),
			{ network: 'mastodon', score: 99 },
			E.settings({}),
			NOW + 3 * 3600000
		),
		false,
		'at most every 6 hours'
	);
	assert.equal(
		E.rises({ verdict: 'skip', skip: 'old' }, { network: 'mastodon', score: 99 }, E.settings({}), NOW),
		false
	);
	assert.equal(E.rises({ verdict: 'watch' }, { network: 'hn', score: 99 }, E.settings({}), NOW), false);
});

test('decideAll approves by network or all, and warnExpiring pushes once before expiry (#4579)', async () => {
	const db = fakeDb();
	const pushed = [];
	const deps = {
		db,
		fetch: async () => ({ ok: false, status: 503 }),
		env: {},
		now: NOW,
		inc: (n) => ({ inc: n }),
		push: async (m) => {
			pushed.push(m);
		},
	};
	const allKey = 'bluesky_aaaaaaaaaaaaaaaaaaaa';
	const otherKey = 'mastodon_bbbbbbbbbbbbbbbbbbbb';
	await db
		.collection('engagement_posts')
		.doc(allKey)
		.set({
			network: 'bluesky',
			score: 9,
			seenAt: hoursAgo(1),
			actions: { reply: { status: 'waiting', draft: 'Bluesky draft.', expiresAt: hoursAgo(-4) } },
		});
	await db
		.collection('engagement_posts')
		.doc(otherKey)
		.set({
			network: 'mastodon',
			score: 8,
			seenAt: hoursAgo(1),
			actions: { reply: { status: 'waiting', draft: 'Mastodon draft.', expiresAt: hoursAgo(-4) } },
		});
	await db.collection('jarvis_settings').doc('engagement').set({ paused: true });
	const bulk = await J.decideAll(Object.assign({}, deps, { now: NOW + 800000 }), { network: 'bluesky' }, 'carlos');
	assert.equal(bulk.approved, 1);
	assert.equal(bulk.failed, 0);
	assert.equal(db.data.get('engagement_posts/' + allKey).actions.reply.status, 'approved');
	assert.equal(db.data.get('engagement_posts/' + otherKey).actions.reply.status, 'waiting');
	const bulkAll = await J.decideAll(Object.assign({}, deps, { now: NOW + 900000 }), { network: 'all' }, 'carlos');
	assert.equal(bulkAll.approved, 1);
	assert.equal(db.data.get('engagement_posts/' + otherKey).actions.reply.status, 'approved');

	const warnDb = fakeDb();
	const warnPush = [];
	const expSoon = new Date(NOW + 45 * 60 * 1000).toISOString();
	await warnDb
		.collection('engagement_posts')
		.doc('mastodon_cccccccccccccccccccc')
		.set({
			network: 'mastodon',
			actions: { reply: { status: 'waiting', draft: 'Soon.', expiresAt: expSoon } },
		});
	const warned = await J.warnExpiring({
		db: warnDb,
		now: NOW,
		push: async (m) => {
			warnPush.push(m);
		},
	});
	assert.equal(warned.warned, 1);
	assert.equal(warnPush.length, 1);
	assert.match(warnPush[0].title, /expire/);
	assert.ok(warnDb.data.get('engagement_posts/mastodon_cccccccccccccccccccc').actions.reply.expiryWarnedAt);
	const againWarn = await J.warnExpiring({
		db: warnDb,
		now: NOW + 60000,
		push: async (m) => {
			warnPush.push(m);
		},
	});
	assert.equal(againWarn.warned, 0);
	assert.equal(warnPush.length, 1);
});

test('a paused scout reads and counts but drafts and pushes nothing, and expired drafts are counted', async () => {
	const db = fakeDb();
	await db.collection('jarvis_settings').doc('engagement').set({ paused: true });
	const pushed = [];
	const deps = {
		db,
		fetch: fakeFetch(),
		env: { GEMINI_API_KEY: 'k' },
		now: NOW,
		inc: (n) => ({ inc: n }),
		push: async (m) => {
			pushed.push(m);
		},
	};
	const run = await J.scout(deps);
	assert.equal(run.paused, true);
	assert.equal(run.asked, 0);
	assert.equal(pushed.length, 0);

	await db.collection('jarvis_settings').doc('engagement').set({ paused: false });
	await db
		.collection('engagement_posts')
		.doc('mastodon_00000000000000000000')
		.set({
			network: 'mastodon',
			seenAt: hoursAgo(8),
			actions: { reply: { status: 'waiting', expiresAt: hoursAgo(2) } },
		});
	const later = await J.scout(Object.assign({}, deps, { now: NOW + 60000 }));
	assert.equal(later.expired, 1);
	assert.equal(db.data.get('engagement_posts/mastodon_00000000000000000000').actions.reply.status, 'expired');
});

test('settings save through Jarvis and refuse an empty change', async () => {
	const db = fakeDb();
	const out = await J.saveSettings(db, { paused: true, caps: { like: 30 } }, 'carlos', NOW);
	assert.equal(out.settings.paused, true);
	assert.equal((await J.readSettings(db)).caps.like, 30);
	await assert.rejects(J.saveSettings(db, {}, 'carlos', NOW), /Nothing to change/);
});

// --- Conversations (#2421) -------------------------------------------------------------------------------------

test('no reply is drafted in a conversation we already answered; the rest of the plan stands', () => {
	const conf = E.settings({});
	const p = scored({
		network: 'bluesky',
		id: 'at://ana/p2',
		thread: 'at://bo/root',
		text: 'WCAG and Playwright accessibility testing in CI',
		metrics: { likes: 400, replies: 40, reposts: 80, views: 0 },
	});
	const ai = { lang: 'en', sentiment: 'positive', worth: 0.9, reply: 'We run axe in the same job.' };
	const fresh = E.decide(p, ai, conf, {}, NOW, new Set(), new Set());
	assert.equal(fresh.actions.reply.status, 'waiting');
	const used = {};
	const again = E.decide(p, ai, conf, used, NOW, new Set(), new Set(['bluesky:at://bo/root']));
	assert.equal(again.actions.reply.status, 'replied');
	assert.equal(again.actions.like.status, 'planned');
	assert.equal((used.bluesky || {}).reply, undefined, "a skipped reply takes nothing from the day's cap");
	assert.equal(E.threadKey({ network: 'x', id: '9' }), 'x:9', 'a post stored before threads stands alone');
	assert.equal(E.postDoc(p, ai, again, NOW).thread, 'at://bo/root');
	assert.equal(E.rollup({}, [Object.assign({ network: 'bluesky' }, again)]).n.bluesky.already, 1);
});

test('a comment under our reply: a like unless we liked it, an answer only when it is owed, nothing when it is hostile', () => {
	const conf = E.settings({});
	const c = post({
		network: 'bluesky',
		id: 'at://bo/c1',
		text: 'Which rules do you turn off?',
		liked: false,
		answered: false,
	});
	const ai = {
		lang: 'en',
		sentiment: 'neutral',
		worth: 0.9,
		like: true,
		reply: 'Only color-contrast on brand images.',
	};
	const d = E.chainDecide(c, ai, conf, NOW);
	assert.equal(d.verdict, 'engage');
	assert.equal(d.actions.like.status, 'planned');
	assert.equal(d.actions.reply.status, 'waiting');
	assert.equal(d.actions.reply.expiresAt, new Date(NOW + E.CHAIN_TTL).toISOString());
	assert.deepEqual(
		Object.keys(E.chainDecide(Object.assign({}, c, { liked: true, answered: true }), ai, conf, NOW).actions),
		[]
	);
	assert.deepEqual(Object.keys(E.chainDecide(c, Object.assign({}, ai, { worth: 0.2 }), conf, NOW).actions), ['like']);
	assert.equal(E.chainDecide(c, Object.assign({}, ai, { sentiment: 'angry' }), conf, NOW).skip, 'angry');
	assert.equal(E.chainDecide(c, Object.assign({}, ai, { like: false, reply: '' }), conf, NOW).verdict, 'watch');
	assert.deepEqual(Object.keys(E.chainDecide(Object.assign({}, c, { network: 'youtube' }), ai, conf, NOW).actions), [
		'reply',
	]);
	assert.equal(
		E.chainDecide(Object.assign({}, c, { createdAt: hoursAgo(24 * 6) }), ai, conf, NOW).verdict,
		'engage',
		'a comment days old is still answered'
	);
	assert.equal(E.chainDecide(c, ai, E.settings({ paused: true }), NOW).actions.like.status, 'paused');
	assert.equal(
		E.reopens({ actions: { reply: { status: 'replied' } } }),
		true,
		'a post the scout left unanswered can be taken over'
	);
	assert.equal(E.reopens({ actions: { reply: { status: 'waiting' } } }), false);
	assert.equal(E.reopens({ chain: { parent: 'x' }, actions: {} }), false);
});

test('the chain prompt shows Gemini the post, our reply and the comment; parseAi keeps its like', () => {
	const parent = {
		key: 'bluesky_p',
		network: 'bluesky',
		text: 'Axe in CI?',
		actions: { reply: { draft: 'We run axe in Playwright.' } },
	};
	const c = Object.assign(
		{ key: 'bluesky_c', parent },
		post({ network: 'bluesky', id: 'at://bo/c1', text: 'Which rules?' })
	);
	const items = JSON.parse(E.chainPrompt([c]).split('\n').pop());
	assert.deepEqual(
		[items[0].post, items[0].ours, items[0].comment],
		['Axe in CI?', 'We run axe in Playwright.', 'Which rules?']
	);
	const out = E.parseAi(JSON.stringify([{ id: 'bluesky_c', like: false, reply: '' }]), [c]);
	assert.equal(out.bluesky_c.like, false);
	assert.equal(E.parseAi(JSON.stringify([{ id: 'bluesky_c' }]), [c]).bluesky_c.like, true);
});

test("Bluesky posts keep their conversation's root; reports count answers not sent twice and comments on our replies", () => {
	const b = S.blueskyPost({
		uri: 'at://did:plc:x/app.bsky.feed.post/3abc',
		cid: 'c1',
		author: { handle: 'a' },
		record: { text: '', reply: { root: { uri: 'at://did:plc:r/app.bsky.feed.post/root' } } },
	});
	assert.equal(b.thread, 'at://did:plc:r/app.bsky.feed.post/root');
	assert.equal(S.blueskyPost({ uri: 'at://top', author: {}, record: {} }).thread, 'at://top');
	const r = E.report('daily', [{ day: '2026-11-01', n: { bluesky: { already: 2, chained: 3 } } }], [], [], NOW);
	assert.equal(r.totals.already, 2);
	assert.equal(r.networks[0].chained, 3);
	const rows = E.reportMail(r).rows;
	assert.equal(rows.find((x) => x.label === 'Comments on our replies').value, '3');
	assert.equal(rows.find((x) => x.label === 'Already answered, not sent again').value, '2');
});

test('a comment that names our site is still answered; one by our own account is left alone (#2447)', () => {
	const conf = E.settings({});
	const ai = { lang: 'en', sentiment: 'positive', worth: 0.9, like: true, reply: 'Yes, the review is free.' };
	const c = post({
		network: 'bluesky',
		id: 'at://eve/c1',
		text: 'Is carlosandmunoz.com really free?',
		author: { handle: 'eve.bsky.social' },
	});
	assert.equal(E.chainDecide(c, ai, conf, NOW).verdict, 'engage');
	assert.equal(
		E.chainDecide(Object.assign({}, c, { author: { handle: 'qalaburlreview.bsky.social' } }), ai, conf, NOW).skip,
		'own'
	);
});
