#!/usr/bin/env node
/* Buffer media scout (#4681): constantly watches LinkedIn (and other) Buffer posts for dead
   document/media URLs after Pages-light (#4643 / #4679). Learns privately via scout-learn and
   teaches Jarvis the remedia / feed-fallback playbook.

     BUFFER_API_KEY=... node scripts/buffer-media-scout.js [--dry-run]
     node scripts/buffer-media-scout.js --ledger-only   # no Buffer API; ledger + optional HEAD of known URLs

   Writes assets/social/buffer-media.json (last findings). Never auto-edits the arsenal. Remedia is a
   click / workflow dispatch (buffer-batch.yml mode=remedia), not a silent SAFE_ACTION. */

'use strict';

const fs = require('fs');
const path = require('path');
const ledger = require('./social-ledger');
const { mediaHost, bufferPosts, matchPost, batchIndex, takenBy } = require('./buffer-queue');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'assets/social/buffer-media.json');
const SITE_DOC = /\/media\/social-posts\/[\w-]+\/document\/[\w.-]+\.pdf/i;
const MEDIA_ERR =
	/media|attachment|document|timeout|too large|404|not served|unreachable|link attachment|file being too large/i;
const DAY = 86400000;

function args() {
	const out = {};
	for (const a of process.argv.slice(2)) {
		if (a === '--dry-run') out.dry = true;
		else if (a === '--ledger-only') out.ledgerOnly = true;
		else if (a.startsWith('--')) out[a.slice(2)] = true;
	}
	return out;
}

/** Classify one media URL: site document (always bad after #4643), release/site/buffer host, pdf-ish. */
function classifySource(url) {
	const source = String(url || '');
	const host = mediaHost(source);
	const siteDoc = SITE_DOC.test(source);
	const pdf = /\.pdf(\?|$)/i.test(source);
	return { source: source.replace(/\?.*$/, ''), host, siteDoc, pdf };
}

/** Ledger rows: LinkedIn (or any channel) failures that look like media/document problems. */
function scanLedger(book, { sinceMs = Date.now() - 14 * DAY } = {}) {
	const rows = [];
	for (const [post, entries] of Object.entries((book && book.posts) || {})) {
		for (const e of entries || []) {
			if (e.result !== 'failed') continue;
			const at = Date.parse(e.at || e.checked || '');
			if (Number.isFinite(at) && at < sinceMs) continue;
			const err = String(e.error || '');
			// Only media/document/timeout-shaped errors (not hub holds or unrelated LinkedIn fails).
			if (!MEDIA_ERR.test(err)) continue;
			const batch = String(post).split('/')[0];
			rows.push({
				kind: 'ledger-failed',
				post,
				batch,
				channel: e.channel,
				profile: e.profile || '',
				at: e.at || '',
				error: err.slice(0, 240),
				fix: 'retry-or-remedia',
			});
		}
	}
	return rows;
}

/**
 * Scheduled Buffer posts with document (or site /document/) assets that will fail at send.
 * When fetchImpl is set, HEAD each unique URL once.
 */
async function scanScheduled(posts, { index, book, fetchImpl } = {}) {
	const live = new Map();
	const head = async (url) => {
		if (!url) return false;
		if (live.has(url)) return live.get(url);
		if (!fetchImpl) {
			live.set(url, null);
			return null;
		}
		const res = await fetchImpl(url, { method: 'HEAD' }).catch(() => null);
		const ok = Boolean(res && res.ok);
		live.set(url, ok);
		return ok;
	};
	const rows = [];
	for (const item of posts || []) {
		const node = item.node || item;
		const slot = item.slot || 'linkedin';
		if (slot !== 'linkedin' && slot !== 'facebook') continue;
		const assets = node.assets || [];
		const name = index ? matchPost(index, node, slot, book ? takenBy(book, item) : () => false) : null;
		const batch = name && name !== '(no batch)' ? name.split('/')[0] : null;
		for (const asset of assets) {
			const c = classifySource(asset.source);
			const isDoc = asset.type === 'document' || c.pdf;
			if (!isDoc && !c.siteDoc) continue;
			let fix = null;
			let why = '';
			if (c.siteDoc) {
				fix = 'remedia';
				why = 'Pages /document/ PDF (dead after #4643); point at Release or feed JPG';
			} else if (fetchImpl) {
				const ok = await head(c.source);
				if (ok === false) {
					fix = 'remedia';
					why = 'asset URL does not answer 200';
				}
			}
			if (!fix) continue;
			rows.push({
				kind: 'scheduled-dead',
				post: name || '(no batch)',
				batch,
				channel: slot,
				id: node.id,
				dueAt: node.dueAt,
				source: c.source,
				host: c.host,
				why,
				fix,
			});
		}
	}
	return rows;
}

function remediaBatches(rows) {
	return [
		...new Set(
			(rows || []).filter((r) => r.fix === 'remedia' && r.batch && /^[\w-]+$/.test(r.batch)).map((r) => r.batch)
		),
	].sort();
}

function summarize(rows) {
	const siteDocs = rows.filter((r) => r.kind === 'scheduled-dead' && /Pages \/document/.test(r.why || '')).length;
	const deadAssets = rows.filter((r) => r.kind === 'scheduled-dead').length;
	const ledgerFails = rows.filter((r) => r.kind === 'ledger-failed').length;
	const batches = remediaBatches(rows);
	return {
		siteDocs,
		deadAssets,
		ledgerFails,
		batches,
		total: rows.length,
		needsRemedia: batches.length > 0,
	};
}

async function run(opts = {}) {
	const book = ledger.read(ledger.BUFFER);
	const rows = scanLedger(book);
	let scheduled = 0;
	if (!opts.ledgerOnly && process.env.BUFFER_API_KEY) {
		try {
			const index = batchIndex();
			const posts = await bufferPosts(['scheduled']);
			scheduled = posts.length;
			const found = await scanScheduled(posts, {
				index,
				book,
				fetchImpl: opts.skipHead ? null : fetch,
			});
			rows.push(...found);
		} catch (error) {
			const msg = String((error && error.message) || error || '');
			// Buffer auth blips (503) must not mark the scout never_run (#5090).
			if (/Buffer 503|Authentication service is unavailable|ECONNRESET|ETIMEDOUT/i.test(msg)) {
				console.warn('::warning::Buffer API unavailable (' + msg.slice(0, 120) + '); ledger-only scan');
			} else {
				throw error;
			}
		}
	} else if (!opts.ledgerOnly) {
		console.log('::warning::BUFFER_API_KEY unset; ledger-only scan');
	}
	const stats = summarize(rows);
	stats.scheduled = scheduled;
	stats.rows = rows.slice(0, 80);
	stats.at = new Date().toISOString();
	return stats;
}

async function main() {
	const opts = args();
	const Learn = require('../functions/scout-learn');
	const stats = await run({ ledgerOnly: opts.ledgerOnly, skipHead: opts['skip-head'] });
	console.log(
		[
			'buffer-media scout',
			stats.total + ' finding' + (stats.total === 1 ? '' : 's'),
			stats.siteDocs + ' site docs',
			stats.deadAssets + ' scheduled dead',
			stats.ledgerFails + ' ledger fails',
			'batches=' + (stats.batches.join(',') || '(none)'),
		].join(' · ')
	);
	stats.rows
		.slice(0, 30)
		.forEach((r) =>
			console.log(
				'  ' +
					r.kind +
					' ' +
					(r.post || '') +
					' ' +
					(r.channel || '') +
					' → ' +
					(r.fix || '') +
					(r.why ? ' (' + r.why + ')' : '') +
					(r.error ? ' [' + r.error.slice(0, 80) + ']' : '')
			)
		);

	const learned = Learn.learnFile('buffer-media', {
		siteDocs: stats.siteDocs,
		deadAssets: stats.deadAssets,
		ledgerFails: stats.ledgerFails,
		batches: stats.batches,
		scheduled: stats.scheduled,
		total: stats.total,
	});
	if (learned.asked.length) console.log('scout learn asks: ' + learned.asked.map((q) => q.text).join(' | '));
	if (!opts.dry) await Learn.syncFile('buffer-media').catch(() => null);

	const report = {
		version: 1,
		at: stats.at,
		siteDocs: stats.siteDocs,
		deadAssets: stats.deadAssets,
		ledgerFails: stats.ledgerFails,
		batches: stats.batches,
		scheduled: stats.scheduled,
		total: stats.total,
		needsRemedia: stats.needsRemedia,
		playbook:
			'LinkedIn document PDFs live on the batch GitHub Release (#4643). Site /document/ URLs 404. Fix: upload missing PDFs to the Release, then buffer-batch.yml mode=remedia for those batches (or feed JPG fallback via withLiveAssets). Sent LinkedIn docs need UI delete → --clear-sent-linkedin → --batch (#4246 / #4679).',
		rows: stats.rows,
		learn: learned.slice,
	};
	if (opts.dry) {
		console.log(JSON.stringify({ dry: true, batches: stats.batches, total: stats.total }, null, 2));
		return;
	}
	fs.mkdirSync(path.dirname(OUT), { recursive: true });
	fs.writeFileSync(OUT, JSON.stringify(report, null, '\t') + '\n');
	if (process.env.GITHUB_OUTPUT) {
		fs.appendFileSync(
			process.env.GITHUB_OUTPUT,
			[
				'findings=' + (stats.total > 0 ? 'true' : 'false'),
				'needs_remedia=' + (stats.needsRemedia ? 'true' : 'false'),
				'batches=' + stats.batches.join(','),
				'total=' + stats.total,
				'site_docs=' + stats.siteDocs,
			].join('\n') + '\n'
		);
	}
}

if (require.main === module)
	main().catch((error) => {
		console.error(error);
		// A spent Buffer 30d window frees up days later (#5275); do not red the scout for that.
		if (error && error.spent) {
			console.error('Buffer API limit spent; scout exits clean so the next window can run.');
			process.exit(0);
		}
		process.exit(1);
	});

module.exports = {
	classifySource,
	scanLedger,
	scanScheduled,
	remediaBatches,
	summarize,
	run,
	MEDIA_ERR,
	SITE_DOC,
};
