/** Inverse-funnel lead state machine (#4599).
 *  Persist human-gated leads with lead_id → soft-preview ?lid= tracking.
 *    node scripts/hound-scouts/leads.js demo
 *    node scripts/hound-scouts/leads.js list [--state queued]
 *    node scripts/hound-scouts/leads.js advance <lead_id> <state> [--by operator] [--note …]
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const STORE = process.env.HOUND_LEADS_PATH || path.join(ROOT, 'assets', 'social', 'hound-leads.json');
const SITE = process.env.HOUND_SITE || 'https://carlosandmunoz.com';
const SLA_HOURS = Number(process.env.HOUND_SLA_HOURS) || 4;

const STATES = [
	'ingested',
	'scored',
	'queued',
	'public_replied',
	'dm_invited',
	'preview_opened',
	'paid',
	'rejected',
	'expired',
];

/** Allowed forward transitions (reject/expired from any open state). */
const NEXT = {
	ingested: ['scored', 'rejected', 'expired'],
	scored: ['queued', 'rejected', 'expired'],
	queued: ['public_replied', 'rejected', 'expired'],
	public_replied: ['dm_invited', 'rejected', 'expired'],
	dm_invited: ['preview_opened', 'rejected', 'expired'],
	preview_opened: ['paid', 'rejected', 'expired'],
	paid: [],
	rejected: [],
	expired: [],
};

function uuid() {
	if (crypto.randomUUID) return crypto.randomUUID();
	return crypto.randomBytes(16).toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

function load() {
	try {
		return JSON.parse(fs.readFileSync(STORE, 'utf8'));
	} catch {
		return { version: 1, ticket: 4599, at: null, leads: {} };
	}
}

function save(doc) {
	doc.at = new Date().toISOString();
	fs.mkdirSync(path.dirname(STORE), { recursive: true });
	fs.writeFileSync(STORE, JSON.stringify(doc, null, '\t') + '\n');
	return doc;
}

function softPreviewUrl(leadId, sampleUrl) {
	// Prefer short qalabreview path (/hound/<lid>/<host>) so UTMs + from=hound&lid survive (#4599 explorers).
	let host = '';
	if (sampleUrl) {
		try {
			host = new URL(sampleUrl.startsWith('http') ? sampleUrl : 'https://' + sampleUrl).hostname || '';
		} catch {
			host = '';
		}
	}
	if (host) return 'https://qalabreview.com/hound/' + encodeURIComponent(leadId) + '/' + encodeURIComponent(host);
	const u = new URL(SITE + '/qa-review.html');
	u.searchParams.set('from', 'hound');
	u.searchParams.set('lid', leadId);
	return u.toString();
}

function clusterOf(hit) {
	const seed = hit.suggested_seed_id || '';
	const scout = hit.scout_id || '';
	if (seed) return 'seed:' + seed;
	if (/geo|llms|chatgpt|perplexity/i.test(scout + ' ' + (hit.title || ''))) return 'cluster:geo';
	if (/deliver|spam|spf|dkim/i.test(scout + ' ' + (hit.title || ''))) return 'cluster:deliverability';
	if (/a11y|wcag|accessib/i.test(scout + ' ' + (hit.title || ''))) return 'cluster:a11y';
	if (/perf|bounce|lcp|vitals/i.test(scout + ' ' + (hit.title || ''))) return 'cluster:perf';
	if (/hunger|sell|leads|visibility/i.test(scout + ' ' + (hit.title || ''))) return 'cluster:hunger';
	return 'cluster:general';
}

function stamp(state, by, note) {
	return { state, at: new Date().toISOString(), by: by || 'system', note: note || null };
}

function fromHit(hit, opts) {
	const by = (opts && opts.by) || 'hound';
	const lead_id = hit.lead_id || uuid();
	const heat = Number(hit.intent_heat_score) || 0;
	const now = Date.now();
	const lead = {
		lead_id,
		key: hit.key || null,
		platform: hit.platform || '',
		thread_url: hit.thread_url || hit.url || '',
		author_handle: hit.author_handle || '',
		title: hit.title || '',
		cluster_id: hit.cluster_id || clusterOf(hit),
		intent_heat_score: heat,
		state: 'queued',
		states: [stamp('ingested', by), stamp('scored', by), stamp('queued', by)],
		soft_preview_url: softPreviewUrl(lead_id, hit.sample_url || hit.domain),
		drafted_reply_en: hit.drafted_reply_en || '',
		drafted_dm_en: hit.drafted_dm_en || '',
		sla_due_at: new Date(now + SLA_HOURS * 3600000).toISOString(),
		scout_id: hit.scout_id || '',
		suggested_sku: hit.suggested_sku || 'soft_preview',
		suggested_seed_id: hit.suggested_seed_id || '',
		signal_tags: hit.signal_tags || [],
		distress_quotes: hit.distress_quotes || [],
		humanGate: true,
		noAutoSend: true,
	};
	return lead;
}

function upsertFromHits(hits, opts) {
	const doc = load();
	const out = [];
	for (const hit of hits || []) {
		const existing = hit.lead_id && doc.leads[hit.lead_id];
		if (existing) {
			out.push(existing);
			continue;
		}
		if (hit.key && Object.values(doc.leads).some((l) => l.key === hit.key)) {
			const dup = Object.values(doc.leads).find((l) => l.key === hit.key);
			out.push(dup);
			continue;
		}
		const lead = fromHit(hit, opts);
		doc.leads[lead.lead_id] = lead;
		out.push(lead);
	}
	if (!(opts && opts.dryRun)) save(doc);
	return out;
}

function get(leadId) {
	return load().leads[leadId] || null;
}

function list(filter) {
	const leads = Object.values(load().leads);
	let out = leads;
	if (filter && filter.state) out = out.filter((l) => l.state === filter.state);
	if (filter && filter.open) {
		const closed = new Set(['paid', 'rejected', 'expired']);
		out = out.filter((l) => !closed.has(l.state));
	}
	out.sort((a, b) => String(a.sla_due_at || '').localeCompare(String(b.sla_due_at || '')));
	return out;
}

function advance(leadId, toState, opts) {
	const by = (opts && opts.by) || 'operator';
	const note = (opts && opts.note) || null;
	if (!STATES.includes(toState)) throw new Error('unknown state: ' + toState);
	const doc = load();
	const lead = doc.leads[leadId];
	if (!lead) throw new Error('lead not found: ' + leadId);
	const allowed = NEXT[lead.state] || [];
	if (!allowed.includes(toState)) {
		throw new Error('cannot go from ' + lead.state + ' to ' + toState + ' (allowed: ' + allowed.join(', ') + ')');
	}
	lead.state = toState;
	lead.states = (lead.states || []).concat([stamp(toState, by, note)]);
	if (toState === 'dm_invited' && !lead.soft_preview_url) {
		lead.soft_preview_url = softPreviewUrl(lead.lead_id);
	}
	doc.leads[leadId] = lead;
	if (!(opts && opts.dryRun)) save(doc);
	return lead;
}

function expireOverdue(opts) {
	const now = Date.now();
	const doc = load();
	let n = 0;
	Object.values(doc.leads).forEach((lead) => {
		if (['paid', 'rejected', 'expired'].includes(lead.state)) return;
		if (!lead.sla_due_at) return;
		if (Date.parse(lead.sla_due_at) > now) return;
		if (lead.state === 'queued' || lead.state === 'scored') {
			lead.state = 'expired';
			lead.states = (lead.states || []).concat([stamp('expired', 'sla', 'SLA ' + SLA_HOURS + 'h elapsed')]);
			n += 1;
		}
	});
	if (n && !(opts && opts.dryRun)) save(doc);
	return n;
}

function demo() {
	const hit = {
		key: 'demo-key',
		platform: 'reddit',
		thread_url: 'https://www.reddit.com/r/SEO/comments/demo/',
		author_handle: 'demo_founder',
		title: "ChatGPT doesn't mention our brand",
		intent_heat_score: 62,
		scout_id: 'hound-geo-ghost',
		suggested_sku: 'soft_preview',
		suggested_seed_id: 'seed_03',
		drafted_reply_en: 'Have you checked whether llms.txt and citation pages are crawlable?',
		domain: 'example.com',
	};
	const [lead] = upsertFromHits([hit], { by: 'demo' });
	advance(lead.lead_id, 'public_replied', { by: 'demo', note: 'public help' });
	advance(lead.lead_id, 'dm_invited', { by: 'demo', note: 'invite soft preview' });
	advance(lead.lead_id, 'preview_opened', { by: 'demo', note: 'lid hit' });
	advance(lead.lead_id, 'paid', { by: 'demo', note: 'converted' });
	const final = get(lead.lead_id);
	const ok =
		final &&
		final.state === 'paid' &&
		final.states.length >= 7 &&
		final.states.every((s) => s.at && s.by) &&
		String(final.soft_preview_url).includes(final.lead_id);
	console.log(ok ? 'demo OK' : 'demo FAIL', final && final.lead_id, final && final.state);
	console.log('preview', final && final.soft_preview_url);
	return ok ? 0 : 1;
}

async function main(argv) {
	const args = argv.slice(2);
	const cmd = args[0] || 'list';
	if (cmd === 'demo') process.exit(demo());
	if (cmd === 'list') {
		const stIdx = args.indexOf('--state');
		const state = stIdx >= 0 ? args[stIdx + 1] : null;
		const rows = list({ state, open: !state });
		console.log(rows.length + ' leads');
		rows.slice(0, 40).forEach((l) => {
			const due = l.sla_due_at ? ' sla ' + l.sla_due_at : '';
			console.log(
				l.lead_id.slice(0, 8) +
					'  ' +
					String(l.state).padEnd(14) +
					'  ' +
					l.intent_heat_score +
					'  ' +
					l.platform +
					'  ' +
					(l.title || '').slice(0, 60) +
					due
			);
		});
		return;
	}
	if (cmd === 'advance') {
		const id = args[1];
		const to = args[2];
		const byIdx = args.indexOf('--by');
		const noteIdx = args.indexOf('--note');
		const lead = advance(id, to, {
			by: byIdx >= 0 ? args[byIdx + 1] : 'operator',
			note: noteIdx >= 0 ? args[noteIdx + 1] : null,
		});
		console.log(lead.lead_id, '→', lead.state);
		return;
	}
	if (cmd === 'expire') {
		console.log('expired', expireOverdue({}));
		return;
	}
	if (cmd === 'get') {
		console.log(JSON.stringify(get(args[1]), null, 2));
		return;
	}
	console.error('usage: leads.js list|get|advance|expire|demo');
	process.exit(2);
}

if (require.main === module) {
	main(process.argv).catch((err) => {
		console.error(err.message || err);
		process.exit(1);
	});
}

module.exports = {
	STATES,
	NEXT,
	STORE,
	SITE,
	SLA_HOURS,
	uuid,
	load,
	save,
	softPreviewUrl,
	clusterOf,
	fromHit,
	upsertFromHits,
	get,
	list,
	advance,
	expireOverdue,
	demo,
};
