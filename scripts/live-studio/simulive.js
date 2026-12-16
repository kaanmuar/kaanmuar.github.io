#!/usr/bin/env node
/* File-based simulive: ffmpeg -re pushes an MP4 to RTMP (YouTube, Telegram, LinkedIn) (#5334).
     node scripts/live-studio/simulive.js --file media/live-studio/recordings/topic.mp4 \
       --title "Simulive: topic (pre-recorded)" --desc "…" --dest youtube,telegram --dry-run
     MEDIAMTX=1 pushes to local ingest (default rtmp://127.0.0.1:1935/live) instead of platform keys.

   Reuses studio.rtmpTargets and encode params aligned with studio.outputArgs (no browser show). */

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const studio = require('./studio');
const youtubeLive = require('./youtube-live');

const FFMPEG = fs.existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg';
const FFPROBE = FFMPEG.replace(/ffmpeg$/, 'ffprobe');
const DEFAULT_FPS = 30;
const DURATION_SOFT_MIN = 600;
const DURATION_SOFT_MAX = 900;
const MEDIAMTX_DEFAULT_INGEST = 'rtmp://127.0.0.1:1935/live';

const say = (...parts) => console.log('[simulive]', ...parts);

function teeEscape(url) {
	return url.replace(/([\\|[\]])/g, '\\$1');
}

function parseArgs(argv) {
	const opts = {
		file: '',
		title: '',
		desc: '',
		dest: [],
		dryRun: false,
		durationCheck: true,
		record: '',
		fps: DEFAULT_FPS,
		help: false,
		privacy: 'unlisted',
		allowSuffix: false,
	};
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '--help' || arg === '-h') {
			opts.help = true;
			continue;
		}
		if (!arg.startsWith('--')) continue;
		const key = arg.slice(2);
		if (key === 'dry-run') {
			opts.dryRun = true;
			continue;
		}
		if (key === 'duration-check') {
			opts.durationCheck = true;
			continue;
		}
		if (key === 'no-duration-check') {
			opts.durationCheck = false;
			continue;
		}
		if (key === 'allow-suffix') {
			opts.allowSuffix = true;
			continue;
		}
		const val = argv[i + 1];
		if (val == null || val.startsWith('--')) throw new Error('Missing value for --' + key);
		i++;
		if (key === 'file') opts.file = val;
		else if (key === 'title') opts.title = val;
		else if (key === 'desc' || key === 'description') opts.desc = val;
		else if (key === 'dest')
			opts.dest = String(val)
				.split(',')
				.map((s) => s.trim().toLowerCase())
				.filter(Boolean);
		else if (key === 'record') opts.record = val;
		else if (key === 'fps') opts.fps = Number(val) || DEFAULT_FPS;
		else if (key === 'privacy') opts.privacy = val;
		else throw new Error('Unknown flag: --' + key);
	}
	return opts;
}

function usage() {
	return `Usage:
  node scripts/live-studio/simulive.js --file <mp4> --title "<honest title>" [--desc "..."] \\
    [--dest youtube,telegram,linkedin] [--dry-run] [--no-duration-check] [--record <out.mp4>] [--fps 30]

Honest titles MUST include "pre-recorded" or "simulive" (fail closed before RTMP).
Use --allow-suffix only for local dry-runs to auto-append the disclosure.
Duration 600–900s (10–15m): soft warning with --duration-check (default).

Env (per dest, via studio.rtmpTargets): <NAME>_RTMP_URL + <NAME>_RTMP_KEY
  e.g. TELEGRAM_RTMP_URL, TELEGRAM_RTMP_KEY; LINKEDIN_RTMP_*; YOUTUBE_RTMP_* or YouTube OAuth:
  YOUTUBE_OAUTH_CLIENT_ID, YOUTUBE_OAUTH_CLIENT_SECRET, YOUTUBE_OAUTH_REFRESH_TOKEN

MEDIAMTX=1 → push to MEDIAMTX_INGEST_URL or ${MEDIAMTX_DEFAULT_INGEST}
`;
}

function probeDurationSeconds(file) {
	const r = spawnSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], {
		encoding: 'utf8',
	});
	if (r.status !== 0) throw new Error('ffprobe failed for ' + file + ': ' + (r.stderr || r.stdout));
	const sec = parseFloat(String(r.stdout).trim(), 10);
	if (!Number.isFinite(sec)) throw new Error('Could not read duration for ' + file);
	return sec;
}

function durationWarn(sec) {
	if (sec < DURATION_SOFT_MIN || sec > DURATION_SOFT_MAX) {
		return (
			'Duration ' +
			Math.round(sec) +
			's is outside the 10–15 minute simulive band (' +
			DURATION_SOFT_MIN +
			'–' +
			DURATION_SOFT_MAX +
			's); continuing.'
		);
	}
	return null;
}

/** RTMP targets for simulive: MediaMTX ingest OR named platforms (+ optional youtube API provisioning). */
function splitRtmpUrl(full) {
	const u = String(full).replace(/\/+$/, '');
	const slash = u.lastIndexOf('/');
	if (slash < 0) throw new Error('Invalid RTMP URL: ' + full);
	return { url: u.slice(0, slash), key: u.slice(slash + 1) };
}

function resolveRtmpTargets(destNames, env, youtubeRtmp, dryRun = false) {
	if (String(env.MEDIAMTX || '') === '1') {
		const ingest = env.MEDIAMTX_INGEST_URL || MEDIAMTX_DEFAULT_INGEST;
		const url = ingest.replace(/\/+$/, '');
		return [{ name: 'mediamtx', url }];
	}
	const names = destNames.filter(Boolean);
	if (!names.length) throw new Error('Set --dest youtube,telegram,linkedin (or MEDIAMTX=1)');
	const extraEnv = { ...env };
	if (youtubeRtmp && names.includes('youtube')) {
		extraEnv.YOUTUBE_RTMP_URL = youtubeRtmp.url;
		extraEnv.YOUTUBE_RTMP_KEY = youtubeRtmp.key;
	}
	if (dryRun) {
		return names.map((name) => {
			try {
				return studio.rtmpTargets([name], extraEnv)[0];
			} catch {
				const key = name.toUpperCase();
				const base = extraEnv[key + '_RTMP_URL'] || 'rtmp://dry-run.example/' + name;
				const secret = extraEnv[key + '_RTMP_KEY'] || 'stream-key';
				return { name, url: String(base).replace(/\/+$/, '') + '/' + String(secret).replace(/^\/+/, '') };
			}
		});
	}
	return studio.rtmpTargets(names, extraEnv);
}

/**
 * ffmpeg argv: read file in real time, encode once, push FLV to each target (optional local mp4 via --record).
 */
function buildFfmpegArgs(file, targets, fps, recordFile, opts = {}) {
	if (!opts.allowMissingFile && !fs.existsSync(file)) throw new Error('Missing file: ' + file);
	const input = ['-hide_banner', '-loglevel', 'warning', '-re', '-i', file];
	const gop = String(fps * 2);
	const video = [
		'-c:v',
		'libx264',
		'-preset',
		'veryfast',
		'-profile:v',
		'high',
		'-pix_fmt',
		'yuv420p',
		'-r',
		String(fps),
		'-g',
		gop,
		'-keyint_min',
		gop,
		'-sc_threshold',
		'0',
	];
	const rate = ['-b:v', '6000k', '-maxrate', '6000k', '-bufsize', '12000k', '-tune', 'zerolatency'];
	const audio = ['-c:a', 'aac', '-b:a', '160k', '-ar', '44100'];

	if (!targets.length) throw new Error('No RTMP targets');

	if (targets.length === 1 && !recordFile) {
		return input.concat(video, rate, audio, ['-f', 'flv', targets[0].url]);
	}

	const teeParts = [];
	if (recordFile) teeParts.push('[f=mp4:movflags=+faststart]' + teeEscape(recordFile));
	for (const t of targets) teeParts.push('[f=flv:onfail=ignore]' + teeEscape(t.url));
	return input.concat(video, rate, audio, ['-flags', '+global_header', '-f', 'tee', teeParts.join('|')]);
}

async function runSimulive(opts, env = process.env) {
	const title = youtubeLive.ensureHonestTitle(opts.title, { allowSuffix: Boolean(opts.allowSuffix) });
	const file = path.resolve(opts.file);
	let warn = null;

	if (opts.durationCheck && file && fs.existsSync(file)) {
		const sec = probeDurationSeconds(file);
		warn = durationWarn(sec);
		if (warn) say('warn:', warn);
	}

	let youtubePlan = null;
	let youtubeRtmp = null;
	if (opts.dest.includes('youtube')) {
		youtubePlan = await youtubeLive.prepareYoutubeLive({
			title,
			description: opts.desc,
			privacy: opts.privacy,
			dryRun: opts.dryRun,
			allowSuffix: Boolean(opts.allowSuffix),
			env,
		});
		if (youtubePlan && youtubePlan.rtmp) {
			const r = youtubePlan.rtmp;
			youtubeRtmp = r.url && r.key ? { url: r.url, key: r.key } : r.full ? splitRtmpUrl(r.full) : null;
		}
	}

	const targets = resolveRtmpTargets(opts.dest, env, youtubeRtmp, opts.dryRun);
	const ffmpegArgs = buildFfmpegArgs(file, targets, opts.fps, opts.record || '', {
		allowMissingFile: opts.dryRun,
	});

	const plan = {
		title,
		description: youtubeLive.honestDescription(opts.desc),
		file,
		targets: targets.map((t) => ({ name: t.name, url: t.url.replace(/\/[^/]+$/, '/***') })),
		ffmpeg: [FFMPEG, ...ffmpegArgs],
		youtube: youtubePlan,
		dryRun: opts.dryRun,
		durationWarning: warn,
	};

	if (opts.dryRun) return plan;

	say('pushing', file, '→', targets.map((t) => t.name).join(', '));
	return new Promise((resolve, reject) => {
		const child = spawn(FFMPEG, ffmpegArgs, { stdio: 'inherit' });
		child.on('error', reject);
		child.on('close', (code) => {
			if (code === 0) resolve(plan);
			else reject(new Error('ffmpeg exited ' + code));
		});
	});
}

async function main() {
	const opts = parseArgs(process.argv.slice(2));
	if (opts.help) {
		console.log(usage());
		process.exit(0);
	}
	if (!opts.file) {
		console.error(usage());
		process.exit(1);
	}
	if (!opts.dest.length && String(process.env.MEDIAMTX || '') !== '1') {
		opts.dest = ['youtube', 'telegram'];
	}
	const plan = await runSimulive(opts, process.env);
	if (opts.dryRun) {
		console.log(JSON.stringify(plan, null, 2));
	}
}

if (require.main === module) {
	main().catch((err) => {
		console.error('[simulive]', err.message || err);
		process.exit(1);
	});
}

module.exports = {
	parseArgs,
	probeDurationSeconds,
	durationWarn,
	resolveRtmpTargets,
	buildFfmpegArgs,
	runSimulive,
	MEDIAMTX_DEFAULT_INGEST,
	DURATION_SOFT_MIN,
	DURATION_SOFT_MAX,
};
