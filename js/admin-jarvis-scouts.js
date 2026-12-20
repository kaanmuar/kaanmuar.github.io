/*
 * Jarvis Scouts tab (#4242): scout health, engagement meta, tool/trending scouts, handoff questions (#4237) and digest.
 * Reads scout-learn + scouts snapshot ops. Twin: android/.../ui/Scouts.kt.
 */
const SCOUT_LABEL = {
	tool: 'Tool scout',
	engagement: 'Engagement',
	'field-sweep': 'Field sweep',
	trending: 'Trending',
	posts: 'Posts scout',
	hound: 'Hound',
	'buffer-media': 'Buffer media',
	promoter: 'Promoter',
	'agency-prospect': 'Agency prospect',
	'email-prospect': 'Email prospect',
	'live-reports': 'Live Reports',
	'pages-weight': 'Pages weight',
	'marketing-health': 'Marketing health',
	'repo-clones': 'Repo clones',
	holidays: 'Holiday boost',
	agency: 'Agency buy-click',
};
const CADENCE = {
	tool: 7,
	engagement: 2,
	'field-sweep': 3,
	trending: 3,
	posts: 1,
	hound: 2,
	'buffer-media': 1,
	promoter: 7,
	'agency-prospect': 7,
	'email-prospect': 1,
	'live-reports': 2,
	'pages-weight': 7,
	'marketing-health': 1,
	'repo-clones': 7,
	holidays: 1,
	agency: 1,
};
const rowsOf = (block) => (block && Array.isArray(block.rows) ? block.rows : Array.isArray(block) ? block : []);

export function view(ctx) {
	const { panel, esc, fmt, when, waiting, briefPanel, goalsPanel, kpis, table, bars, needList, e, S, COLORS } = ctx;
	const scoutsSnap = e.scouts;
	const learn = e['scout-learn'];
	const engagement = e.engagement && e.engagement.ok ? e.engagement : null;
	const health = e.health && e.health.ok ? e.health : null;

	const scouts = (scoutsSnap && scoutsSnap.ok && scoutsSnap.scouts) || (learn && learn.scouts) || [];
	const open = (learn && learn.openQuestions) || [];
	const asked = (learn && learn.asked) || [];
	const cadence = (learn && learn.cadence) || CADENCE;
	const board = (learn && learn.board) || {};
	const tot = board.totals || {};

	const qCard = (q) => {
		const opts = (q.options || [])
			.map(
				(o) =>
					`<button type="button" class="jv-btn${o.id === 'later' ? '' : ' is-primary'}" data-learn-decide="${esc(o.id)}" data-id="${esc(q.id)}"${S.pending['learn:' + q.id] ? ' disabled' : ''}>${esc(o.label)}</button>`
			)
			.join('');
		return `<li class="jv-learn-q"><strong>${esc(SCOUT_LABEL[q.scout] || q.scout || '')}</strong><p>${esc(q.text)}</p><p class="jv-note">${esc(q.why || '')}${q.at ? ' · ' + esc(when(q.at)) : ''}</p><div class="jv-prop-acts">${opts}</div></li>`;
	};

	const scoutBody = (s) => {
		const days = Math.round((cadence[s.scout] || CADENCE[s.scout] * 86400000 || 0) / 86400000) || CADENCE[s.scout] || 0;
		const lessons = (s.lessons || []).map((l) => `<li>${esc(typeof l === 'string' ? l : l.text || '')}</li>`).join('');
		const odds = (s.odds || [])
			.map(
				(o) => `<li><span class="jv-chip">${Math.round((o.p || 0) * 100)}%</span> ${esc(o.claim || o.id || '')}</li>`
			)
			.join('');
		return `<p class="jv-note">Private · ask every ${fmt(days)} day${days === 1 ? '' : 's'} · updated ${esc(when(s.at) || '—')}</p>
            ${lessons ? `<h4>Lessons</h4><ul>${lessons}</ul>` : ''}
            ${odds ? `<h4>Odds</h4><ul>${odds}</ul>` : ''}
            ${!lessons && !odds ? '<p class="jv-empty">No lessons yet for this scout.</p>' : ''}`;
	};

	const byScout = Object.fromEntries(scouts.map((s) => [s.scout, s]));

	const head = kpis([
		{
			label: 'Open asks',
			value: tot.open != null ? tot.open : learn && (learn.waiting || open.length),
			alert: open.length > 0,
		},
		{ label: 'Scouts', value: tot.scouts != null ? tot.scouts : scouts.length },
		{ label: 'Learn runs', value: tot.runs || 0 },
		{
			label: 'Engagement waiting',
			value: engagement ? engagement.waiting && engagement.waiting.length : '—',
			alert: engagement && engagement.waiting && engagement.waiting.length > 0,
		},
		{
			label: 'Scout jobs ok',
			value: health && health.jobs ? health.jobs.filter((j) => j.ok).length + '/' + health.jobs.length : '—',
		},
		{
			label: 'Updated',
			value: learn && learn.at ? when(learn.at) : scoutsSnap && scoutsSnap.at ? when(scoutsSnap.at) : '—',
		},
	]);

	const healthRows = rowsOf(scoutsSnap && scoutsSnap.health);
	const healthBody =
		scoutsSnap && scoutsSnap.ok && healthRows.length
			? table(
					[
						['Scout', (r) => esc(SCOUT_LABEL[r.scout] || r.scout || r.label)],
						['Last run', (r) => esc(when(r.at))],
						[
							'Status',
							(r) =>
								`<span class="jv-chip ${r.ok === false ? 'c-slow' : 'c-fast'}">${esc(r.status || (r.ok === false ? 'stale' : 'ok'))}</span>`,
						],
					],
					healthRows,
					'No scout health rows.'
				)
			: health && health.jobs
				? table(
						[
							['Job', (j) => esc(j.name)],
							['OK', (j) => `<span class="jv-chip ${j.ok ? 'c-fast' : 'c-slow'}">${j.ok ? 'yes' : 'no'}</span>`],
							['Last', (j) => esc(j.lastAttempt ? when(j.lastAttempt) : '—')],
						],
						health.jobs.filter((j) => /scout|engagement|tool|trend|sweep/i.test(j.name)).slice(0, 12),
						'No scout jobs in health snapshot.'
					)
				: waiting('scouts', 'Reading scout health…');

	const engagementBody = engagement
		? kpis([
				{ label: 'Paused', value: engagement.paused ? 'yes' : 'no', alert: engagement.paused },
				{ label: 'Live', value: engagement.live ? 'yes' : 'dry run' },
				{
					label: 'Waiting replies',
					value: (engagement.waiting || []).length,
					alert: (engagement.waiting || []).length > 0,
				},
				{ label: 'Last scout', value: engagement.runs && engagement.runs.length ? when(engagement.runs[0].at) : '—' },
			]) +
			`<div class="jv-actions"><button type="button" class="jv-btn" data-go="engagement">Open Engagement</button><button type="button" class="jv-btn" data-run="engagementScout">Run engagement scout</button></div>`
		: waiting('engagement', 'Reading engagement scout…');

	const learnBody = (id) => {
		const s = byScout[id];
		if (s) return scoutBody(s);
		if (id === 'tool') return waiting('scout-learn', 'Reading tool scout lessons…');
		return `<p class="jv-empty">${esc(SCOUT_LABEL[id] || id)} has not learned yet.</p>`;
	};
	const learnTitle = (id) =>
		(SCOUT_LABEL[id] || id) + (byScout[id] && byScout[id].runs ? ' · ' + fmt(byScout[id].runs) + ' runs' : '');

	const agencyBlock = scoutsSnap && scoutsSnap.agency;
	const agencyRows = rowsOf(agencyBlock);
	const agencyBody =
		agencyBlock && (agencyRows.length || agencyBlock.summary)
			? (agencyBlock.summary ? `<p class="jv-note">${esc(agencyBlock.summary)}</p>` : '') +
				(agencyRows.length
					? table(
							[
								['Item', (r) => esc(r.label)],
								['Detail', (r) => esc(r.note || '')],
								[
									'Status',
									(r) =>
										`<span class="jv-chip ${r.status === 'stale' ? 'c-slow' : 'c-fast'}">${esc(r.status || 'ok')}</span>`,
								],
							],
							agencyRows,
							'No agency scout rows.'
						)
					: '') +
				`<div class="jv-actions"><button type="button" class="jv-btn" data-go="marketing">Open Marketing · agency</button></div>`
			: `<p class="jv-empty">Agency prospect scout appears after outreach sync uploads agency-jarvis.json (#4659).</p>`;

	const handoffBody = open.length
		? `<ul class="jv-learn-qs">${open.map(qCard).join('')}</ul>`
		: '<p class="jv-empty">No open questions. Scouts ask on their cadence when something needs a decision.</p>';

	const digestBody = asked.length
		? table(
				[
					['When', (x) => esc(when(x.at))],
					['Scout', (x) => esc(SCOUT_LABEL[x.scout] || x.scout || '')],
					['Decision', (x) => esc(x.note || x.option || x.status || '')],
					['Question', (x) => esc(x.text || x.id || '')],
				],
				asked.slice(0, 12),
				'No decisions yet.'
			)
		: board.study && board.study.length
			? `<ul class="jv-learn-study">${board.study.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>`
			: '<p class="jv-empty">Digest fills after scouts run and you answer handoff questions.</p>';

	const linksBody = `<ul class="jv-facts">
        <li><button type="button" class="jv-link" data-go="engagement">Engagement tab</button></li>
        <li><button type="button" class="jv-link" data-go="github">GitHub · tool scout</button></li>
        <li><a href="https://github.com/kaanmuar/kaanmuar.github.io/blob/main/.cursor/skills/scout-learn/SKILL.md" target="_blank" rel="noopener">scout-learn skill</a></li>
        <li><a href="https://github.com/kaanmuar/kaanmuar.github.io/blob/main/.cursor/rules/tool-arsenal.mdc" target="_blank" rel="noopener">tool arsenal</a></li>
        <li><a href="https://github.com/kaanmuar/kaanmuar.github.io/actions/workflows/tool-scout.yml" target="_blank" rel="noopener">Tool scout workflow</a></li>
    </ul>`;

	const actionsBody = `<div class="jv-actions">
        <button type="button" class="jv-btn" data-run="engagementScout">Run engagement scout</button>
        <a class="jv-btn" href="https://github.com/kaanmuar/kaanmuar.github.io/actions/workflows/tool-scout.yml" target="_blank" rel="noopener">Tool scout workflow</a>
        <a class="jv-btn" href="https://github.com/kaanmuar/kaanmuar.github.io/actions/workflows/posts-scout.yml" target="_blank" rel="noopener">Posts scout workflow</a>
        <button type="button" class="jv-btn" data-go="learn">Playbook locks</button>
        <button type="button" class="jv-btn" data-act="export-csv">Export this tab (CSV)</button>
    </div>
    <p class="jv-note">Learning is private to you and the scouts — never public hub posts or tool-scout draft PR bodies. Cadence (#5340): tool 5d · engagement 1d · field-sweep & trending 2d · hound 1d · buffer-media 1d · promoter & agency-prospect 5d · email-prospect 1d · live-reports 1d · pages-weight 5d · marketing-health 1d (cloud job ~every 4h + after each outreach sync) · repo-clones 5d · posts 1d · holidays 1d.</p>`;

	if (!learn && !scoutsSnap) {
		return (
			head +
			`<div class="jv-grid">${briefPanel('scouts')}${goalsPanel('scouts')}
            ${panel('scouts-health', 'Scout health', healthBody, { wide: true })}
            ${panel('scouts-wait', 'Scouts', waiting('scout-learn', 'Reading scout learning…'), { wide: true })}
        </div>`
		);
	}

	return (
		head +
		needList(learn || scoutsSnap) +
		`<div class="jv-grid">${briefPanel('scouts')}${goalsPanel('scouts')}
        ${panel('scouts-health', 'Scout health', healthBody, { wide: true, data: healthRows })}
        ${panel('scouts-engagement', 'Engagement scout', engagementBody, { wide: true })}
        ${panel('scouts-tools', learnTitle('tool'), learnBody('tool'), { wide: true, data: byScout.tool ? [byScout.tool] : [] })}
        ${panel('scouts-trending', learnTitle('trending'), learnBody('trending'), { wide: true, data: byScout.trending ? [byScout.trending] : [] })}
        ${panel(
					'scouts-posts',
					'Posts scout' +
						(scoutsSnap && scoutsSnap.posts && scoutsSnap.posts.drafts
							? ' · ' + fmt(scoutsSnap.posts.drafts) + ' drafts'
							: ''),
					(scoutsSnap && scoutsSnap.posts && scoutsSnap.posts.summary
						? `<p class="jv-note">${esc(scoutsSnap.posts.summary)}</p>`
						: '') +
						(scoutsSnap && scoutsSnap.posts && Array.isArray(scoutsSnap.posts.rows) && scoutsSnap.posts.rows.length
							? table(
									[
										['Draft', (r) => esc(r.label)],
										['Detail', (r) => esc(r.note || '')],
										['Status', (r) => `<span class="jv-chip">${esc(r.status || 'draft')}</span>`],
									],
									scoutsSnap.posts.rows,
									'No post drafts yet.'
								)
							: learnBody('posts')) +
						'<p class="jv-note">Daily 2D/3D posts, cards, flyers, stories, covers and carousels (#5404). Review only — nothing posts from this queue.</p>',
					{ wide: true, data: scoutsSnap && scoutsSnap.posts ? scoutsSnap.posts.rows : [] }
				)}
        ${panel('scouts-field-sweep', learnTitle('field-sweep'), learnBody('field-sweep'), { wide: true, data: byScout['field-sweep'] ? [byScout['field-sweep']] : [] })}
        ${panel('scouts-hound', learnTitle('hound'), learnBody('hound'), { wide: true, data: byScout.hound ? [byScout.hound] : [] })}
        ${panel('scouts-buffer-media', learnTitle('buffer-media'), learnBody('buffer-media'), { wide: true, data: byScout['buffer-media'] ? [byScout['buffer-media']] : [] })}
        ${panel('scouts-promoter', learnTitle('promoter'), learnBody('promoter'), { wide: true, data: byScout.promoter ? [byScout.promoter] : [] })}
        ${panel('scouts-agency-prospect', learnTitle('agency-prospect'), learnBody('agency-prospect'), { wide: true, data: byScout['agency-prospect'] ? [byScout['agency-prospect']] : [] })}
        ${panel('scouts-email-prospect', learnTitle('email-prospect'), learnBody('email-prospect'), { wide: true, data: byScout['email-prospect'] ? [byScout['email-prospect']] : [] })}
        ${panel('scouts-live-reports', learnTitle('live-reports'), learnBody('live-reports'), { wide: true, data: byScout['live-reports'] ? [byScout['live-reports']] : [] })}
        ${panel('scouts-pages-weight', learnTitle('pages-weight'), learnBody('pages-weight'), { wide: true, data: byScout['pages-weight'] ? [byScout['pages-weight']] : [] })}
        ${panel('scouts-marketing-health', learnTitle('marketing-health'), learnBody('marketing-health'), { wide: true, data: byScout['marketing-health'] ? [byScout['marketing-health']] : [] })}
        ${panel('scouts-holidays', learnTitle('holidays'), learnBody('holidays'), { wide: true, data: byScout.holidays ? [byScout.holidays] : [] })}
        ${panel('scouts-repo-clones', learnTitle('repo-clones'), learnBody('repo-clones'), { wide: true, data: byScout['repo-clones'] ? [byScout['repo-clones']] : [] })}
        ${panel('scouts-agency', 'Agency prospects + buy-click', agencyBody, { wide: true, data: agencyRows })}
        ${panel('scouts-handoff', `Handoff${open.length ? ' · ' + open.length : ''}`, handoffBody, { wide: true, data: open })}
        ${panel('scouts-digest', 'Digest', digestBody, { wide: true, data: asked })}
        ${panel('scouts-links', 'Links', linksBody)}
        ${panel('scouts-actions', 'Actions', actionsBody)}
    </div>`
	);
}
