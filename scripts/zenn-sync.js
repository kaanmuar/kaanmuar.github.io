#!/usr/bin/env node
/* Copy reviewed Zenn drafts into the GitHub-sync content repo (#5184).

     ZENN_CONTENT_REPO=~/Documents/GitHub/qaurlreview-zenn node scripts/zenn-sync.js [--dry-run]

   Reads assets/social/zenn-drafts/*.md (published: false). Copies into <repo>/articles/
   without flipping published. Never pushes; Carlos reviews JP then git push + Zenn UI. */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'assets/social/zenn-drafts');
const DEFAULT_REPO = path.join(process.env.HOME || '', 'Documents/GitHub/qaurlreview-zenn');

function args() {
	return { dry: process.argv.includes('--dry-run') };
}

function main() {
	const opts = args();
	const repo = process.env.ZENN_CONTENT_REPO || DEFAULT_REPO;
	const dest = path.join(repo, 'articles');
	if (!fs.existsSync(repo)) {
		console.error('Zenn content repo missing: ' + repo);
		console.error('Clone or create https://github.com/kaanmuar/qaurlreview-zenn');
		process.exit(1);
	}
	fs.mkdirSync(dest, { recursive: true });
	if (!fs.existsSync(SRC)) {
		console.log('zenn-sync: no drafts dir yet');
		return;
	}
	const files = fs.readdirSync(SRC).filter((f) => f.endsWith('.md'));
	let n = 0;
	files.forEach((file) => {
		const from = path.join(SRC, file);
		const to = path.join(dest, file);
		if (opts.dry) {
			console.log('would copy ' + file + ' → ' + to);
			n += 1;
			return;
		}
		fs.copyFileSync(from, to);
		n += 1;
	});
	console.log('zenn-sync: ' + n + ' file(s) ' + (opts.dry ? 'would copy' : 'copied') + ' → ' + dest);
	console.log('Next: cd ' + repo + ' && git add articles && git commit && git push');
	console.log('Then link the repo in Zenn settings and set published: true after JP review.');
}

if (require.main === module) main();

module.exports = { main };
