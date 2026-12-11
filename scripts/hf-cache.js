#!/usr/bin/env node
'use strict';
/*
 * Hugging Face hub cache hygiene (#4807).
 * Clean-room helper for the Mac's small SSD (prior blow-up ~61 GB under ~/.cache/huggingface).
 * Does not call the Hub network, does not vendor weights, and never touches paths outside the
 * resolved HF cache root (HF_HUB_CACHE → HF_HOME/hub → ~/.cache/huggingface/hub).
 *
 *   node scripts/hf-cache.js scan [--cache DIR]
 *   node scripts/hf-cache.js prune [--cache DIR] [--keep PATTERN ...] [--max-bytes N] [--dry-run] [--yes]
 *   node scripts/hf-cache.js advice
 *
 * Keep patterns match hub folder names like models--openai--whisper-large-v3-turbo (substring, case-insensitive).
 * Default keep list covers the stack we actually use: whisper large-v3-turbo + Kokoro. MeloTTS is not kept by
 * default (Kokoro covers EN + ES/FR/IT/PT). prune refuses to delete without --yes (or --dry-run).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

/** Hub folders we expect to keep for tips-studio / VoiceStudio (#4807). */
const DEFAULT_KEEP = Object.freeze(['whisper-large-v3-turbo', 'large-v3-turbo', 'kokoro', 'silero']);

function fail(code, message) {
	const err = new Error(message);
	err.code = code;
	throw err;
}

/** Resolve the hub cache directory (snapshots live under hub/models--*). */
function resolveHubCache(opts = {}) {
	if (opts.cache) return path.resolve(opts.cache);
	if (process.env.HF_HUB_CACHE) return path.resolve(process.env.HF_HUB_CACHE);
	if (process.env.HF_HOME) return path.resolve(process.env.HF_HOME, 'hub');
	return path.join(os.homedir(), '.cache', 'huggingface', 'hub');
}

function dirBytes(root) {
	let total = 0;
	if (!fs.existsSync(root)) return 0;
	const stack = [root];
	while (stack.length) {
		const cur = stack.pop();
		let entries;
		try {
			entries = fs.readdirSync(cur, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const ent of entries) {
			const p = path.join(cur, ent.name);
			if (ent.isDirectory()) stack.push(p);
			else if (ent.isFile() || ent.isSymbolicLink()) {
				try {
					total += fs.lstatSync(p).size;
				} catch {
					/* skip */
				}
			}
		}
	}
	return total;
}

/** List top-level hub repo folders (models--org--name, datasets--, …). */
function listRepos(hubRoot) {
	if (!fs.existsSync(hubRoot)) return [];
	return fs
		.readdirSync(hubRoot, { withFileTypes: true })
		.filter((e) => e.isDirectory() && !e.name.startsWith('.'))
		.map((e) => {
			const dir = path.join(hubRoot, e.name);
			return {
				name: e.name,
				path: dir,
				bytes: dirBytes(dir),
			};
		})
		.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
}

function matchesKeep(name, patterns) {
	const hay = String(name || '').toLowerCase();
	return patterns.some((p) => hay.includes(String(p).toLowerCase()));
}

function formatBytes(n) {
	const v = Number(n) || 0;
	if (v < 1024) return v + ' B';
	if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KiB';
	if (v < 1024 * 1024 * 1024) return (v / (1024 * 1024)).toFixed(1) + ' MiB';
	return (v / (1024 * 1024 * 1024)).toFixed(2) + ' GiB';
}

function scan(opts = {}) {
	const hub = resolveHubCache(opts);
	const repos = listRepos(hub);
	const bytes = repos.reduce((s, r) => s + r.bytes, 0);
	return {
		hub,
		exists: fs.existsSync(hub),
		repos,
		bytes,
		bytesLabel: formatBytes(bytes),
		repoCount: repos.length,
	};
}

/**
 * Decide which repos to remove. Prefer dropping non-keep largest first until under maxBytes.
 * With no maxBytes, drop every repo that does not match keep patterns.
 */
function planPrune(repos, opts = {}) {
	const keep = (opts.keep && opts.keep.length ? opts.keep : DEFAULT_KEEP).map(String);
	const maxBytes = opts.maxBytes != null ? Number(opts.maxBytes) : null;
	if (maxBytes != null && !(maxBytes > 0)) fail('USAGE', 'maxBytes must be > 0');

	const kept = [];
	const candidates = [];
	for (const r of repos) {
		if (matchesKeep(r.name, keep)) kept.push(r);
		else candidates.push(r);
	}

	let remove = [];
	if (maxBytes == null) {
		remove = candidates.slice();
	} else {
		let total = repos.reduce((s, r) => s + r.bytes, 0);
		const order = candidates.slice().sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
		remove = [];
		for (const r of order) {
			if (total <= maxBytes) break;
			remove.push(r);
			total -= r.bytes;
		}
		// Never drop a keep-list repo even when still over maxBytes — report overflow instead.
	}

	const removeSet = new Set(remove.map((r) => r.name));
	const stay = repos.filter((r) => !removeSet.has(r.name));
	const bytesAfter = stay.reduce((s, r) => s + r.bytes, 0);
	const bytesBefore = repos.reduce((s, r) => s + r.bytes, 0);
	return {
		keep,
		maxBytes,
		remove,
		keepRepos: kept,
		bytesBefore,
		bytesAfter,
		overCap: maxBytes != null && bytesAfter > maxBytes,
	};
}

function rmTree(dir) {
	fs.rmSync(dir, { recursive: true, force: true });
}

function prune(opts = {}) {
	const report = scan(opts);
	const plan = planPrune(report.repos, opts);
	const dryRun = !!opts.dryRun;
	if (!dryRun && plan.remove.length && !opts.yes) {
		fail('CONFIRM', 'refusing to delete ' + plan.remove.length + ' hub folder(s) without --yes (or pass --dry-run)');
	}
	if (!dryRun) {
		for (const r of plan.remove) rmTree(r.path);
	}
	return {
		hub: report.hub,
		dryRun,
		removed: plan.remove.map((r) => ({ name: r.name, bytes: r.bytes })),
		kept: plan.keepRepos.map((r) => r.name),
		keepPatterns: plan.keep,
		bytesBefore: plan.bytesBefore,
		bytesAfter: dryRun ? plan.bytesAfter : scan(opts).bytes,
		overCap: plan.overCap,
		bytesBeforeLabel: formatBytes(plan.bytesBefore),
		bytesAfterLabel: formatBytes(dryRun ? plan.bytesAfter : scan(opts).bytes),
	};
}

function adviceText() {
	return [
		'Hugging Face cache hygiene (#4807)',
		'',
		'Resolve order: HF_HUB_CACHE → $HF_HOME/hub → ~/.cache/huggingface/hub',
		'Pin downloads: hf_hub_download(..., revision="<commit>") — never unpinned main.',
		'Narrow pulls: allow_patterns=["*.safetensors","*.json","*.txt"] (skip .bin/.onnx/.msgpack dupes).',
		'Default ASR: faster-whisper large-v3-turbo + Silero vad_filter (scripts/whisperx-align.js).',
		'Default Mac TTS: mlx-community/Kokoro-82M-bf16 (commercial-ok). MeloTTS is optional/redundant.',
		'Skip product deps: HF Spaces, Serverless Inference, ZeroGPU iframes.',
		'Monthly: node scripts/hf-cache.js scan && node scripts/hf-cache.js prune --dry-run',
		'Then: node scripts/hf-cache.js prune --yes   (keeps ' + DEFAULT_KEEP.join(', ') + ')',
	].join('\n');
}

function parseArgs(argv) {
	const args = argv.slice();
	const out = {
		command: null,
		cache: undefined,
		keep: [],
		maxBytes: undefined,
		dryRun: false,
		yes: false,
		help: false,
		json: false,
	};
	while (args.length) {
		const a = args.shift();
		if (a === '--help' || a === '-h') out.help = true;
		else if (a === '--cache') out.cache = args.shift();
		else if (a === '--keep') out.keep.push(args.shift());
		else if (a === '--max-bytes') out.maxBytes = Number(args.shift());
		else if (a === '--dry-run') out.dryRun = true;
		else if (a === '--yes' || a === '-y') out.yes = true;
		else if (a === '--json') out.json = true;
		else if (a === 'scan' || a === 'prune' || a === 'advice') out.command = a;
		else if (a.startsWith('-')) fail('USAGE', 'unknown flag: ' + a);
		else fail('USAGE', 'unexpected argument: ' + a);
	}
	return out;
}

function helpText() {
	return [
		'Usage:',
		'  node scripts/hf-cache.js scan [--cache DIR] [--json]',
		'  node scripts/hf-cache.js prune [--cache DIR] [--keep PATTERN ...] [--max-bytes N] [--dry-run] [--yes]',
		'  node scripts/hf-cache.js advice',
		'',
		'Default keep patterns: ' + DEFAULT_KEEP.join(', '),
		'prune deletes non-keep hub folders; requires --yes unless --dry-run.',
	].join('\n');
}

function main(argv) {
	let opts;
	try {
		opts = parseArgs(argv.slice(2));
	} catch (err) {
		console.error(err.message || err);
		return 2;
	}
	if (opts.help || !opts.command) {
		const msg = helpText();
		if (opts.help) {
			console.log(msg);
			return 0;
		}
		console.error(msg);
		return 2;
	}
	try {
		if (opts.command === 'advice') {
			console.log(adviceText());
			return 0;
		}
		if (opts.command === 'scan') {
			const report = scan(opts);
			if (opts.json) {
				console.log(JSON.stringify(report, null, 2));
			} else {
				console.log(report.hub + (report.exists ? '' : ' (missing)'));
				console.log(report.repoCount + ' repo folder(s), ' + report.bytesLabel);
				for (const r of report.repos.slice(0, 40)) {
					console.log('  ' + formatBytes(r.bytes).padStart(10) + '  ' + r.name);
				}
				if (report.repos.length > 40) console.log('  … +' + (report.repos.length - 40) + ' more');
			}
			return 0;
		}
		const result = prune(opts);
		if (opts.json) {
			console.log(JSON.stringify(result, null, 2));
		} else {
			console.log(
				(result.dryRun ? 'dry-run: would remove ' : 'removed ') +
					result.removed.length +
					' folder(s); ' +
					result.bytesBeforeLabel +
					' → ' +
					result.bytesAfterLabel
			);
			for (const r of result.removed) console.log('  - ' + r.name + ' (' + formatBytes(r.bytes) + ')');
			if (result.overCap) {
				console.error('warning: still over --max-bytes; keep-list repos were not deleted');
			}
		}
		return result.overCap ? 1 : 0;
	} catch (err) {
		console.error(err.message || err);
		if (err.code === 'USAGE' || err.code === 'CONFIRM') return 2;
		return 1;
	}
}

if (require.main === module) {
	process.exit(main(process.argv));
}

module.exports = {
	DEFAULT_KEEP,
	resolveHubCache,
	dirBytes,
	listRepos,
	matchesKeep,
	formatBytes,
	scan,
	planPrune,
	prune,
	adviceText,
	parseArgs,
	main,
};
