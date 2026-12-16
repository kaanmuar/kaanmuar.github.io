#!/usr/bin/env node
/* Post studio-origin batches (media/social-posts/own-*) through open-social APIs (#5334).
   Buffer (LI/X/FB/IG/TT/YT) stays on scripts/buffer-queue.js.

     node scripts/own-post.js [--batch own-2026-12-16-ab12cd34] [--network bluesky|…] [--dry-run] [--also-buffer]

   Secrets and composers match scripts/open-social-queue.js. Ledger: assets/social/open-social.json (and telegram.json
   for telegram / telegram-story). */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const q = require('./open-social-queue');
const ledger = require('./social-ledger');
const faceRoute = require('./face-route');
const { createGate } = require('./hub-gate');
const { FACES } = require('./brand-kit/faces');

const ROOT = path.resolve(__dirname, '..');
const OWN = /^own-/;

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

function isOwnBatch(name) {
	return OWN.test(String(name || ''));
}

/** Batches under media/social-posts/own-* with calendar + captions, same rules as open-social-queue.allBatches. */
function ownBatches(root = ROOT) {
	return q.allBatches(root).filter(isOwnBatch);
}

function validateBatch(batch, root = ROOT) {
	if (!/^[\w-]+$/.test(batch)) throw new Error('invalid batch name');
	if (!isOwnBatch(batch)) throw new Error(batch + ' is not an own-* batch');
	const dir = path.join(root, 'media/social-posts', batch);
	if (!fs.existsSync(path.join(dir, 'calendar.csv'))) throw new Error('missing calendar.csv in ' + batch);
	if (!fs.existsSync(path.join(dir, 'captions.json')) && !fs.readdirSync(dir).some((f) => f.endsWith('-captions.json')))
		throw new Error('missing captions in ' + batch);
	return dir;
}

function bufferHint(batch, dryRun) {
	const flag = dryRun ? ' --dry-run' : '';
	return (
		'Buffer lane (separate): BUFFER_API_KEY=... CLIP_BASE=<batch-release-url> ' +
		'node scripts/buffer-queue.js --batch ' +
		batch +
		flag
	);
}

function runAlsoBuffer(batches, dryRun) {
	for (const batch of batches) console.log(bufferHint(batch, dryRun));
	const ok = batches.every((batch) => {
		const r = spawnSync(
			process.execPath,
			[path.join(__dirname, 'buffer-queue.js'), '--batch', batch].concat(dryRun ? ['--dry-run'] : []),
			{ cwd: ROOT, encoding: 'utf8', env: process.env }
		);
		if (r.stdout) process.stdout.write(r.stdout);
		if (r.stderr) process.stderr.write(r.stderr);
		return r.status === 0;
	});
	return ok;
}

async function postOwn(batches, opts, root = ROOT) {
	const live = !opts['dry-run'];
	const only = opts.network ? String(opts.network) : '';
	if (only && !q.NETWORKS[only]) {
		const keys = Object.keys(q.NETWORKS).join(', ');
		throw new Error('--network must be one of ' + keys);
	}
	const books = {};
	const bookOf = (network) => {
		const file = q.LEDGERS[network] || ledger.OPEN_SOCIAL;
		if (!books[file]) {
			const book = ledger.read(file);
			books[file] = { book, before: JSON.stringify(book) };
		}
		return books[file].book;
	};
	const gate = createGate();
	const now = Date.now();
	let broken = false;
	const networks = only ? [only] : Object.keys(q.NETWORKS);
	for (const network of networks) {
		const book = bookOf(network);
		if (q.BRAND.has(network)) {
			const client = q.NETWORKS[network](faceRoute.faceEnv(faceRoute.DEFAULT));
			if (live && !client.ready) {
				console.log(network + ': ' + (client.skipWhy || 'no account connected, skipped'));
				continue;
			}
			try {
				if (live) client.profile = await client.login();
				const c = await q.run(
					network,
					client,
					batches.flatMap((name) => q.posts(name, root, network)),
					book,
					{ live, now, gate, face: q.ownFace }
				);
				q.report(network, c, { brand: true });
				if (c.failed) broken = true;
			} catch (error) {
				broken = true;
				console.log(network + ': ' + error.message);
			}
			continue;
		}
		const clients = [];
		for (const set of Object.keys(FACES)) {
			const client = q.NETWORKS[network](faceRoute.faceEnv(set));
			if (!live) {
				if (client.ready || set === faceRoute.DEFAULT) clients.push({ face: set, client });
				continue;
			}
			if (!client.ready) continue;
			try {
				client.profile = await client.login();
			} catch (error) {
				broken = true;
				console.log(network + ': ' + error.message);
				continue;
			}
			const face = faceRoute.accountFace(client.profile);
			if (!face || clients.some((c) => c.face === face)) {
				broken = true;
				console.log(
					network +
						': ' +
						client.profile +
						(face ? ' is held by two sets of secrets; the first posts' : " is no face's account, skipped")
				);
				continue;
			}
			clients.push({ face, client });
		}
		if (live && !clients.length) {
			const probe = q.NETWORKS[network](faceRoute.faceEnv(faceRoute.DEFAULT));
			console.log(network + ': ' + (probe.skipWhy || 'no account connected, skipped'));
			continue;
		}
		const connected = new Set(clients.filter((c) => c.client.ready).map((c) => c.face));
		const all = batches.flatMap((name) => q.posts(name, root, network));
		for (const { face, client } of clients) {
			const label = network + ' @' + FACES[face].handle;
			const list = all.filter(
				(post) => faceRoute.postFace(post.batch, post.slug, post.cap, q.ROUTES[network].slot, connected) === face
			);
			if (!live && !list.length) continue;
			try {
				const c = await q.run(network, client, list, book, { live, now, gate, face });
				q.report(label, c);
				if (c.failed) broken = true;
			} catch (error) {
				broken = true;
				console.log(label + ': ' + error.message);
			}
		}
	}
	if (live)
		Object.entries(books).forEach(([file, b]) => {
			if (JSON.stringify(b.book) !== b.before) ledger.write(file, b.book);
		});
	return broken;
}

async function main() {
	const opts = args();
	const dryRun = !!opts['dry-run'];
	const batchArg = opts.batch ? String(opts.batch) : '';
	const batches = batchArg ? [batchArg] : ownBatches();
	if (!batches.length) {
		console.log('no own-* batches under media/social-posts');
		return;
	}
	batches.forEach((b) => validateBatch(b));
	console.log((dryRun ? 'dry-run' : 'live') + ' own-post: ' + batches.join(', '));

	if (opts['also-buffer']) {
		console.log('— also-buffer —');
		if (!process.env.BUFFER_API_KEY) {
			batches.forEach((b) => console.log(bufferHint(b, dryRun)));
		} else if (!runAlsoBuffer(batches, dryRun)) {
			process.exit(1);
		}
	}

	const broken = await postOwn(batches, opts);
	if (broken) process.exit(1);
}

if (require.main === module)
	main().catch((error) => {
		console.error(error);
		process.exit(1);
	});

module.exports = { OWN, isOwnBatch, ownBatches, validateBatch, bufferHint, postOwn };
