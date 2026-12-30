'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const S = require('../../scripts/posts-scout.js');
const Learn = require('../../functions/scout-learn');
const ops = require('../../functions/ops-schedule');

const NOW = Date.parse('2026-12-19T15:17:00Z');
const TRENDS = {
	date: '2026-12-19',
	tags: [
		{ tag: 'WebSecurity', topic: 'Security', score: 2 },
		{ tag: 'a11y', topic: 'Accessibility', score: 1.4 },
		{ tag: 'GEO', topic: 'GEO', score: 1.1 },
	],
};

test('catalog covers field topics and product topics', () => {
	const topics = S.catalog().map((t) => t.topic);
	for (const id of [
		'Testing',
		'SEO',
		'GEO',
		'Accessibility',
		'Performance',
		'Analytics',
		'Security',
		'Privacy',
		'URL Review',
		'Live Reports',
		'Design',
	]) {
		assert.ok(topics.includes(id), 'missing topic ' + id);
	}
	assert.ok(S.NETWORKS.includes('instagram'));
	assert.ok(S.NETWORKS.includes('telegram'));
	assert.ok(S.NETWORKS.includes('reddit'));
});

test('a daily plan drafts every topic, network, format and both 2D and 3D, review-only', () => {
	const plan = S.planDay({ date: '2026-12-19', now: NOW, trends: TRENDS });
	const cov = S.coverage(plan);
	assert.equal(cov.ok, true, JSON.stringify(cov.missing));
	assert.ok(plan.drafts.length >= S.catalog().length);
	plan.drafts.forEach((row) => {
		assert.equal(row.status, 'draft');
		assert.equal(row.noPost, true);
		assert.ok(!('approved' in row) && !('trendSafe' in row));
		assert.ok(row.caption);
		assert.ok(row.card && row.card.svg.startsWith('<svg'));
		assert.ok(['2d', '3d'].includes(row.dim));
		assert.ok(row.tags.length <= (row.network === 'x' ? 2 : 8));
	});
	assert.ok(plan.drafts.some((row) => row.trend === 'WebSecurity'));
	assert.ok(plan.drafts.some((row) => row.dim === '3d' && /polygon|QA Lab · 3D/.test(row.card.svg)));
});

test('hashtag caps stay inside the network limit', () => {
	assert.ok(S.tagsFor('x', 'Security', { tag: 'WebSecurity' }).length <= 2);
	assert.ok(S.tagsFor('instagram', 'Accessibility', { tag: 'a11y' }).length <= 5);
	assert.ok(S.tagsFor('linkedin', 'SEO', { tag: 'SEO' }).length <= 6);
});

test('merge keeps a reviewed row and replaces the same day drafts', () => {
	const plan = S.planDay({ date: '2026-12-19', now: NOW, trends: TRENDS });
	const edited = Object.assign({}, plan.drafts[0], { status: 'saved', caption: 'kept by Carlos' });
	const merged = S.mergeQueue([edited, plan.drafts[1]], plan.drafts, '2026-12-19');
	assert.equal(merged.find((r) => r.id === edited.id).caption, 'kept by Carlos');
	assert.ok(merged.some((r) => r.id === plan.drafts[2].id));
});

test('report names coverage and stays noPost', () => {
	const plan = S.planDay({ date: '2026-12-19', now: NOW, trends: TRENDS });
	const report = S.buildReport(plan, NOW);
	assert.equal(report.noPost, true);
	assert.equal(report.ok, true);
	assert.match(report.summary, /2D/);
	assert.match(report.summary, /3D/);
});

test('slimDraft drops inline SVG so the committed queue stays light', () => {
	const plan = S.planDay({ date: '2026-12-19', now: NOW, trends: TRENDS });
	const slim = S.slimDraft(plan.drafts[0]);
	assert.ok(plan.drafts[0].card.svg.startsWith('<svg'));
	assert.equal(slim.card.svg, undefined);
	assert.equal(slim.card.file, undefined);
	assert.equal(slim.noPost, true);
});

test('cards are copied to Google Drive and leave nothing on the Mac (#5466)', () => {
	const plan = S.planDay({ date: '2026-12-19', now: NOW, trends: TRENDS });
	let tmp = '';
	const saved = S.offloadCards(plan.drafts, '2026-12-19', (from, to) => {
		tmp = from;
		assert.equal(to, S.MEDIA_ROOT + '/2026-12-19');
		assert.equal(fs.readdirSync(from).length, plan.drafts.length);
		return '';
	});
	assert.equal(saved.wrote, plan.drafts.length);
	assert.equal(saved.skipped, '');
	assert.ok(plan.drafts[0].card.file.startsWith(S.MEDIA_ROOT + '/2026-12-19/'));
	assert.equal(fs.existsSync(tmp), false);
});

test('a failed Drive copy is reported and still cleans up (#5466)', () => {
	const plan = S.planDay({ date: '2026-12-19', now: NOW, trends: TRENDS });
	let tmp = '';
	const saved = S.offloadCards(plan.drafts, '2026-12-19', (from) => {
		tmp = from;
		return 'rclone is not installed';
	});
	assert.equal(saved.wrote, 0);
	assert.match(saved.skipped, /Google Drive: rclone is not installed/);
	assert.equal(plan.drafts[0].card.file, undefined);
	assert.equal(fs.existsSync(tmp), false);
});

test('posts is a learn scout and the daily workflow never posts', () => {
	assert.ok(Learn.SCOUTS.includes('posts'));
	assert.equal(Learn.normalizeScout('posts-scout'), 'posts');
	assert.ok(Learn.LEARN_BRANCHES.posts);
	const flow = fs.readFileSync(path.join(__dirname, '../../.github/workflows/posts-scout.yml'), 'utf8');
	const row = ops.JOBS.find((j) => j.job === 'posts-scout.yml');
	assert.ok(row, 'ops-schedule lists posts-scout.yml');
	assert.equal(row.host, 'github');
	assert.ok(flow.includes(`cron: '${row.cron}'`));
	assert.match(flow, /posts-scout\.js/);
	assert.match(flow, /git add assets\/social\/posts-scout\.json/);
	assert.match(flow, /scout-learn-push\.sh posts posts-scout-data/);
	assert.match(flow, /NEVER posts/);
	assert.doesNotMatch(flow, /open-social\.yml|buffer-batch\.yml|facebook-page\.yml|social-inbox\.yml/);
});
