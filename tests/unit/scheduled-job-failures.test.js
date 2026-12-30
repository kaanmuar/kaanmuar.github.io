const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const sweep = require('../../functions/url-review-sweep');
const routine = require('../../scripts/pagespeed/routine');
const queue = require('../../scripts/open-social-queue');
const facebook = require('../../scripts/facebook-queue');

test('the outreach list keeps every row in order and only the fields its readers use (#5459)', () => {
	const list = [
		{ host: 'a.co', cc: 'co', sector: 'dental', source: 'places', placeId: 'x'.repeat(27) },
		{ host: 'b.co', cc: 'co' },
	];
	const rows = sweep.outreachRows(list);
	assert.deepEqual(rows, [
		{ host: 'a.co', cc: 'co', sector: 'dental' },
		{ host: 'b.co', cc: 'co' },
	]);
	assert.ok(sweep.outreachBytes(rows) < sweep.outreachBytes(list) / 2);
	assert.equal(sweep.outreachBytes([{ cc: 'co' }]), 6);
	['functions/index.js', 'functions/jarvis-marketing.js', 'scripts/sweep-outreach.js'].forEach((file) =>
		assert.match(read(file), /sweep\.outreachRows\(/, file)
	);
});

test('a story whose image the release lacks is held, any other failure still fails (#5460)', async () => {
	const post = {
		batch: 'runs-100',
		slug: '66-semana',
		at: Date.now() - 3600e3,
		image: '/nowhere.jpg',
		url: 'https://github.com/o/r/releases/download/runs-100/story-66-semana.jpg',
		cap: { x: 'semana.com', lang: 'es' },
	};
	const go = (error) =>
		queue.run(
			'instagram-story',
			{
				profile: 'p',
				recent: async () => [],
				post: async () => {
					throw error;
				},
			},
			[post],
			{ posts: {} },
			{ live: true, now: Date.now(), gate: async () => ({ why: null }) }
		);
	const src = read('scripts/open-social-queue.js');
	assert.match(src, /missing: !!res && res\.status === 404/);
	const missing = await go(Object.assign(new Error('no image'), { missing: true }));
	const other = await go(new Error('Graph 500'));
	assert.deepEqual([missing.held, missing.failed], [1, 0]);
	assert.deepEqual([other.held, other.failed], [0, 1]);
});

test('only a bare site address from Facebook counts as a blocked site (#5460)', () => {
	const is = (m) => facebook.blockedSite(new Error(m));
	assert.equal(is('Graph 400: gimytw.cc'), true);
	assert.equal(is('Graph 400: (#100) Invalid parameter'), false);
	assert.equal(is('Graph 400: Error validating access token'), false);
	assert.equal(is('Graph 500: gimytw.cc'), false);
});

test('a later hound run of the day pushes its own branch and never forces (#5461)', () => {
	const flow = read('.github/workflows/hound-scouts.yml');
	assert.match(flow, /ls-remote --heads origin "\$branch"\)" \]; then branch="\$branch-\$GITHUB_RUN_ID"/);
	assert.doesNotMatch(flow, /git push[^\n]*-u origin HEAD[^\n]*--force/);
});

test('PageSpeed takes core pages, then unscored ones, then rotates; it stops before the job timeout (#5462)', () => {
	const urls = Array.from({ length: 40 }, (_, i) => 'https://x.test/social/' + i + '.html');
	const list = urls
		.map((url) => ({ url, sitemap: 'sitemap-social.xml' }))
		.concat({ url: 'https://x.test/', sitemap: 'sitemap.xml' });
	const prev = urls.slice(1).map((url) => ({ url, mobile: { score: 50 }, desktop: { score: 50 } }));
	const order = (day) => routine.planCheck(list, prev, { day }).jobs.map((j) => j.p.url);
	assert.deepEqual(order(3).slice(0, 3), ['https://x.test/', 'https://x.test/', urls[0]]);
	assert.equal(routine.urlBucket(order(3)[3], 7), 3);
	assert.deepEqual([...order(3)].sort(), [...order(5)].sort(), 'the same jobs, in another order');
	const flow = read('.github/workflows/pagespeed-daily.yml');
	const minutes = Number(flow.match(/--minutes (\d+)/)[1]);
	assert.ok(minutes + 15 <= Number(flow.match(/timeout-minutes: (\d+)/)[1]));
});

test('disk hygiene removes only the clone of the rescue job (#5463)', () => {
	const sh = read('scripts/disk-hygiene.sh');
	assert.match(sh, /rm_rf "\$HOME\/Library\/Application Support\/QALab\/fix-review-failures\/repo"/);
	assert.doesNotMatch(sh, /rm_rf "[^"]*QALab\/fix-review-failures"/);
	execFileSync('bash', ['-n', path.join(ROOT, 'scripts/disk-hygiene.sh')]);
});

test('a stories lock left by a dead process is taken over, a live one is not (#5464)', () => {
	const pool = require('../../scripts/engagement-browser/pool');
	const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lock-')), 'telegram');
	const dead = spawnSync(process.execPath, ['-e', '']).pid;
	fs.mkdirSync(dir);
	fs.writeFileSync(path.join(dir, 'pid'), String(dead));
	assert.equal(pool.lock(dir, 1800000), true);
	assert.equal(pool.lock(dir, 1800000), false);
	assert.match(read('scripts/engagement-browser/telegram-stories.js'), /pool\.lock\(LOCK,/);
});
