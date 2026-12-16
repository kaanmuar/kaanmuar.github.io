#!/usr/bin/env node
/* MediaMTX fan-out helper (#5334): build ffmpeg tee from env RTMP targets.
     node scripts/live-studio/mediamtx-fanout.js print-run-on-ready
     node scripts/live-studio/mediamtx-fanout.js env-check */

const studio = require('./studio');

const PLATFORMS = ['youtube', 'telegram', 'linkedin'];

function platformUrls(env = process.env) {
	const out = [];
	for (const name of PLATFORMS) {
		try {
			out.push(studio.rtmpTargets([name], env)[0]);
		} catch {
			/* not configured */
		}
	}
	return out;
}

function teeEscape(url) {
	return url.replace(/([\\|[\]])/g, '\\$1');
}

function runOnReadyCommand(env = process.env) {
	const targets = platformUrls(env);
	if (!targets.length) {
		return '# No RTMP targets configured. Set YOUTUBE_RTMP_URL+KEY, TELEGRAM_RTMP_*, LINKEDIN_RTMP_*';
	}
	const tee = targets.map((t) => '[f=flv:onfail=ignore]' + teeEscape(t.url)).join('|');
	const names = targets.map((t) => t.name).join(', ');
	return (
		'# Fan-out to: ' +
		names +
		'\n' +
		"runOnReady: sh -c 'ffmpeg -hide_banner -loglevel warning -i rtmp://127.0.0.1:1935/live/$MTX_PATH " +
		'-c copy -f tee "' +
		tee +
		'"\''
	);
}

function main() {
	const cmd = process.argv[2] || 'print-run-on-ready';
	if (cmd === 'env-check') {
		const t = platformUrls(process.env);
		console.log(t.length ? t.map((x) => x.name + ': ok').join('\n') : 'none');
		process.exit(t.length ? 0 : 1);
	}
	if (cmd === 'print-run-on-ready') {
		console.log(runOnReadyCommand(process.env));
		return;
	}
	console.error('Usage: mediamtx-fanout.js print-run-on-ready | env-check');
	process.exit(1);
}

if (require.main === module) main();

module.exports = { platformUrls, runOnReadyCommand, PLATFORMS };
