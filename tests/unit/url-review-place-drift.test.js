const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fakeDb } = require('./fake-firestore');
const drift = require('../../functions/url-review-place-drift');
const ops = require('../../functions/ops-schedule');
const local = require('../../functions/url-review-local');

const WEEK = [[], ['0900-1800'], ['0900-1800'], ['0900-1800'], ['0900-1800'], ['0900-1800'], ['0900-1300']];
const PERIODS = [1, 2, 3, 4, 5]
	.map((day) => ({ open: { day, hour: 9, minute: 0 }, close: { day, hour: 18, minute: 0 } }))
	.concat({ open: { day: 6, hour: 9, minute: 0 }, close: { day: 6, hour: 13, minute: 0 } });

const canonical = {
	status: 'OPERATIONAL',
	phone: '+57 601 555 1234',
	website: 'https://sonrisa.example.co/',
	name: 'Clínica Dental Sonrisa',
	street: 'Cra. 7 #71-21',
	hours: WEEK,
};

function place(extra) {
	return Object.assign(
		{
			id: 'places/ChIJsonrisa123',
			businessStatus: 'OPERATIONAL',
			nationalPhoneNumber: '(601) 5551234',
			websiteUri: 'https://sonrisa.example.co/',
			displayName: { text: 'Sonrisa Clínica Dental' },
			formattedAddress: 'Cra. 7 #71-21, Bogotá',
			regularOpeningHours: { periods: PERIODS },
		},
		extra
	);
}

test('compare maps divergent fields to local finding keys (#5192)', () => {
	const ephemeral = drift.ephemeralFromPlace(place());
	assert.deepEqual(drift.compare(canonical, ephemeral), { keys: [], changed: false });
	const closed = drift.ephemeralFromPlace(place({ businessStatus: 'CLOSED_TEMPORARILY' }));
	assert.deepEqual(drift.compare(canonical, closed).keys, ['local-status']);
	const phone = drift.ephemeralFromPlace(place({ nationalPhoneNumber: '+57 300 999 0000' }));
	assert.ok(drift.compare(canonical, phone).keys.includes('local-nap'));
	const site = drift.ephemeralFromPlace(place({ websiteUri: 'https://other.example/' }));
	assert.deepEqual(drift.compare(canonical, site).keys, ['local-website']);
	const hours = drift.ephemeralFromPlace(
		place({ regularOpeningHours: { periods: [{ open: { day: 1, hour: 10, minute: 0 }, close: { day: 1, hour: 18, minute: 0 } }] } })
	);
	assert.deepEqual(drift.compare(canonical, hours).keys, ['local-hours']);
	assert.equal(local.placeHours(place().regularOpeningHours).join('|'), WEEK.map((d) => d.join(',')).join('|'));
});

test('storeFields keeps placeId, owner canonical, lastCheckAt and lastDiffKeys only', () => {
	const at = '2026-12-12T10:00:00.000Z';
	const stored = drift.storeFields({
		placeId: 'places/ChIJx',
		canonical,
		lastCheckAt: at,
		lastDiffKeys: ['local-hours', 'local-hours', 'local-nap'],
	});
	assert.equal(stored.placeId, 'places/ChIJx');
	assert.equal(stored.lastCheckAt, at);
	assert.deepEqual(stored.lastDiffKeys, ['local-hours', 'local-nap']);
	assert.equal(stored.canonical.phone, '+57 601 555 1234');
	assert.ok(!('displayName' in stored));
	assert.ok(!('formattedAddress' in stored));
});

test('placeDetails uses Places GET with field mask and mocked fetch', async () => {
	const calls = [];
	const fetchImpl = async (url, options) => {
		calls.push({ url, options });
		return {
			ok: true,
			status: 200,
			json: async () => place(),
		};
	};
	const out = await drift.placeDetails('key-test', 'ChIJabc', fetchImpl);
	assert.ok(out.ok);
	assert.equal(calls.length, 1);
	assert.match(calls[0].url, /\/v1\/places\/ChIJabc$/);
	assert.ok(calls[0].options.headers['X-Goog-FieldMask'].includes('businessStatus'));
	assert.ok(calls[0].options.headers['X-Goog-FieldMask'].includes('websiteUri'));
});

test('run: dry run counts due rows without calling Places', async () => {
	const db = fakeDb({
		url_review_place_canonical: [
			{
				id: 'a',
				enabled: true,
				host: 'sonrisa.example.co',
				placeId: 'places/ChIJx',
				canonical,
				lastCheckAt: '2020-01-01T00:00:00.000Z',
			},
			{
				id: 'b',
				enabled: true,
				host: 'fresh.example',
				placeId: 'places/y',
				canonical,
				lastCheckAt: '2026-12-12T00:00:00.000Z',
			},
		],
	});
	const fetchImpl = async () => {
		throw new Error('should not fetch in dry run');
	};
	const out = await drift.run({
		db,
		key: 'k',
		live: false,
		now: '2026-12-12T12:00:00.000Z',
		fetchImpl,
	});
	assert.equal(out.live, false);
	assert.equal(out.due, 1);
	assert.match(out.note, /dry run/);
});

test('run live writes drift alerts with keys only', async () => {
	const fetchImpl = async () => ({
		ok: true,
		status: 200,
		json: async () => place({ businessStatus: 'CLOSED_PERMANENTLY' }),
	});
	const db = fakeDb({
		url_review_place_canonical: [
			{
				id: 'site1',
				enabled: true,
				host: 'sonrisa.example.co',
				uid: 'u1',
				placeId: 'places/ChIJx',
				canonical,
				lastCheckAt: '2020-01-01T00:00:00.000Z',
			},
		],
	});
	const out = await drift.run({
		db,
		key: 'k',
		live: true,
		now: '2026-12-12T12:00:00.000Z',
		fetchImpl,
		pause: 0,
	});
	assert.equal(out.tally.checked, 1);
	assert.equal(out.tally.drift, 1);
	const firestoreAlert = db.docs['url_review_place_drift_alerts/auto0'];
	assert.deepEqual(firestoreAlert.keys, ['local-status']);
	assert.equal(firestoreAlert.host, 'sonrisa.example.co');
	assert.ok(!firestoreAlert.formattedAddress);
	const row = db.docs['url_review_place_canonical/site1'];
	assert.deepEqual(row.lastDiffKeys, ['local-status']);
	assert.equal(row.placeId, 'places/ChIJsonrisa123');
});

test('ops-schedule and index register the weekly placeDriftWatch job (#5192)', () => {
	const row = ops.JOBS.find((r) => r.job === 'placeDriftWatch');
	assert.equal(row.cron, '30 10 * * 1');
	assert.equal(row.gap, 7 * 24 + 2);
	const index = fs.readFileSync(path.join(__dirname, '..', '..', 'functions', 'index.js'), 'utf8');
	assert.match(
		index,
		/exports\.placeDriftWatch\s*=\s*require\(["']firebase-functions\/v2\/scheduler["']\)\s*\.onSchedule\(/
	);
	assert.match(index, /track\(\s*["']placeDriftWatch["']/);
	assert.match(index, /PLACE_DRIFT_WATCH_LIVE/);
	const source = fs.readFileSync(path.join(__dirname, '..', '..', 'functions', 'url-review-place-drift.js'), 'utf8');
	assert.ok(!/displayName.*Firestore|formattedAddress.*set\(/.test(source));
});