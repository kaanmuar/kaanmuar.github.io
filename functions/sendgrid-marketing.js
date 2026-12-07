'use strict';
/* SendGrid Marketing Campaigns helpers (#4666). Opted-in / warm contacts only — never Instantly cold leads.
   Upsert is PUT /v3/marketing/contacts; createSingleSend drafts only (schedule stays a manual ops step). */
const SG = 'https://api.sendgrid.com/v3';

function emailOk(value) {
	const s = String(value || '').trim();
	if (s.length > 254 || /\s/.test(s)) return false;
	const at = s.indexOf('@');
	if (at < 1 || at !== s.lastIndexOf('@')) return false;
	const domain = s.slice(at + 1);
	const dot = domain.lastIndexOf('.');
	return dot > 0 && dot < domain.length - 1;
}

function contactPayload(contacts, opts) {
	const listIds = (opts && opts.listIds) || [];
	if (!listIds.length) throw new Error('SendGrid Marketing upsert needs at least one list id.');
	const rows = [];
	for (const c of contacts || []) {
		if (!c || c.cold) continue;
		const email = String(c.email || '')
			.toLowerCase()
			.trim();
		if (!emailOk(email)) continue;
		const custom = {};
		const source = String(c.source || 'opted-in').slice(0, 80);
		custom.source = source;
		if (c.lang) custom.lang = String(c.lang).slice(0, 12);
		const row = { email, custom_fields: custom };
		const first = String(c.firstName || c.name || '')
			.trim()
			.slice(0, 80);
		if (first) row.first_name = first;
		rows.push(row);
	}
	return { list_ids: listIds.map(String), contacts: rows };
}

async function sgJson(fetchImpl, apiKey, method, path, body) {
	const res = await fetchImpl(SG + path, {
		method,
		headers: {
			Authorization: 'Bearer ' + apiKey,
			'Content-Type': 'application/json',
		},
		body: body == null ? undefined : JSON.stringify(body),
	});
	const text = await res.text();
	let data = null;
	try {
		data = text ? JSON.parse(text) : null;
	} catch (error) {
		data = { raw: text };
	}
	if (!res.ok) {
		throw new Error('SendGrid ' + method + ' ' + path + ' failed (' + res.status + '): ' + JSON.stringify(data));
	}
	return data;
}

async function upsertContacts(opts) {
	const o = opts || {};
	const fetchImpl = o.fetch || fetch;
	const payload = contactPayload(o.contacts, { listIds: o.listIds });
	if (!payload.contacts.length) return { job_id: null, skipped: true, contacts: 0 };
	const data = await sgJson(fetchImpl, o.apiKey, 'PUT', '/marketing/contacts', payload);
	return Object.assign({ contacts: payload.contacts.length }, data);
}

async function createSingleSend(opts) {
	const o = opts || {};
	const fetchImpl = o.fetch || fetch;
	const body = {
		name: String(o.name || 'Opted-in single send').slice(0, 100),
		categories: ['opted_in_customers'],
		send_to: { list_ids: [String(o.listId)] },
		email_config: {
			subject: String(o.subject || '').slice(0, 200),
			html_content: String(o.htmlContent || ''),
			plain_content: String(o.plainContent || ''),
			sender_id: Number(o.senderId),
			suppression_group_id: Number(o.suppressionGroupId),
		},
	};
	return sgJson(fetchImpl, o.apiKey, 'POST', '/marketing/singlesends', body);
}

/** Reviews / lead rows that ticked follow-up or carry optedIn. */
function pickOptedInFromReviews(rows) {
	const out = [];
	const seen = new Set();
	for (const r of rows || []) {
		if (!r) continue;
		const ok = r.followUp === true || r.optedIn === true || r.follow_up === true;
		if (!ok) continue;
		const email = String(r.email || '')
			.toLowerCase()
			.trim();
		if (!emailOk(email) || seen.has(email)) continue;
		seen.add(email);
		out.push({
			email,
			firstName: String(r.firstName || r.name || '')
				.trim()
				.slice(0, 80),
			lang: r.lang ? String(r.lang).slice(0, 12) : '',
			source: 'url-review-followup',
		});
	}
	return out;
}

module.exports = {
	contactPayload,
	upsertContacts,
	createSingleSend,
	pickOptedInFromReviews,
	emailOk,
};
