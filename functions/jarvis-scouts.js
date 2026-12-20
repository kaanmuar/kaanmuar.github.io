'use strict';
// Jarvis > Scouts tab (#4242): engagement, tool, trending, posts, field-sweep, hound, buffer-media, promoter, agency-prospect, live-reports, pages-weight, marketing-health.
const ORIGIN = 'https://carlosandmunoz.com';
const REPO = 'kaanmuar/kaanmuar.github.io';
const Learn = require('./scout-learn');

const clean = (error) => String((error && error.message) || error || 'failed').slice(0, 200);
const block = (rows, extra) => Object.assign({ ok: true, rows: rows || [] }, extra || {});

/** Live committed scout artifacts on the site (workflows push these even when FIREBASE_SA is missing). */
async function liveJson(fetchImpl, path, now) {
	if (!fetchImpl) return null;
	try {
		const res = await fetchImpl(ORIGIN + path + '?t=' + Math.floor((Number(now) || Date.now()) / 3600000), {
			signal: AbortSignal.timeout(10000),
			cache: 'no-store',
		});
		if (!res.ok) return null;
		return await res.json();
	} catch (_) {
		return null;
	}
}

/** Seed Firestore learn from a live artifact once so health / Learn stop saying never_run (#5090). */
async function seedLearnFromArtifact(db, scout, at, stats) {
	if (!db || !at) return null;
	try {
		const prior = await Learn.loadDb(db, scout);
		if (prior.runs > 0) return prior;
		return await Learn.upsertState(
			db,
			Object.assign(Learn.emptyState(scout), {
				scout,
				private: true,
				at,
				runs: 1,
				lastStats: stats || {},
				lessons: ['Seeded from live artifact while FIREBASE_SERVICE_ACCOUNT was missing in Actions (#5090).'],
			})
		);
	} catch (_) {
		return null;
	}
}

function draftsStamp(rows) {
	const list = Array.isArray(rows) ? rows : [];
	let latest = '';
	for (const row of list) {
		const at = row && (row.createdAt || row.at || '');
		if (at && at > latest) latest = at;
	}
	return latest;
}

const workflow = (id, file, label, note) => ({
	id,
	job: file,
	label,
	note,
	url: 'https://github.com/' + REPO + '/actions/workflows/' + file,
});

const RUN_ACTIONS = [
	{
		id: 'engagementScout',
		job: 'engagementScout',
		label: 'Run engagement scout',
		op: 'run-job',
		key: 'scouts:engagement',
		note: 'Meta engagement scout (#3613): cloud + Mac + Reddit envelope.',
	},
	workflow('tool-scout', 'tool-scout.yml', 'Tool scout workflow', 'Weekly arsenal audit; draft PR only.'),
	workflow('field-sweep', 'field-sweep.yml', 'Field sweep workflow', 'Daily proposals for the social hub.'),
	workflow('trending', 'scout-trending-drafts.yml', 'Trending drafts workflow', 'Hashtag drafts; never auto-posts.'),
	workflow(
		'posts',
		'posts-scout.yml',
		'Posts scout workflow',
		'Daily 2D/3D post, card and flyer drafts; never auto-posts.'
	),
	workflow('hound', 'hound-scouts.yml', 'Hound pack workflow', 'Inverse-funnel leads; human gate.'),
	workflow('buffer-media', 'buffer-media-scout.yml', 'Buffer media workflow', 'LinkedIn doc/media watch + remedia.'),
	workflow('promoter', 'promoter-scout.yml', 'Promoter scout workflow', 'Directories/galleries; no auto-email.'),
	{
		id: 'agency-prospect',
		job: 'agency-prospect-scout.yml',
		label: 'Agency prospect (outreach repo)',
		note: 'Runs in kaanmuar/qa-lab-outreach; ingest via scripts/agency-scout-ingest.js.',
		url: 'https://github.com/kaanmuar/qa-lab-outreach/actions',
	},
	{
		id: 'liveReportsScout',
		job: 'liveReportsScout',
		label: 'Run Live Reports scout',
		op: 'run-job',
		key: 'scouts:live-reports',
		note: 'Watch index + since + CI; dispatch cards_only / social_only / full (#4723).',
	},
	{
		id: 'urlRunScout',
		job: 'urlRunScout',
		label: 'Run URL-run health scout',
		op: 'run-job',
		key: 'scouts:url-run',
		note: 'Canary probe + soft preview; alert on 403/bot-protection (#5044).',
	},
	{
		id: 'pagesWeightScout',
		job: 'pagesWeightScout',
		label: 'Run Pages weight scout',
		op: 'run-job',
		key: 'scouts:pages-weight',
		note: 'Pages artifact vs the 1 GiB cap; heaviest group and its Release offload (#4740).',
	},
	{
		id: 'marketingHealthScout',
		job: 'marketingHealthScout',
		label: 'Run Marketing health scout',
		op: 'run-job',
		key: 'scouts:marketing-health',
		note: 'LinkedIn day empty streak + company URL pool + Live Report coverage (#5352).',
	},
	workflow(
		'repo-clones',
		'repo-clone-scout.yml',
		'Repo clone scout',
		'Weekly Blindar fork / mimic radar; learns on repo-clones (#4903 / #4988).'
	),
];

const healthStatus = (at, ok) => {
	if (!at) return { ok: false, status: 'never_run' };
	if (ok === false) return { ok: false, status: 'stale' };
	return { ok: true, status: 'ok' };
};

const OUTREACH_REPO = 'kaanmuar/qa-lab-outreach';

/** Jobs Jarvis may start when scout health is never_run (#5090). */
const BOOTSTRAP = {
	engagement: { type: 'cloud', job: 'engagementScout' },
	tool: { type: 'github', job: 'tool-scout.yml' },
	trending: { type: 'github', job: 'scout-trending-drafts.yml' },
	posts: { type: 'github', job: 'posts-scout.yml' },
	'field-sweep': { type: 'github', job: 'field-sweep.yml' },
	hound: { type: 'github', job: 'hound-scouts.yml' },
	'buffer-media': { type: 'github', job: 'buffer-media-scout.yml' },
	promoter: { type: 'github', job: 'promoter-scout.yml' },
	'agency-prospect': { type: 'github', job: 'agency-prospect-scout.yml', repo: OUTREACH_REPO },
	'live-reports': { type: 'cloud', job: 'liveReportsScout' },
	'pages-weight': { type: 'cloud', job: 'pagesWeightScout' },
	'marketing-health': { type: 'cloud', job: 'marketingHealthScout' },
	'repo-clones': { type: 'github', job: 'repo-clone-scout.yml' },
};

function bootstrapJobs(healthRows) {
	return (healthRows || [])
		.filter((row) => row && row.status === 'never_run' && BOOTSTRAP[row.scout])
		.map((row) => Object.assign({ scout: row.scout, label: row.label || row.scout }, BOOTSTRAP[row.scout]));
}

async function metaFromDb(db) {
	if (!db) return null;
	try {
		const snap = await db.collection('engagement_meta_runs').orderBy('at', 'desc').limit(1).get();
		return snap.docs[0] ? Object.assign({ id: snap.docs[0].id }, snap.docs[0].data()) : null;
	} catch (error) {
		return { error: clean(error) };
	}
}

async function recentMetaRuns(db, limit) {
	if (!db) return [];
	try {
		const snap = await db
			.collection('engagement_meta_runs')
			.orderBy('at', 'desc')
			.limit(limit || 6)
			.get();
		return snap.docs.map((d) => {
			const row = d.data();
			return {
				at: row.at || d.id,
				label: row.at || d.id,
				ms: row.ms,
				needs: Array.isArray(row.needs) ? row.needs.length : 0,
				passes: row.passes ? Object.keys(row.passes).length : 0,
				note: (row.passes ? Object.keys(row.passes).join(', ') : '') || '',
			};
		});
	} catch (error) {
		return [];
	}
}

async function learnStub(db, scout, needs, extra) {
	const id = Learn.normalizeScout(scout);
	const link = (extra && extra.link) || null;
	if (!db) {
		needs.push(id + ': no db; using static stub.');
		return { ok: true, latest: '', at: '', runs: 0, stats: {}, link, rows: [] };
	}
	try {
		const data = await Learn.loadDb(db, id);
		const stats = data.lastStats || {};
		const rows =
			typeof (extra && extra.rows) === 'function'
				? extra.rows(stats, data)
				: [
						{
							id: id + '-last',
							label: (data.runs || 0) + ' learn run' + (data.runs === 1 ? '' : 's'),
							note: data.at || '',
							status: data.runs ? 'ok' : 'stale',
						},
					];
		return {
			ok: true,
			latest: data.at || '',
			at: data.at || '',
			runs: data.runs || 0,
			stats,
			link,
			rows,
		};
	} catch (error) {
		needs.push(id + ': ' + clean(error));
		return { ok: false, latest: '', at: '', runs: 0, stats: {}, link, rows: [], error: clean(error) };
	}
}

// Lead mirror rows (#4745): hound_leads is written by scripts/hound-scouts/leads-mirror.js (#4744). Read-only here; one
// bounded read, no per-lead drafts. Open = not paid/rejected/expired; overdue = still waiting on a human past its SLA.
const HOUND_CLOSED = ['paid', 'rejected', 'expired'];
async function houndLeadRows(db, needs, now) {
	const at = Number(now) || Date.now();
	try {
		const snap = await db
			.collection('hound_leads')
			.select('state', 'sla_due_at', 'intent_heat_score', 'title', 'soft_preview_url')
			.limit(300)
			.get();
		const leads = snap.docs.map((d) => Object.assign({ id: d.id }, d.data()));
		if (!leads.length) {
			return [
				{
					id: 'hound-leads-empty',
					label: 'No leads mirrored yet',
					note: 'Run node scripts/hound-scouts/leads-mirror.js --apply after triage.',
					status: 'stale',
				},
			];
		}
		const byState = {};
		const open = leads.filter((l) => !HOUND_CLOSED.includes(l.state));
		leads.forEach((l) => {
			byState[l.state] = (byState[l.state] || 0) + 1;
		});
		const overdue = open
			.filter((l) => (l.state === 'queued' || l.state === 'scored') && Date.parse(l.sla_due_at) < at)
			.sort((a, b) => Date.parse(a.sla_due_at) - Date.parse(b.sla_due_at));
		const states = Object.keys(byState)
			.sort()
			.map((k) => k + ' ' + byState[k])
			.join(' · ');
		const rows = [
			{
				id: 'hound-leads',
				label: open.length + ' open lead' + (open.length === 1 ? '' : 's') + ' / ' + leads.length + ' total',
				note: states,
				status: overdue.length ? 'review' : 'ok',
			},
		];
		if (overdue.length) {
			const oldest = overdue[0];
			rows.push({
				id: 'hound-sla',
				label: overdue.length + ' past SLA',
				note:
					'oldest ' +
					Math.round((at - Date.parse(oldest.sla_due_at)) / 3600000) +
					'h late: ' +
					String(oldest.title || '').slice(0, 80),
				status: 'review',
			});
		}
		return rows;
	} catch (error) {
		needs.push('hound leads: ' + clean(error));
		return [];
	}
}

async function houndStub(db, needs) {
	const link = {
		label: 'hound-scouts.js',
		url: 'https://github.com/' + REPO + '/blob/main/scripts/hound-scouts.js',
		purpose:
			'Inverse-funnel loop (#4599): queue in assets/social/hound-queue.json; lead state machine in assets/social/hound-leads.json; human SLA via node scripts/hound-scouts/triage.js; soft preview URLs ?from=hound&lid=; never auto-send.',
	};
	const out = await learnStub(db, 'hound', needs, {
		link,
		rows: (stats) => [
			{
				id: 'hound-last',
				label: (Number(stats.queued) || 0) + ' queued / ' + (Number(stats.hits) || 0) + ' hits',
				note: 'topHeat ' + (Number(stats.topHeat) || 0),
				status: 'review',
				url: 'https://github.com/' + REPO + '/blob/main/assets/social/hound-leads.json',
			},
		],
	});
	if (db) out.rows = (out.rows || []).concat(await houndLeadRows(db, needs));
	return Object.assign(out, { queued: Number(out.stats.queued) || 0 });
}

async function trendingStub(db, needs, fetchImpl, now) {
	const link = {
		label: 'scout-trending-drafts.js',
		url: 'https://github.com/' + REPO + '/blob/main/scripts/scout-trending-drafts.js',
		purpose: 'Weekly hashtag drafts for Jarvis review (#3814); file-first, no auto-publish.',
	};
	let live = null;
	try {
		live = await liveJson(fetchImpl, '/assets/social/scout-drafts.json', now);
	} catch (error) {
		needs.push('trending live: ' + clean(error));
	}
	const liveRows = Array.isArray(live) ? live : [];
	const liveAt = draftsStamp(liveRows);
	let store = null;
	if (db) {
		try {
			const snap = await db.collection('jarvis_settings').doc('scout-drafts').get();
			store = snap.exists ? snap.data() : null;
		} catch (error) {
			needs.push('trending: ' + clean(error));
			return {
				ok: false,
				drafts: liveRows.length || null,
				latest: liveAt,
				at: liveAt,
				link,
				rows: [],
				error: clean(error),
			};
		}
	} else if (!liveRows.length) {
		needs.push('trending: no db; using static stub.');
	}
	const storeDrafts = store && Array.isArray(store.drafts) ? store.drafts : [];
	const drafts = liveRows.length ? liveRows : storeDrafts;
	const latest = liveAt || (store && store.at) || draftsStamp(storeDrafts) || '';
	return {
		ok: true,
		drafts: drafts.length,
		latest,
		at: latest,
		link,
		rows: drafts
			.filter((d) => d && typeof d === 'object')
			.slice(0, 20)
			.map((d, i) => ({
				id: d.id || String(i),
				label: d.title || d.hook || d.draft || d.id || 'draft ' + (i + 1),
				note: d.network || d.tag || '',
				status: d.status || 'pending',
				url: d.url || '',
			})),
	};
}

async function postsStub(db, needs, fetchImpl, now) {
	const link = {
		label: 'posts-scout.js',
		url: 'https://github.com/' + REPO + '/blob/main/scripts/posts-scout.js',
		purpose:
			'Daily 2D/3D posts, cards, flyers and covers for every network and topic (#5404); file-first, no auto-publish.',
	};
	let live = null;
	try {
		live = await liveJson(fetchImpl, '/assets/social/posts-scout.json', now);
	} catch (error) {
		needs.push('posts live: ' + clean(error));
	}
	const liveDrafts = live && Array.isArray(live.drafts) ? live.drafts : Array.isArray(live) ? live : [];
	const liveAt = (live && live.at) || draftsStamp(liveDrafts);
	const report = (live && live.report) || {};
	if (liveAt && now - Date.parse(liveAt) > 36 * 3600000) needs.push('posts scout: last run is older than 36h.');
	if (report.ok === false) needs.push('posts scout: coverage gaps on the last run.');
	const learn = await learnStub(db, 'posts', needs, { link });
	if (liveAt && !(learn.runs > 0)) {
		await seedLearnFromArtifact(db, 'posts', liveAt, {
			drafts: liveDrafts.length,
			topics: report.topics || 0,
			networks: report.networks || 0,
			d2: report.dims && report.dims['2d'],
			d3: report.dims && report.dims['3d'],
			trends: report.trends || 0,
			ok: report.ok !== false,
		});
		Object.assign(learn, { at: liveAt, latest: liveAt, runs: Math.max(1, learn.runs || 0) });
	}
	const latest = liveAt || learn.latest || '';
	return {
		ok: learn.ok !== false,
		drafts: liveDrafts.length || Number(learn.stats.drafts) || 0,
		latest,
		at: latest,
		runs: learn.runs || 0,
		stats: Object.assign({}, learn.stats, report),
		link,
		report,
		rows: liveDrafts
			.filter((d) => d && typeof d === 'object')
			.slice(0, 24)
			.map((d, i) => ({
				id: d.id || String(i),
				label:
					(d.topic || d.id || 'draft ' + (i + 1)) + (d.format ? ' · ' + d.format : '') + (d.dim ? ' · ' + d.dim : ''),
				note: [d.network, d.lang, d.trend ? '#' + d.trend : '', d.caption].filter(Boolean).join(' · ').slice(0, 160),
				status: d.status || 'draft',
				url: d.url || '',
			})),
	};
}

async function source(ctx) {
	const needs = [];
	const now = ctx.now || Date.now();

	let meta = null;
	let engagement = null;
	if (ctx.peer) {
		try {
			engagement = await ctx.peer('engagement');
			if (engagement && engagement.metaScout) meta = engagement.metaScout;
		} catch (error) {
			needs.push('engagement: ' + clean(error));
		}
	}
	if (!meta) meta = await metaFromDb(ctx.db);
	if (!meta) needs.push('Meta scout: no engagement_meta_runs yet.');

	let tools = null;
	if (ctx.peer) {
		try {
			const gw = await ctx.peer('github-work');
			tools = gw && gw.scout ? gw.scout : null;
			if (gw && !gw.scout) needs.push('Tool scout: github-work has no scout part.');
		} catch (error) {
			needs.push('github-work: ' + clean(error));
		}
	} else {
		needs.push('github-work: no peer hook.');
	}

	const trending = await trendingStub(ctx.db, needs, ctx.fetch, now);
	const posts = await postsStub(ctx.db, needs, ctx.fetch, now);
	const trendingLearn = await learnStub(ctx.db, 'trending', needs, { link: trending.link || null });
	if (trending.latest && !(trendingLearn.runs > 0)) {
		await seedLearnFromArtifact(ctx.db, 'trending', trending.latest, { drafts: trending.drafts || 0 });
		Object.assign(trendingLearn, {
			at: trending.latest,
			latest: trending.latest,
			runs: Math.max(1, trendingLearn.runs || 0),
		});
	}
	const hound = await houndStub(ctx.db, needs);
	const fieldSweep = await learnStub(ctx.db, 'field-sweep', needs, {
		link: {
			label: 'field-sweep.js',
			url: 'https://github.com/' + REPO + '/blob/main/scripts/field-sweep.js',
			purpose: 'Daily field proposals into assets/social/proposals.json; hub approve/dismiss only.',
		},
		rows: (stats) => [
			{
				id: 'field-sweep-last',
				label: (Number(stats.proposed) || 0) + ' proposed / ' + (Number(stats.sources) || 0) + ' sources',
				note: (Number(stats.failedSources) || 0) + ' failed sources',
				status: Number(stats.failedSources) ? 'stale' : 'ok',
				url: 'https://github.com/' + REPO + '/blob/main/assets/social/proposals.json',
			},
		],
	});
	if (!(fieldSweep.runs > 0)) {
		const proposals = await liveJson(ctx.fetch, '/assets/social/proposals.json', now);
		const built = proposals && (proposals.built || (proposals.learn && proposals.learn.at) || '');
		if (built) {
			const proposed = Array.isArray(proposals.proposals) ? proposals.proposals.length : 0;
			const sources =
				proposals.sources && typeof proposals.sources === 'object' ? Object.keys(proposals.sources).length : 0;
			await seedLearnFromArtifact(ctx.db, 'field-sweep', built, { proposed, sources, failedSources: 0 });
			Object.assign(fieldSweep, {
				at: built,
				latest: built,
				runs: 1,
				stats: Object.assign({}, fieldSweep.stats, { proposed, sources }),
			});
		}
	}
	const bufferMedia = await learnStub(ctx.db, 'buffer-media', needs, {
		link: {
			label: 'buffer-media-scout.js',
			url: 'https://github.com/' + REPO + '/blob/main/scripts/buffer-media-scout.js',
			purpose: 'Watch Buffer LinkedIn docs / ledger media; remedia stranded Pages /document/ URLs (#4681).',
		},
		rows: (stats) => [
			{
				id: 'buffer-media-last',
				label: (Number(stats.findings) || Number(stats.total) || 0) + ' finding(s)',
				note: stats.needsRemedia ? 'needs remedia' : 'clean',
				status: stats.needsRemedia ? 'stale' : 'ok',
				url: 'https://github.com/' + REPO + '/blob/main/assets/social/buffer-media.json',
			},
		],
	});
	if (!(bufferMedia.runs > 0)) {
		const media = await liveJson(ctx.fetch, '/assets/social/buffer-media.json', now);
		const at = media && (media.at || (media.learn && media.learn.at) || '');
		if (at) {
			const stats = {
				findings: Number(media.total) || 0,
				total: Number(media.total) || 0,
				needsRemedia: !!media.needsRemedia,
			};
			await seedLearnFromArtifact(ctx.db, 'buffer-media', at, stats);
			Object.assign(bufferMedia, { at, latest: at, runs: 1, stats: Object.assign({}, bufferMedia.stats, stats) });
		}
	}
	const promoter = await learnStub(ctx.db, 'promoter', needs, {
		link: {
			label: 'promoter-scout.js',
			url: 'https://github.com/' + REPO + '/blob/main/scripts/promoter-scout.js',
			purpose: 'Worldwide directories/galleries/awards; enrich contacts; Carlos drafts intros (#4151).',
		},
		rows: (stats) => [
			{
				id: 'promoter-last',
				label: (Number(stats.candidates) || 0) + ' candidates / ' + (Number(stats.reachable) || 0) + ' reachable',
				note: (Number(stats.discovered) || 0) + ' AI-discovered',
				status: 'review',
				url: 'https://github.com/' + REPO + '/actions/workflows/promoter-scout.yml',
			},
		],
	});
	const agencyProspect = await learnStub(ctx.db, 'agency-prospect', needs, {
		link: {
			label: 'agency-scout-ingest.js',
			url: 'https://github.com/' + REPO + '/blob/main/scripts/agency-scout-ingest.js',
			purpose: 'Private agency Sheet growth (#4638 / #4641); Instantly buy-click stays operational-only.',
		},
		rows: (stats) => [
			{
				id: 'agency-prospect-last',
				label: '+' + (Number(stats.added) || 0) + ' domains / ' + (Number(stats.rows) || 0) + ' master',
				note: (Number(stats.withEmail) || 0) + ' with email',
				status: stats.sheetOk ? 'ok' : 'stale',
			},
		],
	});
	const emailProspect = await learnStub(ctx.db, 'email-prospect', needs, {
		link: {
			label: 'email-prospect-scout/monitor.js',
			url: 'https://github.com/' + REPO + '/blob/main/scripts/email-prospect-scout/monitor.js',
			purpose: 'Personal Gmail→ICP→Instantly Sequence C monitor (#5391); Learn + Console on opens/replies.',
		},
		rows: (stats) => [
			{
				id: 'email-prospect-last',
				label:
					(Number(stats.active) || 0) +
					'/' +
					(Number(stats.campaigns) || 0) +
					' active · ' +
					(Number(stats.leads) || 0) +
					' leads',
				note:
					'opens ' +
					(Number(stats.opens) || 0) +
					' · replies ' +
					(Number(stats.replies) || 0) +
					' · clicks ' +
					(Number(stats.clicks) || 0),
				status: stats.ok === false ? 'stale' : 'ok',
			},
		],
	});
	const liveReports = await learnStub(ctx.db, 'live-reports', needs, {
		link: {
			label: 'live-reports-scout.js',
			url: 'https://github.com/' + REPO + '/blob/main/functions/live-reports-scout.js',
			purpose: 'Watch public index + state.since + CI; dispatch catch-up when quiet or stuck (#4723).',
		},
		rows: (stats) => [
			{
				id: 'live-reports-last',
				label:
					(stats.acted ? 'acted ' + stats.acted : 'watched') +
					(Number.isFinite(stats.count) ? ' · count ' + stats.count : ''),
				note: stats.why || stats.since || '',
				status: stats.ok === false ? 'stale' : 'ok',
			},
		],
	});
	const pagesWeight = await learnStub(ctx.db, 'pages-weight', needs, {
		link: {
			label: 'pages-weight-scout.js',
			url: 'https://github.com/' + REPO + '/blob/main/functions/pages-weight-scout.js',
			purpose: "Pages artifact vs GitHub's 1 GiB cap; heavy groups ride the batch Release (#4643 / #4740).",
		},
		rows: (stats) => [
			{
				id: 'pages-weight-last',
				label:
					(Number(stats.bytes) ? (Number(stats.bytes) / 1048576).toFixed(1) + ' MB' : 'no report') +
					(Number.isFinite(stats.pct) ? ' · ' + stats.pct + '% of 1 GiB' : '') +
					(stats.acted ? ' · ' + stats.acted : ''),
				note: stats.why || '',
				status: stats.ok === false ? 'stale' : 'ok',
				url: 'https://carlosandmunoz.com/assets/pages-weight.json',
			},
		],
	});
	const marketingHealth = await learnStub(ctx.db, 'marketing-health', needs, {
		link: {
			label: 'marketing-health-scout.js',
			url: 'https://github.com/' + REPO + '/blob/main/functions/marketing-health-scout.js',
			purpose:
				'Watch marketing_sync LinkedIn empty streak and company URL pool; refill needs personal /in/ rows (#5352 / #3572).',
		},
		rows: (stats) => [
			{
				id: 'marketing-health-last',
				label:
					(stats.level || (stats.ok === false ? 'unhealthy' : 'ok')) +
					(Number(stats.emptyStreak) ? ' · streak ' + stats.emptyStreak : '') +
					(Number(stats.companyUrls) ? ' · company ' + stats.companyUrls : '') +
					(Number.isFinite(stats.livePct) ? ' · live ' + stats.livePct + '%' : ''),
				note: stats.why || stats.playbook || '',
				status: stats.ok === false ? 'stale' : 'ok',
			},
		],
	});
	const urlRun = await learnStub(ctx.db, 'url-run', needs, {
		link: {
			label: 'url-run-scout.js',
			url: 'https://github.com/' + REPO + '/blob/main/functions/url-run-scout.js',
			purpose: 'Canary probe + soft preview; alert on 403/bot-protection holding URL report runs (#5044).',
		},
		rows: (stats) => [
			{
				id: 'url-run-last',
				label: (stats.level || (stats.ok === false ? 'unhealthy' : 'ok')) + (stats.acted ? ' · ' + stats.acted : ''),
				note: stats.why || stats.canary || '',
				status: stats.ok === false ? 'stale' : 'ok',
			},
		],
	});
	const holidays = await learnStub(ctx.db, 'holidays', needs, {
		link: {
			label: 'holiday-scout.js',
			url: 'https://github.com/' + REPO + '/blob/main/functions/holiday-scout.js',
			purpose: 'Pre-holiday outreach boost (#5403): campaigns keep sending; the prospect target grows daily in the 14 days before.',
		},
		rows: (stats) => [
			{
				id: 'holidays-last',
				label: '+' + (Number(stats.extra) || 0) + ' prospects · day ' + (Number(stats.streak) || 0),
				note: stats.next ? 'before ' + stats.next : 'no date in the next 14 days',
				status: Number(stats.upcoming) ? 'ok' : 'stale',
			},
		],
	});
	const repoClones = await learnStub(ctx.db, 'repo-clones', needs, {
		link: {
			label: 'repo-clone-scout.js',
			url: 'https://github.com/' + REPO + '/blob/main/scripts/repo-clone-scout.js',
			purpose: 'Blindar fork / mimic radar; human gate on commercial clones (#4903 / #4988).',
		},
		rows: (stats) => {
			const hits = Number(stats.hitCount) || (Array.isArray(stats.clones) ? stats.clones.length : 0);
			const alerts = Number(stats.alertCount) || 0;
			const top =
				Array.isArray(stats.clones) && stats.clones[0] && stats.clones[0].repo ? stats.clones[0].repo.full_name : '';
			return [
				{
					id: 'repo-clones-last',
					label:
						(Number(stats.forkCount) || 0) +
						' fork(s) · ' +
						hits +
						' hit(s)' +
						(alerts ? ' · ' + alerts + ' alert(s)' : ''),
					note: top || 'no ranked hits yet',
					status: alerts ? 'review' : hits ? 'ok' : 'stale',
					url: 'https://github.com/' + REPO + '/actions/workflows/repo-clone-scout.yml',
				},
			];
		},
	});
	let agency = null;
	try {
		const snap = ctx.db ? await ctx.db.collection('jarvis_settings').doc('marketing_sync').get() : null;
		agency = snap && snap.exists && snap.data() && snap.data().agency ? snap.data().agency : null;
	} catch (error) {
		needs.push('agency scout: ' + clean(error));
	}
	const runs = await recentMetaRuns(ctx.db, 8);
	const candidateList = tools && Array.isArray(tools.candidates) ? tools.candidates : [];
	const toolRows = candidateList.length
		? candidateList
				.filter((c) => c && typeof c === 'object')
				.slice(0, 20)
				.map((c) => ({
					label: c.name || c.repo || c.id,
					note: c.why || c.note || '',
					url: c.url || '',
					status: c.status || 'new',
				}))
		: tools && tools.run
			? [{ label: 'Latest tool-scout run', note: tools.run.pr || tools.run.at || '', url: tools.run.url || '' }]
			: [];

	const rowHealth = (scout, label, at, okFlag, note) => {
		const hs = healthStatus(at, okFlag);
		return { scout, label, at: at || '', ok: hs.ok, status: hs.status, note: note || '' };
	};
	const toolRun = tools && tools.run;
	const toolLearnAt = (tools && tools.learn && tools.learn.at) || '';
	const toolAt = (toolRun && (toolRun.at || toolRun.date)) || toolLearnAt || '';
	const trendingAt = trendingLearn.latest || trending.latest || '';
	const healthRows = [
		rowHealth('engagement', 'Engagement meta', (meta && (meta.at || meta.endedAt)) || '', !(meta && meta.error)),
		rowHealth('tool', 'Tool scout', toolAt, !!(toolRun || toolLearnAt)),
		rowHealth('trending', 'Trending drafts', trendingAt, trending.ok !== false && !!(trendingLearn.runs || trendingAt)),
		rowHealth('posts', 'Posts scout', posts.latest || '', posts.ok !== false && !!(posts.runs || posts.latest)),
		rowHealth(
			'field-sweep',
			'Field sweep',
			fieldSweep.latest || '',
			fieldSweep.ok !== false && !!(fieldSweep.runs || fieldSweep.latest)
		),
		rowHealth('hound', 'Hound pack', hound.latest || '', hound.ok !== false && !!hound.latest),
		rowHealth(
			'buffer-media',
			'Buffer media',
			bufferMedia.latest || '',
			bufferMedia.ok !== false && !!(bufferMedia.runs || bufferMedia.latest)
		),
		rowHealth('promoter', 'Promoter', promoter.latest || '', promoter.ok !== false && !!promoter.runs),
		rowHealth(
			'agency-prospect',
			'Agency prospect (learn)',
			agencyProspect.latest || '',
			agencyProspect.ok !== false && !!agencyProspect.runs
		),
		rowHealth(
			'email-prospect',
			'Email prospect (EP5391)',
			emailProspect.latest || '',
			emailProspect.ok !== false && !!emailProspect.runs
		),
		rowHealth('live-reports', 'Live Reports', liveReports.latest || '', liveReports.ok !== false && !!liveReports.runs),
		rowHealth('pages-weight', 'Pages weight', pagesWeight.latest || '', pagesWeight.ok !== false && !!pagesWeight.runs),
		rowHealth(
			'marketing-health',
			'Marketing health',
			marketingHealth.latest || '',
			marketingHealth.ok !== false && !!marketingHealth.runs
		),
		rowHealth('url-run', 'URL run', urlRun.latest || '', urlRun.ok !== false && !!urlRun.runs),
		rowHealth('holidays', 'Holiday boost', holidays.latest || '', holidays.ok !== false && !!holidays.runs),
		rowHealth('repo-clones', 'Repo clones', repoClones.latest || '', repoClones.ok !== false && !!repoClones.runs),
		rowHealth(
			'agency',
			'Agency buy-click (ops)',
			(agency && agency.scout && agency.scout.at) || (agency && agency.at) || '',
			!!(agency && agency.scout),
			agency && agency.campaign
				? 'buy-click ' +
						(agency.campaign.statusLabel || agency.campaign.status || '') +
						' · sent ' +
						(agency.campaign.sent || 0) +
						' · replies ' +
						(agency.campaign.replies || 0)
				: ''
		),
	];

	const kpis = [
		{ label: 'Meta runs (shown)', value: runs.length },
		{ label: 'Tool PR', value: tools && tools.run ? tools.run.pr : null },
		{ label: 'Trending drafts', value: trending.drafts },
		{ label: 'Post drafts', value: posts.drafts },
		{ label: 'Hound queued', value: hound.queued },
		{ label: 'Field proposals', value: Number(fieldSweep.stats.proposed) || null },
		{ label: 'Buffer findings', value: Number(bufferMedia.stats.findings) || Number(bufferMedia.stats.total) || null },
		{ label: 'Promoter reachable', value: Number(promoter.stats.reachable) || null },
		{ label: 'Agency rows', value: agency && agency.scout ? agency.scout.masterRows : null },
		{ label: 'Live Reports count', value: Number(liveReports.stats.count) || null },
		{
			label: 'Pages MB',
			value: Number(pagesWeight.stats.bytes) ? Math.round(Number(pagesWeight.stats.bytes) / 1048576) : null,
		},
		{ label: 'URL run ok', value: urlRun.stats && urlRun.stats.ok === false ? 0 : urlRun.runs ? 1 : null },
		{ label: 'Scout actions', value: RUN_ACTIONS.length },
	];

	const agencyRows = agency
		? [
				{
					label: 'Master rows',
					note: String((agency.scout && agency.scout.masterRows) || ''),
					status: 'ok',
				},
				{
					label: 'Buy-click campaign',
					note:
						((agency.campaign && (agency.campaign.statusLabel || agency.campaign.status)) || '—') +
						' · sent ' +
						((agency.campaign && agency.campaign.sent) || 0) +
						' · replies ' +
						((agency.campaign && agency.campaign.replies) || 0),
					status: agency.campaign ? 'ok' : 'stale',
					url: agency.sheetUrl || '',
				},
				{
					label: 'Sheet contact_issue',
					note: String((agency.sheet && agency.sheet.contact_issue) || 0),
					status: agency.sheet && agency.sheet.contact_issue ? 'stale' : 'ok',
				},
				{
					label: 'No email (manual)',
					note: String((agency.sheet && agency.sheet.no_email) || 0),
					status: 'ok',
				},
			]
		: [];

	return {
		ok: true,
		kpis,
		health: block(healthRows),
		engagement: block(runs, {
			runs: runs.length,
			drafts: engagement && engagement.waiting ? engagement.waiting.length : 0,
			at: meta && (meta.at || meta.endedAt),
			stale: meta && meta.error ? 'true' : 'false',
		}),
		meta,
		tools: block(toolRows, tools || {}),
		trending: block(trending.rows || [], {
			ok: trending.ok !== false,
			drafts: trending.drafts,
			at: trending.latest,
			latest: trending.latest,
			link: trending.link || null,
			summary: trending.link && trending.link.purpose,
		}),
		posts: block(posts.rows || [], {
			ok: posts.ok !== false,
			drafts: posts.drafts,
			at: posts.latest,
			latest: posts.latest,
			runs: posts.runs,
			link: posts.link || null,
			summary: (posts.report && posts.report.summary) || (posts.link && posts.link.purpose),
			dims: posts.report && posts.report.dims,
			missing: posts.report && posts.report.missing,
		}),
		hound: block(hound.rows || [], {
			ok: hound.ok !== false,
			queued: hound.queued,
			at: hound.latest,
			latest: hound.latest,
			link: hound.link || null,
			summary: hound.link && hound.link.purpose,
		}),
		'field-sweep': block(fieldSweep.rows || [], {
			ok: fieldSweep.ok !== false,
			at: fieldSweep.latest,
			latest: fieldSweep.latest,
			runs: fieldSweep.runs,
			link: fieldSweep.link || null,
			summary: fieldSweep.link && fieldSweep.link.purpose,
		}),
		'buffer-media': block(bufferMedia.rows || [], {
			ok: bufferMedia.ok !== false,
			at: bufferMedia.latest,
			latest: bufferMedia.latest,
			runs: bufferMedia.runs,
			link: bufferMedia.link || null,
			summary: bufferMedia.link && bufferMedia.link.purpose,
		}),
		promoter: block(promoter.rows || [], {
			ok: promoter.ok !== false,
			at: promoter.latest,
			latest: promoter.latest,
			runs: promoter.runs,
			link: promoter.link || null,
			summary: promoter.link && promoter.link.purpose,
		}),
		'agency-prospect': block(agencyProspect.rows || [], {
			ok: agencyProspect.ok !== false,
			at: agencyProspect.latest,
			latest: agencyProspect.latest,
			runs: agencyProspect.runs,
			link: agencyProspect.link || null,
			summary: agencyProspect.link && agencyProspect.link.purpose,
		}),
		'email-prospect': block(emailProspect.rows || [], {
			ok: emailProspect.ok !== false,
			at: emailProspect.latest,
			latest: emailProspect.latest,
			runs: emailProspect.runs,
			link: emailProspect.link || null,
			summary: emailProspect.link && emailProspect.link.purpose,
		}),
		'live-reports': block(liveReports.rows || [], {
			ok: liveReports.ok !== false,
			at: liveReports.latest,
			latest: liveReports.latest,
			runs: liveReports.runs,
			link: liveReports.link || null,
			summary: liveReports.link && liveReports.link.purpose,
		}),
		'pages-weight': block(pagesWeight.rows || [], {
			ok: pagesWeight.ok !== false,
			at: pagesWeight.latest,
			latest: pagesWeight.latest,
			runs: pagesWeight.runs,
			link: pagesWeight.link || null,
			summary: pagesWeight.link && pagesWeight.link.purpose,
		}),
		'marketing-health': block(marketingHealth.rows || [], {
			ok: marketingHealth.ok !== false,
			at: marketingHealth.latest,
			latest: marketingHealth.latest,
			runs: marketingHealth.runs,
			link: marketingHealth.link || null,
			summary: marketingHealth.link && marketingHealth.link.purpose,
		}),
		'url-run': block(urlRun.rows || [], {
			ok: urlRun.ok !== false,
			at: urlRun.latest,
			latest: urlRun.latest,
			runs: urlRun.runs,
			link: urlRun.link || null,
			summary: urlRun.link && urlRun.link.purpose,
		}),
		holidays: block(holidays.rows || [], {
			ok: holidays.ok !== false,
			at: holidays.latest,
			latest: holidays.latest,
			runs: holidays.runs,
			link: holidays.link || null,
			summary: holidays.link && holidays.link.purpose,
		}),
		'repo-clones': block(repoClones.rows || [], {
			ok: repoClones.ok !== false,
			at: repoClones.latest,
			latest: repoClones.latest,
			runs: repoClones.runs,
			link: repoClones.link || null,
			summary: repoClones.link && repoClones.link.purpose,
		}),
		agency: block(agencyRows, {
			at: (agency && agency.at) || (agency && agency.scout && agency.scout.at) || '',
			masterRows: agency && agency.scout ? agency.scout.masterRows : 0,
			campaign: agency && agency.campaign ? agency.campaign : null,
			sheet: agency && agency.sheet ? agency.sheet : null,
			summary: agency
				? 'Agency prospect scout + Instantly buy-click (#4638 / #4656).'
				: 'No agency-jarvis.json in the last outreach sync yet.',
		}),
		handoff: block([]),
		digest: block(runs, { summary: runs.length ? 'Latest meta scout runs.' : 'No digest yet.' }),
		runs,
		handoffs: [],
		actions: block(RUN_ACTIONS),
		links: block([
			{ label: 'Engagement tab', url: ORIGIN + '/admin.html#stats/engagement/1' },
			{ label: 'Learn tab', url: ORIGIN + '/admin.html#stats/learn/1' },
			{ label: 'Marketing · agency', url: ORIGIN + '/admin.html#stats/marketing/7' },
			{ label: 'Tool scout parent', url: 'https://github.com/' + REPO + '/issues/3828' },
			{ label: 'Trending #3814', url: 'https://github.com/' + REPO + '/issues/3814' },
			{ label: 'Posts scout #5404', url: 'https://github.com/' + REPO + '/issues/5404' },
			{ label: 'Hound #4581', url: 'https://github.com/' + REPO + '/issues/4581' },
			{ label: 'Buffer media #4681', url: 'https://github.com/' + REPO + '/issues/4681' },
			{ label: 'Promoter #4151', url: 'https://github.com/' + REPO + '/issues/4151' },
			{ label: 'Agency #4641', url: 'https://github.com/' + REPO + '/issues/4641' },
			{ label: 'Live Reports #4723', url: 'https://github.com/' + REPO + '/issues/4723' },
			{ label: 'Pages weight #4740', url: 'https://github.com/' + REPO + '/issues/4740' },
			{ label: 'Marketing health #5352', url: 'https://github.com/' + REPO + '/issues/5352' },
			{
				label: 'Scout learn skill',
				url: 'https://github.com/' + REPO + '/blob/main/.cursor/skills/scout-learn/SKILL.md',
			},
		]),
		needs,
		at: new Date(now).toISOString(),
	};
}

module.exports = {
	source,
	RUN_ACTIONS,
	BOOTSTRAP,
	bootstrapJobs,
	trendingStub,
	postsStub,
	houndStub,
	learnStub,
	healthStatus,
};
