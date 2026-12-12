#!/usr/bin/env node
/* Daily community-network day pack (#5184): four-agent loop for DEV / Qiita / HN / Lobsters / SE / Zenn.

     node scripts/community-daily.js [--dry-run] [--ai] [--json]

   Agents (same day, no engagement acts — #1988):
     1. Scout     — secrets, accounts, eligible hub window, pending human drafts
     2. Composer  — community-compose packs (titles/tags/bodies/JP notes; optional Gemini)
     3. Studio    — card/clip/brand asset readiness under media/community-networks/
     4. Publisher — dry-run posture for qiita/devto queues + human submit digest

   Writes assets/social/community-daily.json (and prints a digest). Never posts. */

const fs = require('fs');
const path = require('path');
const { COMMUNITY_NETWORKS, FACES } = require('./brand-kit/faces');
const { feedPosts, articles, eligible, due } = require('./qiita-queue');
const compose = require('./community-compose');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'assets/social/community-daily.json');
const MEDIA = path.join(ROOT, 'media/community-networks');
const DRAFTS = path.join(ROOT, 'assets/social/community-drafts.json');

function args() {
	const out = {};
	const argv = process.argv.slice(2);
	for (let i = 0; i < argv.length; i += 1) {
		const key = argv[i].replace(/^--/, '');
		const next = argv[i + 1];
		if (next === undefined || next.startsWith('--')) out[key] = true;
		else {
			out[key] = next;
			i += 1;
		}
	}
	return out;
}

function secretOn(name) {
	return !!String(process.env[name] || '').trim();
}

function readJson(file, fallback) {
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'));
	} catch (error) {
		if (error.code === 'ENOENT') return fallback;
		throw error;
	}
}

function ledgerSummary(channelFile) {
	const book = readJson(path.join(ROOT, channelFile), null);
	if (!book || !book.posts) return { file: channelFile, sent: 0, failed: 0, missing: !book };
	let sent = 0;
	let failed = 0;
	Object.values(book.posts).forEach((rows) => {
		(rows || []).forEach((row) => {
			if (row.result === 'sent' || row.result === 'queued') sent += 1;
			if (row.result === 'failed') failed += 1;
		});
	});
	return { file: channelFile, sent, failed, missing: false };
}

/** Agent 1 — Scout */
function scout(now) {
	const candidates = due(articles(feedPosts()).filter(eligible), now);
	const queue = readJson(DRAFTS, { drafts: [] });
	const pending = (queue.drafts || []).filter((d) => d.status === 'pending');
	const byNetwork = {};
	pending.forEach((d) => {
		byNetwork[d.network] = (byNetwork[d.network] || 0) + 1;
	});
	const secrets = {
		DEVTO_API_KEY: secretOn('DEVTO_API_KEY'),
		DEVTO_API_KEY_ES: secretOn('DEVTO_API_KEY_ES'),
		QIITA_TOKEN: secretOn('QIITA_TOKEN'),
		QIITA_TOKEN_ES: secretOn('QIITA_TOKEN_ES'),
		GEMINI_API_KEY: secretOn('GEMINI_API_KEY'),
	};
	const networks = COMMUNITY_NETWORKS.map((n) => ({
		id: n.id,
		name: n.name,
		mode: n.mode,
		exists: n.exists,
		pending: byNetwork[n.id] || 0,
		access: n.access,
	}));
	return {
		agent: 'scout',
		at: new Date(now).toISOString(),
		faces: { en: FACES.en?.handle || 'qalaburlreview', es: FACES.es?.handle || 'qaurlreview' },
		secrets,
		eligibleInWindow: candidates.length,
		sampleKeys: candidates.slice(0, 5).map((a) => a.key),
		pendingHuman: pending.length,
		pendingByNetwork: byNetwork,
		networks,
		trendsOnly: true,
		note: 'Engagement acts stay false on these networks (#1988).',
	};
}

/** Agent 2 — Composer */
async function composer(now, { ai }) {
	const packs = await compose.compose({ ai });
	return {
		agent: 'composer',
		at: new Date(now).toISOString(),
		ai: !!ai,
		count: packs.length,
		packs,
	};
}

/** Agent 3 — Studio (media / branding / clips / graphs slots) */
function studio(now, packs) {
	const slots = ['branding', 'icons', 'avatars', 'banners', 'graphs', 'infographs', 'analytics', 'clips'];
	const faces = ['en', 'es'];
	const inventory = {};
	faces.forEach((face) => {
		inventory[face] = {};
		slots.forEach((slot) => {
			const dir = path.join(MEDIA, face, slot);
			inventory[face][slot] = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => !f.startsWith('.')) : [];
		});
	});
	const cards = packs.map((p) => ({
		id: p.id,
		card: p.media.card,
		cardOk: !!(p.media.card && fs.existsSync(path.join(ROOT, p.media.card))),
		clip: p.media.clip,
	}));
	const missingSlots = [];
	faces.forEach((face) => {
		slots.forEach((slot) => {
			if (!inventory[face][slot].length) missingSlots.push(face + '/' + slot);
		});
	});
	return {
		agent: 'studio',
		at: new Date(now).toISOString(),
		root: 'media/community-networks',
		inventory,
		missingSlots,
		cards,
		clipPolicy:
			'Voiced clips stay on Buffer/open-social paths (social-clips.mdc); community articles reuse hub feed JPG cards.',
		pagesWeight: 'Bulk video stays on batch Releases / CLIP_BASE — never commit into Pages (#4639).',
	};
}

/** Agent 4 — Publisher posture (no live posts from this script) */
function publisher(now, scoutResult) {
	const qiita = ledgerSummary('assets/social/qiita.json');
	const devto = ledgerSummary('assets/social/devto.json');
	const actions = [];
	if (scoutResult.secrets.QIITA_TOKEN || scoutResult.secrets.QIITA_TOKEN_ES) {
		actions.push({ workflow: 'qiita.yml', cron: '41 15 * * *', ready: true });
	} else {
		actions.push({ workflow: 'qiita.yml', ready: false, wait: 'QIITA_TOKEN(+_ES)' });
	}
	if (scoutResult.secrets.DEVTO_API_KEY || scoutResult.secrets.DEVTO_API_KEY_ES) {
		actions.push({ workflow: 'devto.yml', cron: '27 15 * * *', ready: true });
	} else {
		actions.push({ workflow: 'devto.yml', ready: false, wait: 'DEVTO_API_KEY(+_ES)' });
	}
	actions.push({
		workflow: 'community-drafts.yml',
		cron: '12 16 * * *',
		ready: true,
		human: true,
		pending: scoutResult.pendingHuman,
	});
	return {
		agent: 'publisher',
		at: new Date(now).toISOString(),
		ledgers: { qiita, devto, communityDrafts: 'assets/social/community-drafts.json' },
		actions,
		jarvis: 'STAGE copy points Carlos at community-daily.json + community-drafts.json for human submit.',
		never: ['auto-upvote', 'auto-comment', 'auto-publish-qiita', 'auto-submit-hn'],
	};
}

function digest(pack) {
	const lines = [];
	lines.push('Community daily (' + pack.day + ') — 4 agents');
	lines.push(
		'Scout: ' +
			pack.scout.eligibleInWindow +
			' eligible, ' +
			pack.scout.pendingHuman +
			' human pending; secrets qiita_es=' +
			pack.scout.secrets.QIITA_TOKEN_ES +
			' devto=' +
			pack.scout.secrets.DEVTO_API_KEY
	);
	lines.push('Composer: ' + pack.composer.count + ' packs' + (pack.composer.ai ? ' (ai)' : ''));
	lines.push(
		'Studio: ' +
			pack.studio.cards.filter((c) => c.cardOk).length +
			'/' +
			pack.studio.cards.length +
			' cards ok; ' +
			pack.studio.missingSlots.length +
			' empty media slots'
	);
	lines.push(
		'Publisher: ' +
			pack.publisher.actions.filter((a) => a.ready).length +
			'/' +
			pack.publisher.actions.length +
			' workflows ready'
	);
	return lines.join('\n');
}

async function run(opts = {}) {
	const now = Date.now();
	const day = new Date(now).toISOString().slice(0, 10);
	const scoutResult = scout(now);
	const composerResult = await composer(now, { ai: !!opts.ai });
	const studioResult = studio(now, composerResult.packs);
	const publisherResult = publisher(now, scoutResult);
	const pack = {
		version: 1,
		ticket: 5184,
		day,
		generatedAt: new Date(now).toISOString(),
		agents: ['scout', 'composer', 'studio', 'publisher'],
		scout: scoutResult,
		composer: composerResult,
		studio: studioResult,
		publisher: publisherResult,
	};
	pack.digest = digest(pack);
	return pack;
}

async function main() {
	const opts = args();
	const pack = await run(opts);
	if (!opts['dry-run']) {
		fs.mkdirSync(path.dirname(OUT), { recursive: true });
		fs.writeFileSync(OUT, JSON.stringify(pack, null, 1) + '\n');
	}
	if (opts.json) process.stdout.write(JSON.stringify(pack, null, 2) + '\n');
	else
		console.log(pack.digest + (opts['dry-run'] ? '\n(dry-run: not written)' : '\nwrote ' + path.relative(ROOT, OUT)));
}

if (require.main === module)
	main().catch((error) => {
		console.error(error);
		process.exit(1);
	});

module.exports = {
	scout,
	composer,
	studio,
	publisher,
	digest,
	run,
	OUT,
};
