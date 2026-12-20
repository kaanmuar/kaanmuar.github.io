const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { FACES, NETWORKS, LIMITS, COMMUNITY_NETWORKS, FIELD_ACCOUNTS } = require('../../scripts/brand-kit/faces');

const ROOT = path.join(__dirname, '..', '..');

test('the two faces split the six languages without overlap', () => {
	const langs = Object.values(FACES).flatMap((f) => f.langs);
	assert.deepEqual([...langs].sort(), ['de', 'en', 'es', 'fr', 'it', 'pt']);
	assert.equal(FACES.en.email, 'qalaburlreview@carlosandmunoz.com');
	assert.equal(FACES.es.email, 'qaurlreview@carlosandmunoz.com');
});

test('every network has both faces; @qaurlreview exists on Instagram, Threads and X', () => {
	assert.equal(NETWORKS.length, 11);
	for (const n of NETWORKS) {
		const metaOnly = n.id === 'instagram' || n.id === 'threads';
		const esLive = metaOnly || n.id === 'x';
		assert.equal(n.exists.es, esLive, n.name + ' @qaurlreview');
		assert.equal(n.exists.en, !metaOnly, n.name + ' @qalaburlreview');
	}
});

test('Reddit field account is registered for Mac engagement (#5208)', () => {
	assert.equal(FIELD_ACCOUNTS.reddit.en, 'qalaburlreview');
	assert.equal(FIELD_ACCOUNTS.reddit.profile, 'https://www.reddit.com/user/qalaburlreview/');
	const reddit = NETWORKS.find((n) => n.id === 'reddit');
	assert.match(reddit.access, /u\/qalaburlreview/);
	assert.match(reddit.access, /#5208/);
});

test('community networks cover HN DEV Lobsters Qiita SE Zenn with setup modes (#5184)', () => {
	assert.deepEqual(COMMUNITY_NETWORKS.map((n) => n.id).sort(), [
		'devto',
		'hn',
		'lobsters',
		'qiita',
		'stackexchange',
		'zenn',
	]);
	for (const n of COMMUNITY_NETWORKS) {
		assert.ok(n.mode, n.id);
		assert.ok(Array.isArray(n.steps) && n.steps.length, n.id + ' steps');
		assert.ok(n.access, n.id + ' access');
	}
});

test('every bio fits its network once the other face is named', () => {
	for (const face of Object.values(FACES)) {
		const other = FACES[face.other];
		for (const n of NETWORKS) {
			for (const [label, key] of n.fields) {
				if (!face.bios[key]) continue;
				const text = face.bios[key].replace('{other}', n.mention(other.handle));
				const max = Number((label.match(/\((\d+)\)/) || [])[1]) || LIMITS[key];
				assert.ok(text.length <= max, face.id + ' ' + n.name + ' ' + label + ': ' + text.length + ' > ' + max);
			}
		}
	}
});

test("each face's rendered kit has every file it lists", () => {
	for (const face of Object.values(FACES)) {
		const kit = JSON.parse(fs.readFileSync(path.join(ROOT, 'media', 'faces-2026-11', face.id, 'kit.json'), 'utf8'));
		assert.equal(kit.face.accounts.length, NETWORKS.length);
		for (const file of kit.files) assert.ok(fs.existsSync(path.join(ROOT, file.file)), file.file);
	}
});
