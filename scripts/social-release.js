#!/usr/bin/env node
/* Batch social media that must not ride on GitHub Pages (#4643): same Release as clips.

   Clips already ship as <slug>.mp4 on https://github.com/<repo>/releases/download/<batch>/.
   Document PDFs, carousel stills, FFmpeg loops, and story cards use flat names on that release so
   Buffer and open-social can fetch them without bloating the Pages artifact.

     node scripts/social-release.js urls <batch> <slug>   # print the release URLs for one post
     node scripts/social-release.js files <batch>         # list local files + flat names (tab-separated)
     node scripts/social-release.js stage <batch> <dir>   # copy under flat basenames for gh release (#4728)

   Env: GITHUB_REPOSITORY (default kaanmuar/kaanmuar.github.io), CLIP_BASE overrides the release base.

   gh release create path#label keeps the *file basename* as the asset name and uses # only as a
   display label. Clip and loop both live as <slug>.mp4 under different folders, so attaching the
   originals collides (ReleaseAsset.name already exists). Stage copies whose basename is the flat
   release name before create/upload (#4728 / #4643). */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const REPO = process.env.GITHUB_REPOSITORY || 'kaanmuar/kaanmuar.github.io';

const releaseBase = (batch) => {
	const fromEnv = String(process.env.CLIP_BASE || '')
		.trim()
		.replace(/\/$/, '');
	return fromEnv || 'https://github.com/' + REPO + '/releases/download/' + batch;
};

/** Flat asset names on the batch release (GitHub Releases have no folders). */
const assetName = {
	clip: (slug) => slug + '.mp4',
	document: (slug) => slug + '.pdf',
	feed: (slug) => 'feed-' + slug + '.jpg',
	story: (slug) => 'story-' + slug + '.jpg',
	loop: (slug) => 'loop-' + slug + '.mp4',
	carousel: (slug, n) => 'carousel-' + slug + '-' + String(n).padStart(2, '0') + '.jpg',
};

const localPath = {
	clip: (batch, slug) => path.join(ROOT, 'media/social-posts', batch, 'clip', slug + '.mp4'),
	document: (batch, slug) => path.join(ROOT, 'media/social-posts', batch, 'document', slug + '.pdf'),
	feed: (batch, slug) => path.join(ROOT, 'media/social-posts', batch, 'feed', slug + '.jpg'),
	story: (batch, slug) => path.join(ROOT, 'media/social-posts', batch, 'story', slug + '.jpg'),
	loop: (batch, slug) => path.join(ROOT, 'media/social-posts', batch, 'loop', slug + '.mp4'),
};

function url(batch, kind, slug, n) {
	const name = kind === 'carousel' ? assetName.carousel(slug, n) : assetName[kind](slug);
	return releaseBase(batch) + '/' + name;
}

/** Files under the batch folder that belong on the Release (not on Pages). */
function releaseFiles(batch, root = ROOT) {
	const dir = path.join(root, 'media/social-posts', batch);
	const out = [];
	const add = (rel, destName) => {
		const file = path.join(dir, rel);
		if (fs.existsSync(file)) out.push({ file, name: destName });
	};
	if (!fs.existsSync(dir)) return out;
	const clipDir = path.join(dir, 'clip');
	if (fs.existsSync(clipDir))
		for (const f of fs.readdirSync(clipDir)) if (f.endsWith('.mp4')) add(path.join('clip', f), f);
	const docDir = path.join(dir, 'document');
	if (fs.existsSync(docDir))
		for (const f of fs.readdirSync(docDir)) if (f.endsWith('.pdf')) add(path.join('document', f), f);
	const storyDir = path.join(dir, 'story');
	if (fs.existsSync(storyDir))
		for (const f of fs.readdirSync(storyDir)) if (f.endsWith('.jpg')) add(path.join('story', f), 'story-' + f);
	const loopDir = path.join(dir, 'loop');
	if (fs.existsSync(loopDir))
		for (const f of fs.readdirSync(loopDir)) if (f.endsWith('.mp4')) add(path.join('loop', f), 'loop-' + f);
	const carDir = path.join(dir, 'carousel');
	if (fs.existsSync(carDir))
		for (const f of fs.readdirSync(carDir)) {
			const m = f.match(/^(.+)-(\d{2})\.jpg$/);
			if (m) add(path.join('carousel', f), 'carousel-' + f);
		}
	return out;
}

/** Copy release files into stageDir using flat asset names as basenames (for gh release create). */
function stageReleaseFiles(batch, stageDir, root = ROOT) {
	fs.mkdirSync(stageDir, { recursive: true });
	const staged = [];
	for (const row of releaseFiles(batch, root)) {
		const dest = path.join(stageDir, row.name);
		fs.copyFileSync(row.file, dest);
		staged.push(dest);
	}
	return staged;
}

function main() {
	const [cmd, batch, slugOrDir] = process.argv.slice(2);
	if (cmd === 'files' && batch) {
		for (const row of releaseFiles(batch)) console.log(row.file + '\t' + row.name);
		return;
	}
	if (cmd === 'stage' && batch && slugOrDir) {
		for (const file of stageReleaseFiles(batch, slugOrDir)) console.log(file);
		return;
	}
	if (cmd === 'urls' && batch && slugOrDir) {
		console.log(
			JSON.stringify(
				{
					clip: url(batch, 'clip', slugOrDir),
					document: url(batch, 'document', slugOrDir),
					story: url(batch, 'story', slugOrDir),
					loop: url(batch, 'loop', slugOrDir),
					base: releaseBase(batch),
				},
				null,
				2
			)
		);
		return;
	}
	console.error('usage: node scripts/social-release.js files <batch> | stage <batch> <dir> | urls <batch> <slug>');
	process.exit(1);
}

if (require.main === module) main();

module.exports = { releaseBase, assetName, localPath, url, releaseFiles, stageReleaseFiles };
