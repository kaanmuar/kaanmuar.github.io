/* Jarvis marketing source (#1722): what the Marketing tab adds on top of the outreach, social, email, search, money
   and GA4 sources.

   campaigns  every Instantly campaign with its id, week, sequence, language, region, start date, sending window and
              stats, so the tab can pause or activate one, plus the mix by language, region, sequence and status. Leads
              are counted from the leads list (#2475): Instantly's analytics leaves out campaigns with no activity yet
   sent       every cold email Instantly sent, with what the lead did since and the resends from Jarvis
   prospects  the sweep list (url_review_sweep/outreach) by country and segment
   notes      follow-up notes to askers (url_review_notes): sent and stopped per day, by kind and scene

   And the owner actions behind the tab's buttons: pause or activate a campaign, send a cold email again, block an address or domain in
   Instantly, and append prospects to the sweep list the way scripts/sweep-outreach.js does.

   launchReady and launch (#2475) are Jarvis's launch-campaign action: a draft campaign with leads, steps, a mailbox and a
   start date at most LAUNCH_DAYS away was made after the week's campaigns were activated and would never send. */

const sweep = require('./url-review-sweep');
const linkedin = require('./engagement-linkedin');

const DAY = 24 * 60 * 60 * 1000;
const INSTANTLY = 'https://api.instantly.ai/api/v2/';
const CAMPAIGN_STATUS = {
	0: 'draft',
	1: 'active',
	2: 'paused',
	3: 'completed',
	4: 'running subsequences',
	'-1': 'accounts unhealthy',
	'-2': 'bounce protect',
	'-99': 'suspended',
};
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;
const QUEUE_MAX = 200;
const LEAD_PAGES = 30;
const LAUNCH_DAYS = 7;

const clean = (error) => String((error && error.message) || error || 'failed').slice(0, 200);
const toMs = (v) => (v && typeof v.toDate === 'function' ? v.toDate().getTime() : Date.parse(v || '') || 0);
function tally(map, key) {
	const k = String(key || 'unknown').slice(0, 60);
	map[k] = (map[k] || 0) + 1;
	return map;
}
const listOf = (map) =>
	Object.keys(map)
		.map((label) => ({ label, value: map[label] }))
		.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));

// "W1 E-pt Brazil" → { week: "W1", sequence: "E", lang: "pt", region: "Brazil" }.
// Agency buy-click HTML (#4656) is a named Instantly campaign outside the week×seq pattern.
function parseName(name) {
	const raw = String(name || '').trim();
	const m = /^(W\d+)\s+([A-Z])-([a-z]{2})\s+(\S.*)$/.exec(raw);
	if (m) return { week: m[1], sequence: m[2], lang: m[3], region: m[4] };
	if (/^Agency buy-click/i.test(raw)) return { week: 'Agency', sequence: 'Agency', lang: 'multi', region: 'Worldwide' };
	return { week: '', sequence: '', lang: '', region: '' };
}

function windowOf(schedule) {
	const s = ((schedule && schedule.schedules) || [])[0];
	if (!s) return '';
	const on = Object.keys(s.days || {})
		.filter((d) => s.days[d])
		.map(Number)
		.filter((d) => d >= 0 && d < 7)
		.sort();
	const runs = on.length > 2 && on[on.length - 1] - on[0] === on.length - 1;
	const span = runs ? WEEKDAY[on[0]] + '-' + WEEKDAY[on[on.length - 1]] : on.map((d) => WEEKDAY[d]).join(', ');
	return [span, s.timing ? s.timing.from + '-' + s.timing.to : '', s.timezone || ''].filter(Boolean).join(' ');
}

// counts: { campaignId: leads } from leadCounts; a campaign missing from both it and the analytics has none.
function campaignRows(campaigns, analytics, now, counts) {
	const stats = {};
	(analytics || []).forEach((a) => {
		if (a && a.campaign_id) stats[a.campaign_id] = a;
	});
	const rows = (campaigns || [])
		.map((c) => {
			const a = stats[c.id] || {};
			const schedule = c.campaign_schedule || {};
			return Object.assign({ id: String(c.id || ''), name: String(c.name || '').slice(0, 80) }, parseName(c.name), {
				status: CAMPAIGN_STATUS[String(c.status)] || 'status ' + c.status,
				start: schedule.start_date || '',
				created: String(c.timestamp_created || '').slice(0, 10),
				updated: String(c.timestamp_updated || '').slice(0, 10),
				window: windowOf(schedule),
				dailyLimit: Number(c.daily_limit) || 0,
				steps: ((c.sequences || [])[0] || {}).steps ? c.sequences[0].steps.length : 0,
				mailboxes: (c.email_list || []).length,
				leads: Math.max(Number((counts || {})[c.id]) || 0, Number(a.leads_count) || 0),
				contacted: Number(a.contacted_count) || 0,
				sent: Number(a.emails_sent_count) || 0,
				opened: Number(a.open_count_unique || a.open_count) || 0,
				replies: Number(a.reply_count_unique || a.reply_count) || 0,
				bounced: Number(a.bounced_count) || 0,
				interested: Number(a.total_opportunities) || 0,
			});
		})
		.sort((x, y) => x.name.localeCompare(y.name));
	const mix = (key) => listOf(rows.reduce((m, r) => tally(m, r[key] || 'other'), {}));
	const upcoming = rows
		.filter(
			(r) =>
				r.start &&
				(r.status === 'draft' || r.status === 'active' || r.status === 'paused') &&
				Date.parse(r.start + 'T23:59:59Z') >= now
		)
		.map((r) => r.start)
		.sort();
	return {
		rows,
		byStatus: mix('status'),
		byLang: mix('lang'),
		byRegion: mix('region'),
		bySequence: mix('sequence'),
		byWeek: mix('week'),
		firstStart: upcoming[0] || '',
		leads: rows.reduce((s, r) => s + r.leads, 0),
		steps: rows.reduce((s, r) => s + r.steps, 0),
	};
}

function prospectRows(queue) {
	const hosts = queue && Array.isArray(queue.hosts) ? queue.hosts : [];
	return {
		total: hosts.length,
		byCountry: listOf(hosts.reduce((m, h) => tally(m, String(h.cc || '').toUpperCase() || '??'), {})),
		bySegment: listOf(hosts.reduce((m, h) => tally(m, h.sector || 'other'), {})),
		updated: (queue && queue.updated) || '',
	};
}

function noteRows(notes, ctx) {
	const start = ctx.now - ctx.days * DAY;
	const inRange = (notes || []).filter((n) => toMs(n.createdAt) >= start);
	const days = {};
	for (let t = start; t <= ctx.now; t += DAY) days[new Date(t).toISOString().slice(0, 10)] = { sent: 0, stopped: 0 };
	inRange.forEach((n) => {
		const d = new Date(toMs(n.createdAt)).toISOString().slice(0, 10);
		if (!days[d]) days[d] = { sent: 0, stopped: 0 };
		if (n.status === 'follow-stop') days[d].stopped += 1;
		else if (n.status === 'follow-note') days[d].sent += 1;
	});
	const sent = inRange.filter((n) => n.status === 'follow-note');
	return {
		sent: sent.length,
		stopped: inRange.filter((n) => n.status === 'follow-stop').length,
		people: new Set(sent.map((n) => String(n.email || '').toLowerCase())).size,
		byKind: listOf(sent.reduce((m, n) => tally(m, n.kind), {})),
		byScene: listOf(sent.reduce((m, n) => tally(m, n.scene), {})),
		daily: Object.keys(days)
			.sort()
			.map((date) => ({ date, sent: days[date].sent, stopped: days[date].stopped })),
	};
}

const LEAD_STATUS = {
	1: 'active',
	2: 'paused',
	3: 'completed',
	'-1': 'bounced',
	'-2': 'unsubscribed',
	'-3': 'skipped',
};
const domainOf = (email) =>
	String(email || '')
		.toLowerCase()
		.split('@')[1] || '';

const NO_COLD_RESEND_CC = new Set(['de', 'at', 'ch']);

/**
 * Pure eligibility for auto re-send after 2 days with no open (#3566).
 * email: Instantly sent row; lead: Instantly lead; campaign: { open_tracking, status? };
 * dnc: lowercased emails/domains; resendHistory: marketing_resends[id] array; now: ms.
 * Returns "" when eligible, else a short why-not code.
 */
function coldResendSkip(email, lead, campaign, dnc, resendHistory, now) {
	const e = email || {};
	const l = lead || {};
	const c = campaign || {};
	if (Number(e.ue_type) !== 1) return 'not-campaign';
	if (Number(e.step) !== 1) return 'not-step-1';
	const at = Date.parse(e.timestamp_email || e.timestamp_created || '');
	if (!Number.isFinite(at)) return 'no-sent-at';
	const age = Number(now) - at;
	if (age < 2 * 24 * 60 * 60 * 1000) return 'too-young';
	if (age > 4 * 24 * 60 * 60 * 1000) return 'too-old';
	if (c.open_tracking !== true) return 'open-tracking-off';
	if (c.status && !/active|1/i.test(String(c.status))) return 'campaign-inactive';
	if ((Number(l.email_open_count) || 0) > 0) return 'opened';
	if ((Number(l.email_reply_count) || 0) > 0) return 'replied';
	const status = LEAD_STATUS[String(l.status)] || '';
	if (status === 'bounced' || status === 'unsubscribed' || status === 'skipped') return status || 'lead-dead';
	const to = String(e.lead || String(e.to_address_email_list || '').split(',')[0] || '')
		.trim()
		.toLowerCase();
	if (!EMAIL.test(to)) return 'bad-to';
	const blocked = (dnc || []).map((d) => String(d || '').toLowerCase());
	if (blocked.includes(to) || blocked.includes(domainOf(to))) return 'dnc';
	const cc = String(l.country || l.cc || '')
		.trim()
		.toLowerCase();
	if (NO_COLD_RESEND_CC.has(cc)) return 'eu-consent';
	if (Array.isArray(resendHistory) && resendHistory.length) return 'already-resent';
	return '';
}

function coldResendEligible(email, lead, campaign, dnc, resendHistory, now) {
	return !coldResendSkip(email, lead, campaign, dnc, resendHistory, now);
}

const COLD_RESEND_EMAIL_PAGES = 5;
const COLD_RESEND_LEAD_PAGES = 5;

function campaignMeta(campaigns) {
	const out = {};
	(campaigns || []).forEach((c) => {
		if (!c || !c.id) return;
		out[c.id] = {
			open_tracking: c.open_tracking === true,
			status: CAMPAIGN_STATUS[String(c.status)] || String(c.status || ''),
		};
	});
	return out;
}

/** Pure: eligible step-1 cold sends, newest eligible first (emails should be newest-first). */
function pickColdResendCandidates(emails, leads, campaigns, dnc, resends, now, limit) {
	const byLead = {};
	(leads || []).forEach((l) => {
		if (l && l.email) byLead[String(l.email).toLowerCase()] = l;
	});
	const camps = campaignMeta(campaigns);
	const done = resends || {};
	const cap = Math.max(0, Math.min(Number(limit) ?? 5, 50));
	const out = [];
	if (!cap) return out;
	for (const e of emails || []) {
		if (out.length >= cap) break;
		if (!e || Number(e.ue_type) !== 1) continue;
		const to = String(e.lead || String(e.to_address_email_list || '').split(',')[0] || '')
			.trim()
			.toLowerCase();
		const lead = byLead[to] || {};
		const camp = camps[e.campaign_id] || {};
		const hist = done[e.id];
		if (!coldResendEligible(e, lead, camp, dnc, hist, now)) continue;
		out.push({
			id: String(e.id || ''),
			to,
			subject: String(e.subject || '').slice(0, 160),
			org: String(lead.company_name || '').slice(0, 80) || domainOf(to),
			at: String(e.timestamp_email || e.timestamp_created || ''),
		});
	}
	return out;
}

async function sentEmails(ctx, maxPages) {
	const items = [];
	let after = '';
	for (let page = 0; page < maxPages; page++) {
		const path =
			'emails?email_type=sent&mode=emode_all&preview_only=true&limit=100' +
			(after ? '&starting_after=' + encodeURIComponent(after) : '');
		const res = await instantly(ctx, path);
		const batch = res.items || [];
		items.push(...batch);
		after = batch.length ? String(res.next_starting_after || '') : '';
		if (!after) break;
	}
	return items;
}

async function contactedLeads(ctx, maxPages) {
	const items = [];
	let after = '';
	for (let page = 0; page < maxPages; page++) {
		const res = await instantly(ctx, 'leads/list', {
			method: 'POST',
			body: JSON.stringify(
				Object.assign({ filter: 'FILTER_VAL_CONTACTED', limit: 100 }, after ? { starting_after: after } : {})
			),
		});
		const batch = res.items || [];
		items.push(...batch);
		after = batch.length ? String(res.next_starting_after || '') : '';
		if (!after) break;
	}
	return items;
}

async function coldResendSources(ctx, db) {
	const [syncSnap, resendSnap] = await Promise.all([
		db
			.collection('jarvis_settings')
			.doc('marketing_sync')
			.get()
			.catch(() => null),
		db
			.collection('jarvis_settings')
			.doc('marketing_resends')
			.get()
			.catch(() => null),
	]);
	const sync = syncSnap && syncSnap.exists ? syncSnap.data() : null;
	const resends = resendSnap && resendSnap.exists ? resendSnap.data() : {};
	const dnc = ((sync && (sync.dnc || {}).items) || []).map((d) => String((d && d.value) || '').toLowerCase());
	const cached = sync && sync.instantly;
	if (cached && Array.isArray(cached.emails) && Array.isArray(cached.leads) && Array.isArray(cached.campaigns)) {
		return { emails: cached.emails, leads: cached.leads, campaigns: cached.campaigns, dnc, resends };
	}
	needKey(ctx);
	const [campaigns, emails, leads] = await Promise.all([
		instantly(ctx, 'campaigns?limit=100')
			.then((r) => r.items || [])
			.catch(() => []),
		sentEmails(ctx, COLD_RESEND_EMAIL_PAGES),
		contactedLeads(ctx, COLD_RESEND_LEAD_PAGES).catch(() => []),
	]);
	return { emails, leads, campaigns, dnc, resends };
}

// Step-1 cold emails Jarvis may forward again after 48h with no open (#3566).
async function listColdResendCandidates(ctx, db, { now, limit }) {
	const src = await coldResendSources(ctx, db);
	return pickColdResendCandidates(src.emails, src.leads, src.campaigns, src.dnc, src.resends, now, limit);
}

async function resendCold(ctx, db, ids) {
	const launched = [];
	const left = [];
	for (const id of ids || []) {
		try {
			const r = await resend(ctx, db, { id });
			launched.push(r.to || id);
		} catch (error) {
			left.push(String(id).slice(0, 12) + ': ' + clean(error));
		}
	}
	if (!launched.length && left.length) throw new Error(left.join('; '));
	return { launched, left, count: launched.length };
}

// Every cold email Instantly sent (campaign steps, ue_type 1) and every resend from Jarvis (manual, ue_type 3), newest
// first, with what the lead did since: opened, replied, bounced, unsubscribed.
function sentRows(emails, leads, campaigns, resends) {
	const names = {};
	(campaigns || []).forEach((c) => {
		if (c && c.id) names[c.id] = String(c.name || '');
	});
	const byLead = {};
	(leads || []).forEach((l) => {
		if (l && l.email) byLead[String(l.email).toLowerCase()] = l;
	});
	const done = resends || {};
	const rows = (emails || [])
		.filter((e) => e && (Number(e.ue_type) === 1 || Number(e.ue_type) === 3))
		.map((e) => {
			const to = String(e.lead || String(e.to_address_email_list || '').split(',')[0] || '')
				.trim()
				.toLowerCase();
			const l = byLead[to] || {};
			const status = LEAD_STATUS[String(l.status)] || '';
			return {
				id: String(e.id || ''),
				at: String(e.timestamp_email || e.timestamp_created || ''),
				to,
				from: String(e.eaccount || ''),
				subject: String(e.subject || '').slice(0, 160),
				campaign: names[e.campaign_id] || '',
				step: Number(e.step) || 0,
				kind: Number(e.ue_type) === 1 ? 'campaign' : 'resend',
				org: String(l.company_name || '').slice(0, 80) || domainOf(to),
				name: [l.first_name, l.last_name].filter(Boolean).join(' ').slice(0, 80),
				opened: Number(l.email_open_count) || 0,
				replied: Number(l.email_reply_count) || 0,
				bounced: status === 'bounced',
				unsubscribed: status === 'unsubscribed',
				status,
				resent: (Array.isArray(done[e.id]) ? done[e.id] : []).slice(-3),
			};
		})
		.sort((a, b) => b.at.localeCompare(a.at));
	return {
		rows: rows.slice(0, 200),
		total: rows.length,
		opened: rows.filter((r) => r.opened).length,
		replied: rows.filter((r) => r.replied).length,
		bounced: rows.filter((r) => r.bounced).length,
	};
}

async function instantly(ctx, path, init) {
	const res = await ctx.fetch(
		INSTANTLY + path,
		Object.assign({ signal: AbortSignal.timeout(15000) }, init || {}, {
			headers: Object.assign(
				{ Authorization: 'Bearer ' + ctx.env.INSTANTLY_API_KEY, 'User-Agent': 'qalab-jarvis' },
				init && init.body ? { 'Content-Type': 'application/json' } : {}
			),
		})
	);
	const data = await res.json().catch(() => ({}));
	if (!res.ok)
		throw new Error('Instantly ' + res.status + ': ' + String(data.message || data.error || '').slice(0, 120));
	return data;
}

const needKey = (ctx) => {
	if (!(ctx.env || {}).INSTANTLY_API_KEY) throw new Error('INSTANTLY_API_KEY is not set in Secret Manager.');
};

// { campaignId: leads } over the whole leads list, LEAD_PAGES pages of 100 at most.
async function leadCounts(ctx) {
	const counts = {};
	let after = '';
	for (let page = 0; page < LEAD_PAGES; page++) {
		const res = await instantly(ctx, 'leads/list', {
			method: 'POST',
			body: JSON.stringify(Object.assign({ limit: 100 }, after ? { starting_after: after } : {})),
		});
		const items = res.items || [];
		items.forEach((l) => {
			if (l && l.campaign) counts[l.campaign] = (counts[l.campaign] || 0) + 1;
		});
		after = items.length ? String(res.next_starting_after || '') : '';
		if (!after) break;
	}
	return counts;
}

async function campaignList(ctx) {
	const [list, analytics, counts] = await Promise.all([
		instantly(ctx, 'campaigns?limit=100'),
		instantly(ctx, 'campaigns/analytics').catch(() => []),
		leadCounts(ctx).catch(() => null),
	]);
	const items = Array.isArray(analytics) ? analytics : (analytics && analytics.items) || [];
	const byId = {};
	items.forEach((a) => {
		if (a && a.campaign_id) byId[a.campaign_id] = a;
	});
	// Instantly's unfiltered analytics list often omits evergreen/named campaigns (#4659).
	const missing = ((list && list.items) || []).filter((c) => c && c.id && !byId[c.id]).map((c) => c.id);
	for (const id of missing.slice(0, 25)) {
		try {
			const extra = await instantly(ctx, 'campaigns/analytics?ids=' + encodeURIComponent(id));
			const arr = Array.isArray(extra) ? extra : (extra && extra.items) || [];
			arr.forEach((a) => {
				if (a && a.campaign_id) byId[a.campaign_id] = a;
			});
		} catch (_) {
			/* keep going */
		}
	}
	return campaignRows(list.items, Object.values(byId), ctx.now, counts);
}

const AGENCY_CAMPAIGN = 'Agency buy-click HTML';

async function agencyOutreach(ctx) {
	const sync = await ctx.db
		.collection('jarvis_settings')
		.doc('marketing_sync')
		.get()
		.catch(() => null);
	const fromSync = sync && sync.exists && sync.data() && sync.data().agency ? sync.data().agency : null;
	let campaign = null;
	try {
		needKey(ctx);
		const list = await instantly(ctx, 'campaigns?limit=100');
		const hit = ((list && list.items) || []).find((c) => String(c.name || '') === AGENCY_CAMPAIGN);
		if (hit) {
			const analRaw = await instantly(ctx, 'campaigns/analytics?ids=' + encodeURIComponent(hit.id)).catch(() => []);
			const anal = (Array.isArray(analRaw) ? analRaw : (analRaw && analRaw.items) || [])[0] || {};
			campaign = {
				id: String(hit.id || ''),
				name: String(hit.name || AGENCY_CAMPAIGN),
				status: CAMPAIGN_STATUS[String(hit.status)] || 'status ' + hit.status,
				dailyLimit: Number(hit.daily_limit) || 0,
				mailboxes: hit.email_list || [],
				window: windowOf(hit.campaign_schedule || {}),
				leads: Number(anal.leads_count) || 0,
				contacted: Number(anal.contacted_count) || 0,
				sent: Number(anal.emails_sent_count) || 0,
				opened: Number(anal.open_count_unique || anal.open_count) || 0,
				replies: Number(anal.reply_count_unique || anal.reply_count) || 0,
				bounced: Number(anal.bounced_count) || 0,
				interested: Number(anal.total_interested || anal.total_opportunities) || 0,
			};
		}
	} catch (error) {
		if (!fromSync) throw error;
	}
	const sheet = (fromSync && fromSync.sheet) || {};
	const scout = (fromSync && fromSync.scout) || {};
	return {
		at: (fromSync && fromSync.at) || new Date(ctx.now).toISOString(),
		sheetUrl: (fromSync && fromSync.sheetUrl) || '',
		note: (fromSync && fromSync.note) || '',
		campaign: campaign || (fromSync && fromSync.campaign) || null,
		sheet: {
			rows: Number(sheet.rows) || 0,
			contacted_instantly: Number(sheet.contacted_instantly) || 0,
			contact_issue: Number(sheet.contact_issue) || 0,
			no_email: Number(sheet.no_email) || 0,
			ready_manual: Number(sheet.ready_manual) || 0,
		},
		scout: {
			at: scout.at || '',
			masterRows: Number(scout.masterRows) || 0,
			launchd: scout.launchd || '',
			actions: scout.actions || '',
			report: scout.report || '',
		},
		links: [
			{ label: 'Live Sheet', url: (fromSync && fromSync.sheetUrl) || '' },
			{ label: 'Instantly Unibox', url: 'https://app.instantly.ai/app/unibox' },
			{
				label: 'Campaign in Instantly',
				url: campaign && campaign.id ? 'https://app.instantly.ai/app/campaign/' + campaign.id : '',
			},
		].filter((l) => l.url),
	};
}

const ready = (r, now) =>
	r.status === 'draft' &&
	r.leads > 0 &&
	r.steps > 0 &&
	r.mailboxes > 0 &&
	r.start &&
	Date.parse(r.start + 'T00:00:00Z') - now <= LAUNCH_DAYS * DAY;

// The draft campaigns Jarvis may launch: [{ id, name, start, leads }].
async function launchReady(ctx) {
	needKey(ctx);
	return (await campaignList(ctx)).rows
		.filter((r) => ready(r, ctx.now))
		.map((r) => ({ id: r.id, name: r.name, start: r.start, leads: r.leads }));
}

// Activates the ids still ready; the rest come back with why.
async function launch(ctx, ids) {
	needKey(ctx);
	const rows = (await campaignList(ctx)).rows;
	const launched = [];
	const left = [];
	for (const id of ids) {
		const r = rows.find((x) => x.id === id);
		const why = !r
			? 'gone from Instantly'
			: r.status !== 'draft'
				? 'already ' + r.status
				: !ready(r, ctx.now)
					? 'no longer ready (' + r.leads + ' leads, ' + r.steps + ' steps, start ' + (r.start || 'none') + ')'
					: '';
		if (why) {
			left.push((r ? r.name : id) + ': ' + why);
			continue;
		}
		const after = await campaignAct(ctx, { id, action: 'activate' });
		if (after.status === 'active') launched.push(after.name);
		else left.push(after.name + ': Instantly says ' + after.status);
	}
	return { launched, left };
}

async function marketing(ctx) {
	const out = { ok: true, needs: [], days: ctx.days };
	const part = async (name, run) => {
		try {
			out[name] = Object.assign({ ok: true }, await run());
		} catch (error) {
			out[name] = { ok: false, error: clean(error) };
		}
	};
	await Promise.all([
		part('campaigns', async () => {
			needKey(ctx);
			return campaignList(ctx);
		}),
		part('agency', () => agencyOutreach(ctx)),
		part('sent', async () => {
			needKey(ctx);
			const [emails, leads, list, done] = await Promise.all([
				instantly(ctx, 'emails?email_type=sent&mode=emode_all&preview_only=true&limit=100'),
				instantly(ctx, 'leads/list', {
					method: 'POST',
					body: JSON.stringify({ filter: 'FILTER_VAL_CONTACTED', limit: 100 }),
				}).catch(() => ({ items: [] })),
				instantly(ctx, 'campaigns?limit=100').catch(() => ({ items: [] })),
				ctx.db
					.collection('jarvis_settings')
					.doc('marketing_resends')
					.get()
					.catch(() => null),
			]);
			return sentRows(emails.items, leads.items, list.items, done && done.exists ? done.data() : {});
		}),
		part('prospects', async () => {
			const snap = await ctx.db.collection('url_review_sweep').doc('outreach').get();
			return prospectRows(snap.exists ? snap.data() : null);
		}),
		part('notes', async () => {
			const since = new Date(ctx.now - ctx.days * DAY).toISOString();
			const snap = await ctx.db.collection('url_review_notes').where('createdAt', '>=', since).limit(5000).get();
			return noteRows(
				snap.docs.map((d) => d.data()),
				ctx
			);
		}),
	]);
	if (out.campaigns.ok === false && /INSTANTLY_API_KEY/.test(out.campaigns.error))
		out.needs.push('Instantly: put the API key in Secret Manager as INSTANTLY_API_KEY.');
	return out;
}

async function campaignAct(ctx, body) {
	needKey(ctx);
	const id = String((body && body.id) || '');
	const action = String((body && body.action) || '');
	if (!ID.test(id)) throw new Error('That is not a campaign id.');
	if (action !== 'pause' && action !== 'activate') throw new Error('Pause or activate only.');
	await instantly(ctx, 'campaigns/' + id + '/' + action, { method: 'POST', body: '{}' });
	const after = await instantly(ctx, 'campaigns/' + id);
	return {
		id,
		name: String(after.name || ''),
		status: CAMPAIGN_STATUS[String(after.status)] || 'status ' + after.status,
	};
}

// #1977: pause or resume one sending mailbox; its warm-up keeps its own switch.
async function mailboxAct(ctx, email, action) {
	needKey(ctx);
	if (!EMAIL.test(String(email || ''))) throw new Error('That is not a mailbox address.');
	if (action !== 'pause' && action !== 'resume') throw new Error('Pause or resume only.');
	await instantly(ctx, 'accounts/' + encodeURIComponent(email) + '/' + action, { method: 'POST', body: '{}' });
	return { email, action };
}

async function block(ctx, body) {
	needKey(ctx);
	const value = String((body && body.value) || '')
		.trim()
		.toLowerCase();
	if (!EMAIL.test(value) && !DOMAIN.test(value)) throw new Error('Give an email address or a domain.');
	await instantly(ctx, 'block-lists-entries', { method: 'POST', body: JSON.stringify({ bl_value: value }) });
	return { blocked: value };
}

// Lines of "host[, cc[, segment]]" (or a URL); the form's cc and segment fill what a line leaves out.
function prospectLines(text, defaults) {
	const d = defaults || {};
	const out = [],
		skipped = [];
	String(text || '')
		.split(/[\n;]+/)
		.map((l) => l.trim())
		.filter(Boolean)
		.slice(0, QUEUE_MAX)
		.forEach((line) => {
			const [raw, cc, sector] = line.split(/[,\t]/).map((s) => (s || '').trim());
			const lower = raw.toLowerCase();
			const host = sweep.hostOf(/^https?:\/\//.test(lower) ? lower.replace(/^http:/, 'https:') : 'https://' + lower);
			const country = String(cc || d.cc || '').toLowerCase();
			if (!host || !host.includes('.')) {
				skipped.push({ line, why: 'no host' });
				return;
			}
			if (sweep.BLOCKED.test(host) || sweep.RESERVED.test(host)) {
				skipped.push({ line, why: 'blocked' });
				return;
			}
			if (!/^[a-z]{2}$/.test(country)) {
				skipped.push({ line, why: 'no two-letter country' });
				return;
			}
			out.push({
				host,
				cc: country,
				sector: String(sector || d.sector || '')
					.toLowerCase()
					.slice(0, 40),
			});
		});
	return { hosts: out, skipped };
}

async function queueProspects(db, body, now) {
	const parsed = prospectLines(body && body.hosts, { cc: body && body.cc, sector: body && body.sector });
	if (!parsed.hosts.length)
		throw new Error(
			parsed.skipped.length
				? 'Nothing to add: ' +
						parsed.skipped
							.map((s) => s.line + ' (' + s.why + ')')
							.slice(0, 3)
							.join(', ')
				: 'Add at least one host.'
		);
	const ref = db.collection('url_review_sweep').doc('outreach');
	const added = await db.runTransaction(async (tx) => {
		const hosts = ((await tx.get(ref)).data() || {}).hosts || [];
		const known = new Set(hosts.map((h) => h.host));
		const fresh = parsed.hosts.filter((h) => !known.has(h.host) && known.add(h.host));
		if (fresh.length) tx.set(ref, { hosts: sweep.outreachRows(hosts.concat(fresh)), updated: new Date(now).toISOString() });
		return fresh;
	});
	return { added: added.length, already: parsed.hosts.length - added.length, skipped: parsed.skipped };
}

// --- The outreach folder (#1730, #1980) ------------------------------------------------------------------------
// The kaanmuar/qa-lab-outreach Action (scripts/outreach-weekly.js sync) uploads the folder to jarvis_settings/marketing_sync
// every 3 hours and after each job, and runs the commands queued here in jarvis_commands. Queuing one starts that sync
// at once. Replies and blocks go to Instantly at once.
const WEEK = /^W\d{1,2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const JOBS = ['prospects', 'leads', 'replies', 'companies', 'holidays'];
// Same list as EDITABLE in scripts/marketing-leads-autopilot.js.
const LEAD_EDITABLE = [
	'first_name',
	'last_name',
	'title',
	'top_finding',
	'best_point',
	'peer_1',
	'peer_2',
	'regulation_line',
	'course_or_programme',
	'month',
	'one_line_from_lecture_kit',
];
const STALE = 4 * 3600 * 1000;
const OUTREACH_WORKFLOW =
	'https://api.github.com/repos/kaanmuar/qa-lab-outreach/actions/workflows/outreach.yml/dispatches';

// Starts the outreach Action's sync; false when there is no GitHub token or GitHub refuses, and the 3-hourly sync runs it.
async function startSync(ctx) {
	const token = ctx.githubToken ? await ctx.githubToken().catch(() => '') : '';
	if (!token) return false;
	const res = await ctx
		.fetch(OUTREACH_WORKFLOW, {
			method: 'POST',
			signal: AbortSignal.timeout(15000),
			body: JSON.stringify({ ref: 'main', inputs: { mode: 'sync' } }),
			headers: {
				Authorization: 'Bearer ' + token,
				Accept: 'application/vnd.github+json',
				'User-Agent': 'qa-lab-jarvis',
				'X-GitHub-Api-Version': '2022-11-28',
				'Content-Type': 'application/json',
			},
		})
		.catch(() => null);
	return !!res && res.status === 204;
}
const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const str = (v, max) => String(v == null ? '' : v).slice(0, max);

function syncRows(doc, commands, now) {
	const d = doc || {};
	const at = toMs(d.at);
	const items = (commands || [])
		.filter((c) => c && c.kind === 'marketing')
		.map((c) => ({
			id: str(c.id, 40),
			action: str(c.action, 20),
			label: str(c.label, 160),
			status: str(c.status, 12),
			createdAt: str(c.createdAt, 30),
			doneAt: str(c.doneAt, 30),
			result: str(c.result, 300),
		}));
	const leads = d.leads || {};
	return {
		at: at ? new Date(at).toISOString() : '',
		age: at ? now - at : null,
		stale: !at || now - at > STALE,
		running: !!d.running,
		leads: { weeks: arr(leads.weeks, 60), rows: arr(leads.rows, 800) },
		replies: arr((d.replies || {}).items, 80),
		linkedin: {
			date: str((d.linkedin || {}).date, 10),
			items: arr((d.linkedin || {}).items, 80).map((p) => (p ? Object.assign({}, p, { queue: str(p.queue, 12) }) : p)),
			lastNonEmpty: str((d.linkedin || {}).lastNonEmpty, 10),
			emptyStreak: Math.max(0, Math.min(90, Number((d.linkedin || {}).emptyStreak) || 0)),
			left: Math.max(0, Math.min(5000, Number((d.linkedin || {}).left) || 0)),
			companyUrls: Math.max(0, Math.min(5000, Number((d.linkedin || {}).companyUrls) || 0)),
			why: str((d.linkedin || {}).why, 80),
		},
		dnc: arr((d.dnc || {}).items, 400),
		jobs: arr(d.jobs, 10),
		paused: arr(d.paused, 40),
		kpis: arr((d.kpis || {}).weeks, 30),
		agency: d.agency && typeof d.agency === 'object' ? d.agency : null,
		commands: { pending: items.filter((c) => c.status === 'pending').length, items: items.slice(0, 30) },
	};
}

async function syncSource(ctx) {
	const [doc, cmds] = await Promise.all([
		ctx.db.collection('jarvis_settings').doc('marketing_sync').get(),
		ctx.db.collection('jarvis_commands').orderBy('createdAt', 'desc').limit(60).get(),
	]);
	const base = doc.exists ? doc.data() : null;
	const li = base ? await linkedin.enrichLinkedin(ctx.db, base.linkedin) : { date: '', items: [] };
	const out = Object.assign(
		{ ok: true, needs: [] },
		syncRows(
			base ? Object.assign({}, base, { linkedin: li }) : null,
			cmds.docs.map((c) => Object.assign({ id: c.id }, c.data())),
			ctx.now
		)
	);
	if (!out.at)
		out.needs.push("Outreach sync: run the qa-lab-outreach Action's sync so the outreach folder reaches Jarvis.");
	else if (out.stale)
		out.needs.push(
			'Outreach sync: last synced ' + Math.round(out.age / 3600000) + ' hours ago; check the qa-lab-outreach Action.'
		);
	const liOut = out.linkedin || {};
	if (out.at && Array.isArray(liOut.items) && !liOut.items.length) {
		if (liOut.left > 0)
			out.needs.push(
				"LinkedIn: today's list is empty but " +
					liOut.left +
					' personal /in/ prospects still wait — next sync should refill once CSVs settle (#5352).'
			);
		else if ((liOut.emptyStreak || 0) >= 3 || liOut.why)
			out.needs.push(
				'LinkedIn: ' +
					(liOut.emptyStreak || 0) +
					' empty working-day files' +
					(liOut.lastNonEmpty ? ' since ' + liOut.lastNonEmpty : '') +
					(liOut.companyUrls
						? '; ' + liOut.companyUrls + ' company URLs need a personal /in/ scrape'
						: '; refill week*.csv with contact_name + linkedin.com/in/') +
					' (#5352 / #3572).'
			);
	}
	return out;
}

// Checks a command from the tab and returns { action, args, label }; throws on anything else.
function commandOf(body) {
	const b = body || {};
	const action = str(b.action, 20);
	const week = str(b.week, 4).toUpperCase();
	const needWeek = () => {
		if (!WEEK.test(week)) throw new Error('Give a week like W1.');
	};
	if (action === 'approve') {
		needWeek();
		const email = str(b.email, 200).trim().toLowerCase();
		if (!EMAIL.test(email)) throw new Error("That is not a lead's email.");
		const on = b.on !== false;
		return { action, args: { week, email, on }, label: (on ? 'Approve ' : 'Unapprove ') + email + ' (' + week + ')' };
	}
	if (action === 'approve-week') {
		needWeek();
		return { action, args: { week }, label: 'Approve every complete lead in ' + week };
	}
	if (action === 'upload') {
		needWeek();
		return { action, args: { week }, label: 'Upload ' + week + "'s approved leads to Instantly" };
	}
	if (action === 'linkedin') {
		const date = str(b.date, 10);
		const name = str(b.name, 120).trim();
		if (!DATE.test(date) || !name) throw new Error("Give the LinkedIn list's date and the person's name.");
		const sent = b.sent !== false;
		return {
			action,
			args: { date, name, sent },
			label: (sent ? 'LinkedIn request sent: ' : 'LinkedIn request not sent: ') + name,
		};
	}
	if (action === 'linkedin-send') {
		const date = str(b.date, 10);
		const name = str(b.name, 120).trim();
		const profile = str(b.profile, 500).trim();
		if (!DATE.test(date) || !name) throw new Error("Give the LinkedIn list's date and the person's name.");
		if (!/^https:\/\/(www\.)?linkedin\.com\//.test(profile)) throw new Error("Give the person's profile URL.");
		return {
			action,
			args: { date, name, profile, note: str(b.note, 280), checkFirst: str(b.checkFirst, 200) },
			label: 'LinkedIn connect queued: ' + name,
		};
	}
	if (action === 'dnc') {
		const value = str(b.value, 200).trim().toLowerCase();
		if (!EMAIL.test(value) && !DOMAIN.test(value)) throw new Error('Give an email address or a domain.');
		return {
			action,
			args: { value, reason: str(b.reason, 120).trim() || 'added from Jarvis' },
			label: 'Do not contact ' + value,
		};
	}
	if (action === 'lead-set' || action === 'lead-drop' || action === 'allow-personal') {
		needWeek();
		const email = str(b.email, 200).trim().toLowerCase();
		if (!EMAIL.test(email)) throw new Error("That is not a lead's email.");
		if (action === 'allow-personal')
			return { action, args: { week, email }, label: 'Allow the personal address ' + email + ' (' + week + ')' };
		if (action === 'lead-drop') {
			const on = b.on !== false;
			return { action, args: { week, email, on }, label: (on ? 'Drop ' : 'Bring back ') + email + ' (' + week + ')' };
		}
		const field = str(b.field, 40);
		const value = str(b.value, 300).trim();
		if (!LEAD_EDITABLE.includes(field)) throw new Error('That field cannot be set from Jarvis.');
		if (!value) throw new Error('Write the value first.');
		return { action, args: { week, email, field, value }, label: 'Set ' + field + ' for ' + email + ' (' + week + ')' };
	}
	if (action === 'run') {
		const job = str(b.job, 20);
		if (!JOBS.includes(job)) throw new Error('Run prospects, leads, replies, companies or holidays.');
		return { action, args: { job }, label: 'Run the ' + job + ' job' };
	}
	throw new Error('Unknown marketing command.');
}

async function sendReply(ctx, db, body) {
	needKey(ctx);
	const id = str(body && body.id, 60);
	const text = str(body && body.text, 8000).trim();
	if (!ID.test(id)) throw new Error('That is not a reply id.');
	if (!text) throw new Error('Write the answer first.');
	const snap = await db.collection('jarvis_settings').doc('marketing_sync').get();
	const reply = ((snap.exists && (snap.data().replies || {}).items) || []).find((r) => r && r.id === id);
	if (!reply || !EMAIL.test(String(reply.to || ''))) throw new Error('That reply is not in the last sync.');
	if (reply.sent) throw new Error('That reply was already answered on ' + String(reply.sent).slice(0, 10) + '.');
	const subject = /^re:/i.test(String(reply.subject || ''))
		? String(reply.subject)
		: 'Re: ' + String(reply.subject || '');
	const html = text
		.split(/\n/)
		.map(
			(l) =>
				'<div>' + (l.trim() ? l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : '<br>') + '</div>'
		)
		.join('');
	await instantly(ctx, 'emails/reply', {
		method: 'POST',
		body: JSON.stringify({ eaccount: reply.to, reply_to_uuid: id, subject, body: { text, html } }),
	});
	return { id, to: String(reply.from || ''), subject };
}

// Sends a cold email again by forwarding it with its original body from the mailbox that sent it: to the same address
// (it never arrived or got buried) or to another contact at the organisation. Never to anyone on do-not-contact.
async function resend(ctx, db, body) {
	needKey(ctx);
	const id = str(body && body.id, 60);
	if (!ID.test(id)) throw new Error("That is not a sent email's id.");
	const e = await instantly(ctx, 'emails/' + id);
	if (Number(e.ue_type) !== 1 && Number(e.ue_type) !== 3) throw new Error('Only an email we sent can be sent again.');
	const lead = String(e.lead || String(e.to_address_email_list || '').split(',')[0] || '')
		.trim()
		.toLowerCase();
	const to =
		str(body && body.to, 200)
			.trim()
			.toLowerCase() || lead;
	if (!EMAIL.test(to)) throw new Error('Give the address to send it to.');
	const sync = await db.collection('jarvis_settings').doc('marketing_sync').get();
	const dnc = ((sync.exists && (sync.data().dnc || {}).items) || []).map((d) =>
		String((d && d.value) || '').toLowerCase()
	);
	if (dnc.includes(to) || dnc.includes(domainOf(to))) throw new Error(to + ' is on the do-not-contact list.');
	const note = str(body && body.note, 2000).trim();
	await instantly(ctx, 'emails/forward', {
		method: 'POST',
		body: JSON.stringify({
			reply_to_uuid: id,
			eaccount: String(e.eaccount || ''),
			to_address_email_list: to,
			subject: String(e.subject || '').replace(/^(fwd?|re):\s*/i, ''),
			body: note
				? {
						text: note,
						html: note
							.split(/\n/)
							.map(
								(l) =>
									'<div>' +
									(l.trim() ? l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : '<br>') +
									'</div>'
							)
							.join(''),
					}
				: undefined,
			include_original_body: true,
		}),
	});
	const at = new Date(ctx.now).toISOString();
	const ref = db.collection('jarvis_settings').doc('marketing_resends');
	const done = await ref.get();
	const list = (done.exists && Array.isArray(done.data()[id]) ? done.data()[id] : []).concat({
		to,
		at,
		same: to === lead,
	});
	await ref.set({ [id]: list.slice(-5) }, { merge: true });
	return { id, to, same: to === lead, from: String(e.eaccount || ''), subject: String(e.subject || '') };
}

async function command(ctx, db, body) {
	const now = new Date(ctx.now).toISOString();
	const add = (c) =>
		db
			.collection('jarvis_commands')
			.add({ kind: 'marketing', action: c.action, args: c.args, label: c.label, status: 'pending', createdAt: now })
			.then((ref) => ({ queued: ref.id, action: c.action, label: c.label }));
	if (body && body.action === 'linkedin-send') {
		const c = commandOf(body);
		const q = await linkedin.queueSend(db, c.args, ctx.now);
		return Object.assign({ ok: true, action: c.action, label: c.label }, q);
	}
	if (body && body.action === 'reply') {
		const sent = await sendReply(ctx, db, body);
		return Object.assign(
			await add({ action: 'replied', args: { id: sent.id, at: now }, label: 'Answered ' + sent.to }),
			{ sent, syncing: await startSync(ctx) }
		);
	}
	const c = commandOf(body);
	const out = await add(c);
	if (c.action === 'dnc' && (ctx.env || {}).INSTANTLY_API_KEY)
		out.blocked = (await block(ctx, { value: c.args.value })).blocked;
	out.syncing = await startSync(ctx);
	return out;
}

module.exports = {
	marketing,
	campaignRows,
	leadCounts,
	launchReady,
	launch,
	LAUNCH_DAYS,
	prospectRows,
	noteRows,
	parseName,
	windowOf,
	agencyOutreach,
	campaignAct,
	mailboxAct,
	block,
	prospectLines,
	queueProspects,
	syncRows,
	syncSource,
	commandOf,
	sendReply,
	command,
	sentRows,
	resend,
	resendCold,
	listColdResendCandidates,
	pickColdResendCandidates,
	coldResendSkip,
	coldResendEligible,
	NO_COLD_RESEND_CC,
	instantly,
	needKey,
	startSync,
	TTL: 10 * 60 * 1000,
};
