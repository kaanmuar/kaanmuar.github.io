const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const wire = require('../../functions/url-review-fix-diff-wire');
const fixDiffDesk = require('../../functions/url-review-fix-diff-desk');

const FIXTURES = path.join(__dirname, '../fixtures/fix-diff-wire');
const NOW = Date.parse('2026-11-26T15:00:00Z');

function load(name) {
	return JSON.parse(fs.readFileSync(path.join(FIXTURES, name), 'utf8'));
}

function memoryDb() {
	const data = { [fixDiffDesk.COLLECTION]: new Map() };
	let n = 0;
	const docRef = (name, id) => ({
		id,
		get: async () => ({ exists: data[name].has(id), data: () => data[name].get(id) }),
		update: async (patch) => data[name].set(id, Object.assign({}, data[name].get(id), patch)),
	});
	return {
		data,
		collection: (name) => ({
			doc: (id) => docRef(name, id),
			add: async (value) => {
				const id = 'pack' + ++n;
				data[name].set(id, value);
				return docRef(name, id);
			},
			orderBy: () => ({
				limit: () => ({
					get: async () => ({
						docs: [...data[name].entries()].map(([id, value]) => ({ id, data: () => value })),
					}),
				}),
			}),
		}),
	};
}

test('URL_REVIEW_FIX_DIFF_ENQUEUE is documented in functions/.env.example with prod default 1 (#4894)', () => {
	const text = require('node:fs').readFileSync(
		require('node:path').join(__dirname, '../../functions/.env.example'),
		'utf8'
	);
	assert.match(text, /^URL_REVIEW_FIX_DIFF_ENQUEUE=1$/m);
	assert.match(text, /url-review-ops-flags\.md/);
});

test('wireEligible is off without URL_REVIEW_FIX_DIFF_ENQUEUE and without hooks.enabled', () => {
	assert.equal(wire.wireEligible({}, {}), false);
	assert.equal(wire.wireEligible({ fixDiffEnqueue: { keys: ['geo-llms'] } }, {}), false);
	assert.equal(wire.wireEligible({ fixDiffEnqueue: { enabled: true } }, { URL_REVIEW_FIX_DIFF_ENQUEUE: '0' }), false);
	assert.equal(
		wire.wireEligible({ passive: true, fixDiffEnqueue: { enabled: true } }, { URL_REVIEW_FIX_DIFF_ENQUEUE: '1' }),
		false
	);
});

test('wireEligible opens when env or hooks opt in', () => {
	assert.equal(wire.wireEligible({}, { URL_REVIEW_FIX_DIFF_ENQUEUE: '1' }), true);
	assert.equal(wire.wireEligible({ fixDiffEnqueue: { enabled: true } }, {}), true);
	assert.equal(wire.ENV_KEY, 'URL_REVIEW_FIX_DIFF_ENQUEUE');
});

test('default enqueue keys include cyber findings (#4854)', () => {
	assert.deepEqual(wire.DEFAULT_CYBER_KEYS, ['sec-hsts', 'sec-dmarc']);
	assert.ok(wire.DEFAULT_ENQUEUE_KEYS.includes('sec-hsts'));
	assert.ok(wire.selectedKeys({}).includes('sec-dmarc'));
});

test('default SEO enqueue keys include description and canonical (#4905)', () => {
	assert.ok(wire.DEFAULT_SEO_KEYS.includes('seo-description-missing'));
	assert.ok(wire.DEFAULT_SEO_KEYS.includes('seo-canonical-missing'));
	assert.ok(wire.PACK_BUILDERS['seo-description-missing']);
	assert.ok(wire.PACK_BUILDERS['seo-canonical-missing']);
});

test('packBodiesFromReport builds git llms.txt pack from fixture', () => {
	const report = load('report-geo-llms.json');
	const bodies = wire.packBodiesFromReport(report, {});
	assert.equal(bodies.length, 1);
	assert.equal(bodies[0].kind, 'git');
	assert.equal(bodies[0].path, 'llms.txt');
	assert.match(bodies[0].after, /^# Shop Example/);
	const row = fixDiffDesk.recordFromBody(bodies[0], NOW);
	assert.equal(row.error, undefined);
	assert.match(row.patch, /finding geo-llms/);
});

test('packBodiesFromReport builds CMS draft for title-missing fixture', () => {
	const report = load('report-title-missing.json');
	const bodies = wire.packBodiesFromReport(report, {});
	assert.equal(bodies.length, 1);
	assert.equal(bodies[0].kind, 'cms');
	assert.match(bodies[0].bodyHtml, /\/about/);
	const row = fixDiffDesk.recordFromBody(bodies[0], NOW);
	assert.equal(row.cmsPayload.status, 'draft');
});

test('packBodiesFromReport respects custom keys on hooks', () => {
	const report = load('report-title-missing.json');
	const none = wire.packBodiesFromReport(report, { fixDiffEnqueue: { keys: ['geo-llms'] } });
	assert.equal(none.length, 0);
	const one = wire.packBodiesFromReport(report, { fixDiffEnqueue: { keys: ['seo-title-missing'] } });
	assert.equal(one.length, 1);
});

test('enqueueFromReport returns null when the gate is closed', async () => {
	const report = load('report-geo-llms.json');
	const out = await wire.enqueueFromReport(memoryDb(), report, { hooks: {}, env: {} });
	assert.equal(out, null);
});

test('packBodiesFromReport builds git HSTS pack from paid fixture (#4854)', () => {
	const report = load('report-sec-hsts.json');
	const bodies = wire.packBodiesFromReport(report, {});
	assert.equal(bodies.length, 1);
	assert.equal(bodies[0].kind, 'git');
	assert.equal(bodies[0].path, 'public/_headers');
	assert.equal(bodies[0].findingId, 'F-07');
	assert.match(bodies[0].after, /Strict-Transport-Security: max-age=31536000/);
	assert.match(bodies[0].note, /medium confidence/i);
	const row = fixDiffDesk.recordFromBody(bodies[0], NOW);
	assert.equal(row.error, undefined);
	assert.match(row.patch, /finding F-07/);
});

test('packBodiesFromReport routes HSTS packs by hosting heuristic (#4868)', () => {
	const vercel = wire.packBodiesFromReport(load('report-sec-hsts-vercel.json'), {})[0];
	assert.equal(vercel.path, 'vercel.json');
	assert.match(vercel.after, /"Strict-Transport-Security"/);

	const firebase = wire.packBodiesFromReport(load('report-sec-hsts-firebase.json'), {})[0];
	assert.equal(firebase.path, 'firebase.json');
	assert.match(firebase.after, /"hosting"/);

	const nginx = wire.packBodiesFromReport(load('report-sec-hsts-nginx.json'), {})[0];
	assert.equal(nginx.path, 'nginx/site.conf');
	assert.match(nginx.after, /add_header Strict-Transport-Security/);
	assert.match(nginx.note, /low confidence/i);

	const apache = wire.packBodiesFromReport(load('report-sec-hsts-apache.json'), {})[0];
	assert.equal(apache.path, '.htaccess');
	assert.match(apache.after, /Header always set Strict-Transport-Security/);

	const nextMw = wire.packBodiesFromReport(load('report-sec-hsts-vercel-next.json'), {})[0];
	assert.equal(nextMw.path, 'middleware.ts');
	assert.match(nextMw.after, /NextResponse/);
});

test('packBodiesFromReport builds git DMARC dns pack (#4854)', () => {
	const report = load('report-sec-dmarc.json');
	const bodies = wire.packBodiesFromReport(report, {});
	assert.equal(bodies.length, 1);
	assert.equal(bodies[0].kind, 'git');
	assert.equal(bodies[0].path, 'dns/dmarc.txt');
	assert.equal(bodies[0].findingId, 'F-03');
	assert.match(bodies[0].after, /v=DMARC1; p=none/);
});

test('enqueueFromReport stores desk rows when opted in', async () => {
	const db = memoryDb();
	const report = load('report-geo-llms.json');
	const lines = [];
	const out = await wire.enqueueFromReport(db, report, {
		env: { URL_REVIEW_FIX_DIFF_ENQUEUE: '1' },
		nowMs: NOW,
		note: (text) => lines.push(text),
	});
	assert.equal(out.ok, true);
	assert.equal(out.enqueued.length, 1);
	assert.ok(lines.some((line) => /queued 1 pack/.test(line)));
	const rows = await fixDiffDesk.deskRows(db);
	assert.equal(rows.length, 1);
	assert.equal(rows[0].status, 'pending');
});

test('enqueueFromReport queues cyber packs on paid report when opted in (#4854)', async () => {
	const db = memoryDb();
	const report = load('report-sec-hsts.json');
	const out = await wire.enqueueFromReport(db, report, {
		env: { URL_REVIEW_FIX_DIFF_ENQUEUE: '1' },
		nowMs: NOW,
	});
	assert.equal(out.ok, true);
	assert.equal(out.enqueued.length, 1);
	assert.equal(out.enqueued[0].findingId, 'F-07');
	assert.equal(out.enqueued[0].kind, 'git');
});
