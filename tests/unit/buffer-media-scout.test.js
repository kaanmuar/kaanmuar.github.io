'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Learn = require('../../functions/scout-learn');
const ops = require('../../functions/ops-schedule');
const {
	classifySource,
	scanLedger,
	scanScheduled,
	remediaBatches,
	summarize,
} = require('../../scripts/buffer-media-scout');

const NOW = Date.parse('2026-12-04T16:00:00Z');

test('classifySource flags Pages document PDFs after Pages-light (#4679)', () => {
	const site = classifySource(
		'https://carlosandmunoz.com/media/social-posts/auto-2026-12-03/document/03-u-espace-medicodentaire-com.pdf'
	);
	assert.equal(site.host, 'site');
	assert.equal(site.siteDoc, true);
	assert.equal(site.pdf, true);
	const rel = classifySource(
		'https://github.com/kaanmuar/kaanmuar.github.io/releases/download/auto-2026-12-03/03-u-espace-medicodentaire-com.pdf'
	);
	assert.equal(rel.host, 'release');
	assert.equal(rel.siteDoc, false);
});

test('scanLedger keeps LinkedIn media-ish failures', () => {
	const rows = scanLedger(
		{
			posts: {
				'auto-2026-12-03/03-u-espace': [
					{
						channel: 'linkedin',
						result: 'failed',
						at: '2026-12-04T15:32:00.000Z',
						error: 'There appears to be an issue with the attached media or link attachment.',
					},
					{ channel: 'x', result: 'failed', at: '2026-12-04T15:32:00.000Z', error: 'rate limit' },
				],
			},
		},
		{ sinceMs: NOW - 2 * 86400000 }
	);
	assert.equal(rows.length, 1);
	assert.equal(rows[0].batch, 'auto-2026-12-03');
	assert.equal(rows[0].fix, 'retry-or-remedia');
});

test('scanScheduled marks site document assets for remedia', async () => {
	const rows = await scanScheduled(
		[
			{
				slot: 'linkedin',
				node: {
					id: 'p1',
					dueAt: '2026-12-05T12:00:00.000Z',
					text: 'caption',
					assets: [
						{
							type: 'document',
							source: 'https://carlosandmunoz.com/media/social-posts/auto-2026-12-03/document/01-a.pdf',
						},
					],
				},
			},
		],
		{
			index: new Map([['/media/social-posts/auto-2026-12-03/document/01-a.pdf', 'auto-2026-12-03/01-a']]),
		}
	);
	assert.equal(rows.length, 1);
	assert.equal(rows[0].fix, 'remedia');
	assert.deepEqual(remediaBatches(rows), ['auto-2026-12-03']);
	const stats = summarize(rows);
	assert.equal(stats.needsRemedia, true);
	assert.equal(stats.siteDocs, 1);
});

test('scout-learn registers buffer-media and asks about remedia', () => {
	assert.ok(Learn.SCOUTS.includes('buffer-media'));
	assert.equal(Learn.normalizeScout('buffer'), 'buffer-media');
	assert.equal(Learn.ASK_EVERY_MS['buffer-media'], 86400000);
	const prior = Learn.emptyState('buffer-media');
	const a = Learn.analyze(
		'buffer-media',
		{ siteDocs: 2, deadAssets: 2, ledgerFails: 1, batches: ['auto-2026-12-03'], total: 3 },
		prior,
		NOW
	);
	assert.ok(a.lessons.some((l) => /finding/i.test(l)));
	assert.ok(a.exceptions.some((e) => e.id === 'pages-no-docs'));
	assert.ok(a.knowledge.some((k) => k.key === 'buffer-media:playbook'));
	assert.ok(a.openQuestions.some((q) => /remedia/i.test(q.text)));
	assert.ok(a.openQuestions[0].options.some((o) => o.id === 'remedia'));
});

test('ops-schedule lists buffer-media-scout.yml', () => {
	const row = ops.JOBS.find((j) => j.job === 'buffer-media-scout.yml');
	assert.ok(row, 'ops-schedule lists buffer-media-scout.yml');
	assert.equal(row.cron, '47 */6 * * *');
});

test('buffer-media workflow wires Firestore for scout-learn (#4714)', () => {
	const flow = require('fs').readFileSync(
		require('path').join(__dirname, '../../.github/workflows/buffer-media-scout.yml'),
		'utf8'
	);
	assert.match(flow, /FIREBASE_SERVICE_ACCOUNT/);
	assert.match(flow, /GOOGLE_APPLICATION_CREDENTIALS/);
});
