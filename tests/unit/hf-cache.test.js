'use strict';
// #4807: HF hub cache scan/prune — temp dirs only; never touch the real ~/.cache/huggingface.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
	DEFAULT_KEEP,
	resolveHubCache,
	dirBytes,
	listRepos,
	matchesKeep,
	formatBytes,
	scan,
	planPrune,
	prune,
	parseArgs,
	adviceText,
} = require('../../scripts/hf-cache.js');

function mkHub() {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-cache-'));
	const hub = path.join(root, 'hub');
	fs.mkdirSync(hub);
	return { root, hub };
}

function writeRepo(hub, name, bytes) {
	const dir = path.join(hub, name);
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, 'weights.bin'), Buffer.alloc(bytes, 1));
	return dir;
}

test('DEFAULT_KEEP covers turbo whisper + Kokoro + Silero', () => {
	assert.ok(DEFAULT_KEEP.some((p) => /turbo/i.test(p)));
	assert.ok(DEFAULT_KEEP.some((p) => /kokoro/i.test(p)));
	assert.ok(DEFAULT_KEEP.some((p) => /silero/i.test(p)));
});

test('resolveHubCache respects HF_HUB_CACHE then HF_HOME', () => {
	const prevHub = process.env.HF_HUB_CACHE;
	const prevHome = process.env.HF_HOME;
	try {
		delete process.env.HF_HUB_CACHE;
		delete process.env.HF_HOME;
		assert.ok(resolveHubCache().endsWith(path.join('.cache', 'huggingface', 'hub')));
		process.env.HF_HOME = '/tmp/hf-home-test';
		assert.equal(resolveHubCache(), path.resolve('/tmp/hf-home-test/hub'));
		process.env.HF_HUB_CACHE = '/tmp/hf-hub-direct';
		assert.equal(resolveHubCache(), path.resolve('/tmp/hf-hub-direct'));
		assert.equal(resolveHubCache({ cache: '/tmp/explicit' }), path.resolve('/tmp/explicit'));
	} finally {
		if (prevHub == null) delete process.env.HF_HUB_CACHE;
		else process.env.HF_HUB_CACHE = prevHub;
		if (prevHome == null) delete process.env.HF_HOME;
		else process.env.HF_HOME = prevHome;
	}
});

test('scan lists repos by size', () => {
	const { root, hub } = mkHub();
	try {
		writeRepo(hub, 'models--openai--whisper-large-v3-turbo', 400);
		writeRepo(hub, 'models--other--junk', 100);
		const report = scan({ cache: hub });
		assert.equal(report.hub, hub);
		assert.equal(report.repoCount, 2);
		assert.equal(report.bytes, 500);
		assert.equal(report.repos[0].name, 'models--openai--whisper-large-v3-turbo');
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('planPrune keeps DEFAULT_KEEP matches and drops the rest', () => {
	const repos = [
		{ name: 'models--openai--whisper-large-v3-turbo', bytes: 1000, path: '/a' },
		{ name: 'models--mlx-community--Kokoro-82M-bf16', bytes: 800, path: '/b' },
		{ name: 'models--research--xtts-v2', bytes: 500, path: '/c' },
	];
	const plan = planPrune(repos);
	assert.deepEqual(
		plan.remove.map((r) => r.name),
		['models--research--xtts-v2']
	);
	assert.ok(plan.keepRepos.some((r) => /Kokoro/i.test(r.name)));
	assert.equal(plan.bytesAfter, 1800);
});

test('planPrune with maxBytes drops largest non-keep first', () => {
	const repos = [
		{ name: 'models--keep--whisper-large-v3-turbo', bytes: 100, path: '/a' },
		{ name: 'models--a--big', bytes: 500, path: '/b' },
		{ name: 'models--b--mid', bytes: 200, path: '/c' },
	];
	const plan = planPrune(repos, { maxBytes: 350 });
	assert.deepEqual(
		plan.remove.map((r) => r.name),
		['models--a--big']
	);
	assert.equal(plan.bytesAfter, 300);
	assert.equal(plan.overCap, false);
});

test('prune requires --yes and dry-run deletes nothing', () => {
	const { root, hub } = mkHub();
	try {
		writeRepo(hub, 'models--openai--whisper-large-v3-turbo', 50);
		writeRepo(hub, 'models--junk--weights', 80);
		assert.throws(
			() => prune({ cache: hub }),
			(err) => err.code === 'CONFIRM'
		);
		const dry = prune({ cache: hub, dryRun: true });
		assert.equal(dry.removed.length, 1);
		assert.equal(dry.removed[0].name, 'models--junk--weights');
		assert.ok(fs.existsSync(path.join(hub, 'models--junk--weights')));
		const done = prune({ cache: hub, yes: true });
		assert.equal(done.removed.length, 1);
		assert.ok(!fs.existsSync(path.join(hub, 'models--junk--weights')));
		assert.ok(fs.existsSync(path.join(hub, 'models--openai--whisper-large-v3-turbo')));
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('matchesKeep and formatBytes helpers', () => {
	assert.equal(matchesKeep('models--X--Kokoro-82M', ['kokoro']), true);
	assert.equal(matchesKeep('models--X--other', ['kokoro']), false);
	assert.match(formatBytes(1536), /KiB/);
	assert.equal(dirBytes('/no/such/path'), 0);
	assert.deepEqual(listRepos('/no/such/path'), []);
});

test('parseArgs and adviceText', () => {
	const a = parseArgs(['prune', '--dry-run', '--yes', '--keep', 'foo', '--max-bytes', '100']);
	assert.equal(a.command, 'prune');
	assert.equal(a.dryRun, true);
	assert.equal(a.yes, true);
	assert.deepEqual(a.keep, ['foo']);
	assert.equal(a.maxBytes, 100);
	assert.match(adviceText(), /large-v3-turbo/);
	assert.match(adviceText(), /Kokoro/);
});
