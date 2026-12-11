#!/usr/bin/env node
/* The GitHub Pages artifact: the committed files the live site serves, and nothing else.

     node scripts/build-pages.js            # copy the allowlist into _site/
     node scripts/build-pages.js dist       # same, into dist/

   Tracked files are copied (git ls-files), plus hub outputs the rebuild just wrote that a pull request leaves
   untracked (#2242). Pages rebuilds the hub before this copy, so those new pages have to ship or the link check
   fails on them. Functions, scripts, tests, designs, test-framework folders and repo config stay out. In media/,
   the Buffer and alt-text CSVs are upload inputs, not pages; only calendar.csv (read by the admin social hub) and
   plan.csv (linked from a handoff page) ship.    Carousel, loop, story, and LinkedIn document PDFs under media/social-posts stay out of the artifact
   (#4639 / #4643): they ship on the batch GitHub Release with clips; feed JPGs still ship for the hub.
   The JavaScript under js/ is then minified (scripts/minify-pages.js). Check the result with scripts/check-pages.js.
   A build past MAX_BYTES fails before upload so Jarvis names the size fix instead of a deploy stall. */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { minifyPages } = require('./minify-pages');
const csp = require('./build-csp-hashes');
const { isOutput } = require('./social-hub-outputs');

const ROOT = path.join(__dirname, '..');

const ROOT_FILES = [
	'CNAME',
	'robots.txt',
	'LICENSE',
	'NOTICE',
	'AI_TRAINING_POLICY.md',
	'favicon.ico',
	'favicon.svg',
	'apple-touch-icon.png',
	'style.css',
	'jarvis-sw.js',
	'c1ab1d693aa44efeae5463b429a4813e.txt',
];
const ROOT_PATTERNS = [/^[^/]+\.html$/, /^[^/]+\.webmanifest$/, /^sitemap[^/]*\.xml$/, /^llms[^/]*\.txt$/];
const DIRS = ['.well-known', 'assets', 'css', 'js', 'media', 'presentation', 'social'];
// URL Review hero three.js subset only (#5176). Full vendor/three/examples/jsm is ~13 MB; do not ship it.
const VENDOR_PREFIXES = [
	'vendor/three/build/',
	'vendor/three/examples/jsm/environments/',
	'vendor/three/examples/jsm/geometries/',
	'vendor/three/examples/jsm/postprocessing/',
	'vendor/three/examples/jsm/shaders/',
];
const MEDIA_CSV = ['calendar.csv', 'plan.csv'];
// Bulk social renders ride Releases (#4643); keeping them on Pages blew past GitHub's 1 GiB cap (#4639).
const MEDIA_SKIP = /^media\/social-posts\/[^/]+\/(carousel|loop|story|document)\//;
// Fail the build under the hard 1 GiB upload limit so deploy never stalls on an oversized artifact.
const MAX_BYTES = 980 * 1048576;
const CAP_BYTES = 1024 * 1048576;
// The Pages weight scout (#4740) warns from here, while there is still room to offload a group calmly.
const WARN_BYTES = 850 * 1048576;
const REPORT = 'assets/pages-weight.json';

function vendorWanted(file) {
	return VENDOR_PREFIXES.some((prefix) => file.startsWith(prefix));
}

function wanted(file) {
	if (!file.includes('/')) return ROOT_FILES.includes(file) || ROOT_PATTERNS.some((re) => re.test(file));
	if (file.startsWith('vendor/')) return vendorWanted(file);
	if (!DIRS.includes(file.split('/')[0])) return false;
	if (file.startsWith('media/') && file.endsWith('.csv')) return MEDIA_CSV.includes(path.basename(file));
	if (MEDIA_SKIP.test(file)) return false;
	return true;
}

// Tracked pages, plus hub files the rebuild wrote that are not committed yet.
function selectPagesFiles(tracked, untracked) {
	return [...new Set(tracked.concat(untracked.filter(isOutput)))].filter((file) => file && wanted(file));
}

// Social batches group by render kind (feed, carousel...) across batches, so a kind that grows shows as one line.
function weightGroup(file) {
	const parts = file.split('/');
	if (parts.length === 1) return '(root)';
	if (parts[0] === 'media' && parts[1] === 'social-posts' && parts.length > 4)
		return 'media/social-posts/*/' + parts[3];
	return parts.length > 2 ? parts[0] + '/' + parts[1] : parts[0];
}

// The weight report Pages serves at assets/pages-weight.json; functions/pages-weight-scout.js reads it.
function weightReport(entries, now) {
	const groups = new Map();
	let bytes = 0;
	for (const { file, bytes: size } of entries) {
		bytes += size;
		const key = weightGroup(file);
		const g = groups.get(key) || { group: key, bytes: 0, files: 0 };
		g.bytes += size;
		g.files += 1;
		groups.set(key, g);
	}
	return {
		at: new Date(now).toISOString(),
		bytes,
		files: entries.length,
		warnBytes: WARN_BYTES,
		gateBytes: MAX_BYTES,
		capBytes: CAP_BYTES,
		groups: [...groups.values()].sort((a, b) => b.bytes - a.bytes).slice(0, 12),
		largest: [...entries]
			.sort((a, b) => b.bytes - a.bytes)
			.slice(0, 8)
			.map(({ file, bytes: size }) => ({ file, bytes: size })),
	};
}

function gitList(args) {
	return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 })
		.split('\0')
		.filter(Boolean);
}

function listPagesFiles() {
	return selectPagesFiles(
		gitList(['ls-files', '-z']),
		gitList(['ls-files', '--others', '--exclude-standard', '-z'])
	).filter((file) => fs.existsSync(path.join(ROOT, file)));
}

function main() {
	const OUT = path.resolve(ROOT, process.argv[2] || '_site');
	const files = listPagesFiles();

	fs.rmSync(OUT, { recursive: true, force: true });
	let bytes = 0;
	const entries = [];
	for (const file of files) {
		const dest = path.join(OUT, file);
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.copyFileSync(path.join(ROOT, file), dest);
		const size = fs.statSync(dest).size;
		bytes += size;
		entries.push({ file, bytes: size });
	}
	fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
	const report = weightReport(entries, Date.now());
	fs.mkdirSync(path.dirname(path.join(OUT, REPORT)), { recursive: true });
	fs.writeFileSync(path.join(OUT, REPORT), JSON.stringify(report, null, '\t') + '\n');

	// A page committed with stale script hashes would have its inline scripts refused; CI flags it, the artifact is rehashed.
	const rehashed = files
		.filter((file) => file.endsWith('.html'))
		.filter((file) => {
			const dest = path.join(OUT, file);
			const html = fs.readFileSync(dest, 'utf8');
			const next = csp.apply(html);
			if (next !== html) fs.writeFileSync(dest, next);
			return next !== html;
		});
	if (rehashed.length)
		console.warn(`CSP script hashes were stale in ${rehashed.join(', ')}; run node scripts/build-csp-hashes.js`);

	console.log(`${path.relative(ROOT, OUT) || '.'}: ${files.length} files, ${(bytes / 1048576).toFixed(1)} MB`);

	const minified = minifyPages(OUT);
	console.log(
		`js/: ${minified.files} files minified, ${(minified.before / 1024).toFixed(0)} KB to ${(minified.after / 1024).toFixed(0)} KB`
	);

	if (bytes > WARN_BYTES && bytes <= MAX_BYTES) {
		const top = report.groups[0];
		console.log(
			`::warning::Pages is ${(bytes / 1048576).toFixed(1)} MB, past the ${(WARN_BYTES / 1048576).toFixed(0)} MB warning; heaviest is ${top.group} (${(top.bytes / 1048576).toFixed(1)} MB). Move it to the batch Release before the gate (#4740)`
		);
	}

	if (bytes > MAX_BYTES) {
		const mb = (bytes / 1048576).toFixed(1);
		const cap = (MAX_BYTES / 1048576).toFixed(0);
		throw new Error(
			'Pages artifact is ' +
				mb +
				' MB over the ' +
				cap +
				' MB gate (GitHub Pages caps uploads at 1 GiB): drop more media/social-posts bulk from wanted(), or host it on Releases/CDN (#4639)'
		);
	}
}

if (require.main === module) main();

module.exports = {
	selectPagesFiles,
	wanted,
	vendorWanted,
	weightGroup,
	weightReport,
	MAX_BYTES,
	WARN_BYTES,
	CAP_BYTES,
	MEDIA_SKIP,
	VENDOR_PREFIXES,
	REPORT,
};
