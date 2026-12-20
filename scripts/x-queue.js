#!/usr/bin/env node
/* Posts @qaurlreview's due es/pt X slots from the Mac browser (#5405). The account stays off Buffer, the same
   split Instagram and Threads already use: @qalaburlreview keeps the Buffer X channel, and es/pt leave it once
   faces.js marks @qaurlreview as existing (scripts/buffer-queue.js facesOn).

     node scripts/x-queue.js [--dry-run] [--batch <name>]
     node scripts/x-queue.js --follow     follow @qalaburlreview from @qaurlreview, once

   Sign in first: node scripts/engagement-browser/agent.js login x_es
   The Chrome profile is ~/Library/Application Support/QALab/engagement-browser/profiles/x_es, opened only
   through this script or the engagement agent (#3163). A slot more than MISSED_MS old is left alone. A post
   Buffer already sent or still has queued on @qalaburlreview is left there until --reroute marks it moved.
   Hub first (scripts/hub-gate.js). At most PER_RUN posts a run. Ledger: assets/social/x.json. */

const fs = require('fs');
const os = require('os');
const path = require('path');
const ledger = require('./social-ledger');
const { createGate, prepareCaption } = require('./hub-gate');
const faceRoute = require('./face-route');
const socialClip = require('./social-clip');
const open = require('./open-social-queue');
const { NETWORKS } = require('./engagement-browser/networks');

const ROOT = path.resolve(__dirname, '..');
const STATE = path.join(os.homedir(), 'Library/Application Support/QALab/engagement-browser');
const PROFILE = path.join(STATE, 'profiles', 'x_es');
const FACE = 'es';
const HANDLE = 'qaurlreview';
const PROFILE_NAME = 'x (qaurlreview)';
const PER_RUN = 2;
const MISSED_MS = open.MISSED_MS;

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

function bufferHold(book, name) {
	const entries = ((book && book.posts && book.posts[name]) || []).filter((e) => e.channel === 'x');
	if (entries.some((e) => e.result === 'sent')) return 'already sent on X';
	if (entries.some((e) => e.result === 'queued')) return 'still queued on Buffer';
	return '';
}

function duePosts(now, root, batch) {
	const batches = batch ? [batch] : open.allBatches(root);
	const list = [];
	for (const name of batches) {
		for (const post of open.posts(name, root, 'bluesky')) {
			if (faceRoute.postFace(post.batch, post.slug, post.cap, 'x', new Set(['en', 'es']), root) !== FACE) continue;
			list.push(post);
		}
	}
	return open.todoFor('x', list, ledger.read(path.join(root, ledger.X)), now);
}

function captionOf(post) {
	const text = faceRoute.captionFor(post.cap, 'x', FACE);
	return prepareCaption({
		text,
		network: 'x',
		batch: post.batch,
		slug: post.slug,
		lang: faceRoute.captionLang(post.cap, 'x', FACE),
	}).text;
}

function wantsClip(post) {
	const clip = post.clip || socialClip.fromBatch(post.batch, post.slug, post.cap, faceRoute.voiced(post.batch));
	const lang = clip && clip.lang;
	return clip && clip.url && (lang === 'es' || lang === 'pt') ? clip : null;
}

async function download(url, file) {
	const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
	if (!res.ok) throw new Error('download ' + res.status + ' ' + url);
	fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
	return file;
}

function playwright() {
	for (const name of ['playwright-core', 'playwright']) {
		try {
			return require(name);
		} catch (error) {
			/* next */
		}
	}
	throw new Error('Playwright is not installed.');
}

async function launch() {
	fs.mkdirSync(PROFILE, { recursive: true });
	const ctx = await playwright().chromium.launchPersistentContext(PROFILE, {
		channel: 'chrome',
		headless: false,
		viewport: null,
		locale: 'es-CO',
		timezoneId: 'America/Bogota',
		ignoreDefaultArgs: ['--enable-automation'],
		args: ['--disable-blink-features=AutomationControlled'],
	});
	const page = ctx.pages()[0] || (await ctx.newPage());
	return { ctx, page };
}

async function publish(page, { text, file }) {
	await page.goto('https://x.com/compose/post', { waitUntil: 'domcontentloaded', timeout: 45000 });
	const box = page.locator('[data-testid="tweetTextarea_0"]').first();
	await box.waitFor({ state: 'visible', timeout: 20000 });
	await box.click();
	await page.keyboard.insertText(text);
	if (file) {
		await page.locator('input[data-testid="fileInput"]').first().setInputFiles(file, { timeout: 15000 });
		await page.locator('[data-testid="attachments"]').first().waitFor({ state: 'visible', timeout: 30000 });
	}
	const send = page.locator('[data-testid="tweetButton"]').first();
	await send.waitFor({ state: 'visible', timeout: 15000 });
	await send.click();
	await box.waitFor({ state: 'hidden', timeout: 20000 }).catch(() => null);
	await page.goto('https://x.com/' + HANDLE, { waitUntil: 'domcontentloaded', timeout: 45000 });
	const href = await page
		.locator('article[data-testid="tweet"] a[href*="/' + HANDLE + '/status/"]')
		.first()
		.getAttribute('href')
		.catch(() => '');
	const id = ((href || '').match(/status\/(\d+)/) || [])[1] || '';
	if (!id) throw new Error('The post did not show on @' + HANDLE + '.');
	return { id, url: 'https://x.com/' + HANDLE + '/status/' + id };
}

async function main() {
	const opts = args();
	const now = Date.now();
	const book = ledger.read(path.join(ROOT, ledger.X));
	const buffer = ledger.read(path.join(ROOT, ledger.BUFFER));
	const gate = createGate();
	const todo = duePosts(now, ROOT, opts.batch && String(opts.batch));
	if (opts['dry-run'] || opts.follow) {
		for (const post of todo.slice(0, PER_RUN)) {
			const name = post.batch + '/' + post.slug;
			const hold = bufferHold(buffer, name);
			const hub = await gate(post.batch, post.slug, post.cap, new Date(post.at).toISOString());
			console.log(
				'dry-run',
				'@' + HANDLE,
				name,
				new Date(post.at).toISOString(),
				hold || (hub.why ? 'HELD: ' + hub.why : 'hub ok'),
				captionOf(post).split('\n')[0]
			);
		}
		if (!todo.length) console.log('nothing due for @' + HANDLE);
		if (!opts.follow) return;
	}
	const { ctx, page } = await launch();
	try {
		const who = String((await NETWORKS.x_es.signedIn(page)) || '')
			.replace(/^@/, '')
			.toLowerCase();
		if (who !== HANDLE) throw new Error('Signed in as ' + (who || 'nobody') + ', not @' + HANDLE + '. Run: node scripts/engagement-browser/agent.js login x_es');
		if (opts.follow) {
			await NETWORKS.x_es.follow(page, { author: { handle: 'qalaburlreview' } });
			console.log('followed @qalaburlreview');
			if (opts['dry-run']) return;
		}
		let posted = 0;
		for (const post of todo) {
			if (posted >= PER_RUN) break;
			const name = post.batch + '/' + post.slug;
			const hold = bufferHold(buffer, name);
			if (hold) {
				console.log('held', name, '-', hold);
				continue;
			}
			const at = new Date().toISOString();
			const hub = await gate(post.batch, post.slug, post.cap, at);
			if (hub.why) {
				console.log('held', name, '-', hub.why);
				ledger.record(book, name, { channel: 'x', profile: PROFILE_NAME, at, result: 'failed', error: 'Hub first: ' + hub.why, checked: at });
				continue;
			}
			const clip = wantsClip(post);
			const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'x-queue-'));
			let file = '';
			try {
				if (clip) file = await download(clip.url, path.join(dir, post.slug + '.mp4'));
				else if (fs.existsSync(post.image)) file = post.image;
				else if (post.url) file = await download(post.url, path.join(dir, post.slug + '.jpg'));
				const sent = await publish(page, { text: captionOf(post), file });
				ledger.record(book, name, {
					channel: 'x',
					profile: PROFILE_NAME,
					id: sent.id,
					url: sent.url,
					at,
					result: 'sent',
					checked: at,
				});
				posted += 1;
				console.log('posted', name, sent.url);
			} catch (error) {
				ledger.record(book, name, {
					channel: 'x',
					profile: PROFILE_NAME,
					at,
					result: 'failed',
					error: String(error.message || error).slice(0, 180),
					checked: at,
				});
				console.log('failed', name, '-', error.message);
			} finally {
				fs.rmSync(dir, { recursive: true, force: true });
			}
		}
		ledger.write(path.join(ROOT, ledger.X), book);
		console.log(posted + ' posted');
	} finally {
		await ctx.close();
	}
}

if (require.main === module)
	main().catch((error) => {
		console.error(error.message || error);
		process.exit(1);
	});

module.exports = { duePosts, bufferHold, captionOf, PER_RUN, MISSED_MS, PROFILE_NAME };
