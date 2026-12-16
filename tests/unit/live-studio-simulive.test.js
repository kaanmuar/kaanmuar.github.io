const test = require('node:test');
const assert = require('node:assert');
const studio = require('../../scripts/live-studio/studio');
const simulive = require('../../scripts/live-studio/simulive');
const youtubeLive = require('../../scripts/live-studio/youtube-live');

test('simulive argv parsing', () => {
	const o = simulive.parseArgs([
		'--file',
		'a.mp4',
		'--title',
		'Simulive: x (pre-recorded)',
		'--dest',
		'youtube,telegram',
		'--dry-run',
	]);
	assert.strictEqual(o.file, 'a.mp4');
	assert.deepStrictEqual(o.dest, ['youtube', 'telegram']);
	assert.strictEqual(o.dryRun, true);
	assert.throws(() => simulive.parseArgs(['--file']), /--file/);
});

test('honest YouTube titles disclose pre-recorded simulive', () => {
	assert.match(youtubeLive.ensureHonestTitle('Simulive: hotels (pre-recorded)'), /pre-recorded/i);
	assert.throws(() => youtubeLive.ensureHonestTitle('QA topic'), /pre-recorded|simulive/i);
	const padded = youtubeLive.ensureHonestTitle('QA topic', { allowSuffix: true });
	assert.match(padded, /pre-recorded simulive\)$/);
	assert.throws(() => youtubeLive.ensureHonestTitle(''), /--title/);
});

test('duration soft warn for 10–15 minute band', () => {
	assert.strictEqual(simulive.durationWarn(720), null);
	assert.match(simulive.durationWarn(120), /outside the 10–15 minute/);
	assert.match(simulive.durationWarn(1200), /outside the 10–15 minute/);
});

test('MediaMTX mode uses local ingest URL', () => {
	const t = simulive.resolveRtmpTargets(['youtube'], { MEDIAMTX: '1' }, null, false);
	assert.deepStrictEqual(t, [{ name: 'mediamtx', url: simulive.MEDIAMTX_DEFAULT_INGEST }]);
});

test('RTMP assembly reuses studio.rtmpTargets and builds ffmpeg -re FLV', () => {
	const env = {
		TELEGRAM_RTMP_URL: 'rtmp://tg.example/live/',
		TELEGRAM_RTMP_KEY: 'sec',
		YOUTUBE_RTMP_URL: 'rtmp://a.rtmp.youtube.com/live2',
		YOUTUBE_RTMP_KEY: 'yt-key',
	};
	const targets = simulive.resolveRtmpTargets(['telegram', 'youtube'], env, null, false);
	assert.deepStrictEqual(targets, studio.rtmpTargets(['telegram', 'youtube'], env));
	const args = simulive.buildFfmpegArgs('/tmp/fake.mp4', targets, 30, '', { allowMissingFile: true });
	assert.ok(args.includes('-re'));
	assert.ok(args.includes('-i'));
	assert.ok(args.includes('/tmp/fake.mp4'));
	assert.ok(args.includes('tee'));
	assert.match(args.join(' '), /flv:onfail=ignore/);
	assert.deepStrictEqual(args.slice(args.indexOf('-g'), args.indexOf('-g') + 2), ['-g', '60']);
});

test('dry-run RTMP placeholders when secrets missing', () => {
	const targets = simulive.resolveRtmpTargets(['youtube', 'telegram'], {}, null, true);
	assert.strictEqual(targets.length, 2);
	assert.match(targets[0].url, /^rtmp:\/\//);
});
