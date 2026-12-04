'use strict';
/*
 * Post real Telegram channel Stories as Carlos (channel admin) through WebK's MTProto session (#4667).
 * Bot API cannot post channel Stories; WebK's UI cannot compose them; this drives the signed-in
 * engagement Chrome profile (profiles/telegram) and calls stories.sendStory.
 *
 *   node scripts/engagement-browser/telegram-stories.js post <jpg> [caption]
 *   node scripts/engagement-browser/telegram-stories.js can
 *   require('./telegram-stories').postStory({ file, caption })
 */
const path = require('path');
const os = require('os');
const fs = require('fs');

const STATE = path.join(os.homedir(), 'Library/Application Support/QALab/engagement-browser');
const PROFILE = path.join(STATE, 'profiles', 'telegram');
const LOCK = path.join(STATE, 'locks', 'telegram');
const CHANNEL = process.env.TELEGRAM_STORY_CHANNEL || 'qalab_live';
const PER_DAY = Number(process.env.TELEGRAM_STORIES_PER_DAY || 4);

function lock() {
	try {
		fs.mkdirSync(LOCK);
		fs.writeFileSync(path.join(LOCK, 'pid'), String(process.pid));
		return true;
	} catch (error) {
		return false;
	}
}

function unlock() {
	try {
		fs.rmSync(LOCK, { recursive: true, force: true });
	} catch (error) {
		/* ignore */
	}
}

function playwright() {
	for (const name of ['playwright-core', 'playwright']) {
		try {
			return require(name);
		} catch (error) {
			/* next */
		}
	}
	throw new Error('Playwright is not installed; run: node scripts/engagement-browser/agent.js install');
}

async function withWebK(fn) {
	if (!fs.existsSync(PROFILE)) throw new Error('No Telegram engagement profile at ' + PROFILE);
	if (!lock()) throw new Error('Telegram engagement profile is busy; try again.');
	const ctx = await playwright().chromium.launchPersistentContext(PROFILE, {
		headless: false,
		channel: 'chrome',
		ignoreDefaultArgs: ['--enable-automation'],
		args: ['--disable-blink-features=AutomationControlled', '--window-size=1280,900'],
		locale: 'en-US',
		timezoneId: 'America/Bogota',
	});
	try {
		const page = ctx.pages()[0] || (await ctx.newPage());
		await page.goto('https://web.telegram.org/k/', { waitUntil: 'domcontentloaded', timeout: 60000 });
		await page.waitForTimeout(8000);
		const signed = await page.evaluate(() => {
			try {
				return String(JSON.parse(localStorage.getItem('user_auth') || '{}').id || '');
			} catch (error) {
				return '';
			}
		});
		if (!signed) throw new Error('Telegram WebK is not signed in on the engagement profile.');
		return await fn(page);
	} finally {
		await ctx.close().catch(() => {});
		unlock();
	}
}

async function canSend(page, channel = CHANNEL) {
	return page.evaluate(async (ch) => {
		const api = window.rootScope.managers.apiManager;
		const chat = await window.rootScope.managers.appUsersManager.resolveUsername(ch);
		const peer = { _: 'inputPeerChannel', channel_id: chat.id, access_hash: chat.access_hash };
		let remains = 0;
		let error = '';
		try {
			const can = await api.invokeApi('stories.canSendStory', { peer });
			remains = can.count_remains;
		} catch (err) {
			error = String((err && (err.errorMessage || err.type || err.message)) || err).slice(0, 200);
			remains = 0;
		}
		return {
			channel: ch,
			peerId: chat.id,
			level: chat.level || 0,
			remains,
			premium: !!window.rootScope.premium,
			error: error || undefined,
			storiesMaxId: chat.stories_max_id || null,
		};
	}, channel);
}

async function sendStoryOnPage(page, { fileBytes, fileName, caption, channel = CHANNEL }) {
	return page.evaluate(
		async ({ b64, name, caption: cap, channel: ch }) => {
			const api = window.rootScope.managers.apiManager;
			const binary = atob(b64);
			const u8 = new Uint8Array(binary.length);
			for (let i = 0; i < binary.length; i++) u8[i] = binary.charCodeAt(i);

			const chat = await window.rootScope.managers.appUsersManager.resolveUsername(ch);
			const peer = { _: 'inputPeerChannel', channel_id: chat.id, access_hash: chat.access_hash };
			const can = await api.invokeApi('stories.canSendStory', { peer });
			if (!can || !(can.count_remains > 0)) {
				throw new Error('No story slots left today (count_remains=' + (can && can.count_remains) + ').');
			}

			const partSize = 512 * 1024;
			const id = String(
				BigInt(
					'0x' +
						Array.from(crypto.getRandomValues(new Uint8Array(8)))
							.map((b) => b.toString(16).padStart(2, '0'))
							.join('')
				) -
					2n ** 63n
			);
			const parts = Math.ceil(u8.length / partSize);
			for (let i = 0; i < parts; i++) {
				const part = u8.slice(i * partSize, (i + 1) * partSize);
				await api.invokeApi('upload.saveFilePart', { file_id: id, file_part: i, bytes: part });
			}
			const media = {
				_: 'inputMediaUploadedPhoto',
				file: { _: 'inputFile', id, parts, name, md5_checksum: '' },
			};
			const random_id = String(
				BigInt(
					'0x' +
						Array.from(crypto.getRandomValues(new Uint8Array(8)))
							.map((b) => b.toString(16).padStart(2, '0'))
							.join('')
				) -
					2n ** 63n
			);
			const sent = await api.invokeApi('stories.sendStory', {
				peer,
				media,
				privacy_rules: [{ _: 'inputPrivacyValueAllowAll' }],
				random_id,
				period: 86400,
				caption: cap || '',
			});
			const storyUpdate = (sent.updates || []).find((u) => u._ === 'updateStoryID');
			return {
				ok: true,
				storyId: storyUpdate ? storyUpdate.id : null,
				remainsBefore: can.count_remains,
				channel: ch,
				title: chat.title,
			};
		},
		{ b64: Buffer.from(fileBytes).toString('base64'), name: fileName, caption: caption || '', channel }
	);
}

async function postStory({ file, caption, channel } = {}) {
	if (!file || !fs.existsSync(file)) throw new Error('Story image missing: ' + file);
	const fileBytes = fs.readFileSync(file);
	const fileName = path.basename(file);
	return withWebK((page) => sendStoryOnPage(page, { fileBytes, fileName, caption, channel }));
}

async function remains(channel) {
	return withWebK((page) => canSend(page, channel));
}

async function main() {
	const cmd = process.argv[2] || 'can';
	if (cmd === 'can') {
		console.log(JSON.stringify(await remains(), null, 2));
		return;
	}
	if (cmd === 'post') {
		const file = process.argv[3];
		const caption = process.argv[4] || 'QA-lab Live Reports';
		const out = await postStory({ file, caption });
		console.log(JSON.stringify(out, null, 2));
		return;
	}
	throw new Error('Usage: telegram-stories.js can | post <jpg> [caption]');
}

if (require.main === module) {
	main().catch((error) => {
		console.error(error);
		process.exit(1);
	});
}

module.exports = { postStory, remains, PER_DAY, CHANNEL, PROFILE };
