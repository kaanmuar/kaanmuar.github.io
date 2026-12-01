/** Reply watcher (#4599): flag public_replied leads whose author may have answered.
 *  Offline mode matches engagement waiting drafts / local notes; Mac mode can be
 *  extended to poll threads via engagement-browser (never auto-DMs).
 *
 *    node scripts/hound-scouts/reply-watch.js
 *    node scripts/hound-scouts/reply-watch.js --dry-run
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Leads = require('./leads');

const ROOT = path.join(__dirname, '..', '..');
const WAITING = path.join(ROOT, 'assets', 'social', 'engagement-waiting.json');
const OUT = path.join(__dirname, 'reply-watch.json');

function loadWaiting() {
	try {
		return JSON.parse(fs.readFileSync(WAITING, 'utf8'));
	} catch {
		return { items: [] };
	}
}

function watch(opts) {
	const dry = !!(opts && opts.dryRun);
	const waiting = loadWaiting();
	const items = waiting.items || waiting.drafts || waiting || [];
	const list = Array.isArray(items) ? items : [];
	const byUrl = new Map();
	list.forEach((d) => {
		const url = d.url || d.thread_url || (d.post && d.post.url) || '';
		if (url) byUrl.set(String(url).split('?')[0], d);
	});

	const hits = [];
	Leads.list({ state: 'public_replied' }).forEach((lead) => {
		const key = String(lead.thread_url || '')
			.split('?')[0]
			.replace(/\/$/, '');
		let match = null;
		byUrl.forEach((d, url) => {
			if (match) return;
			if (url.includes(key) || key.includes(url) || (lead.author_handle && String(d.author || d.handle || '').includes(lead.author_handle))) {
				match = d;
			}
		});
		if (!match) return;
		const task = {
			lead_id: lead.lead_id,
			thread_url: lead.thread_url,
			author_handle: lead.author_handle,
			soft_preview_url: lead.soft_preview_url,
			drafted_dm_en: lead.drafted_dm_en,
			matched_waiting: true,
			at: new Date().toISOString(),
		};
		hits.push(task);
		if (!dry) {
			try {
				Leads.advance(lead.lead_id, 'dm_invited', {
					by: 'reply-watch',
					note: 'author activity matched engagement waiting — draft DM ready (human send)',
				});
			} catch {
				/* already past or blocked */
			}
		}
	});

	const doc = { at: new Date().toISOString(), count: hits.length, items: hits, humanGate: true, noAutoSend: true };
	if (!dry) {
		fs.mkdirSync(path.dirname(OUT), { recursive: true });
		fs.writeFileSync(OUT, JSON.stringify(doc, null, '\t') + '\n');
	}
	console.log((dry ? 'dry ' : '') + 'reply-watch: ' + hits.length + ' lead(s) ready for DM invite');
	hits.forEach((h) => console.log('- ' + h.lead_id.slice(0, 8) + '  ' + (h.thread_url || '').slice(0, 80)));
	return doc;
}

if (require.main === module) {
	watch({ dryRun: process.argv.includes('--dry-run') });
}

module.exports = { watch, OUT };
