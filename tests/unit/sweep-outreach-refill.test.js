'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildRefill, summarize } = require('../../scripts/sweep-outreach');

function seedDir() {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'outreach-refill-'));
	fs.mkdirSync(path.join(root, 'prospects/seeds'), { recursive: true });
	fs.writeFileSync(
		path.join(root, 'prospects/seeds/agency.csv'),
		'segment,org,host,cc,language,source\nagency,A,a.co,co,es,t\nagency,B,b.mx,mx,es,t\n'
	);
	fs.writeFileSync(
		path.join(root, 'prospects/seeds/tvet.csv'),
		'segment,org,host,cc,language,source\ntvet,T,t.co,co,es,t\n'
	);
	fs.writeFileSync(
		path.join(root, 'prospects/universities-seed.csv'),
		'segment,org,host,country,cc,language,state,source\n' +
			'university,U1,u1.co,Colombia,co,es,,t\n' +
			'university,U2,u2.mx,Mexico,mx,es,,t\n' +
			'university,U3,u3.pe,Peru,pe,es,,t\n' +
			'university,U4,u4.cl,Chile,cl,es,,t\n' +
			'university,U5,u5.ar,Argentina,ar,es,,t\n'
	);
	return root;
}

test('buildRefill prefers agency/tvet then universities on the weekly country slots (#5293)', () => {
	const dir = seedDir();
	const picked = buildRefill(dir, new Set(), 5);
	assert.equal(picked.length, 5);
	assert.ok(picked.some((r) => r.sector === 'agency'));
	assert.ok(picked.some((r) => r.sector === 'tvet' || r.sector === 'university'));
	assert.ok(picked.every((r) => /^[a-z]{2}$/.test(r.cc)));
	const known = new Set(picked.map((r) => r.host));
	const again = buildRefill(dir, known, 5);
	assert.ok(again.every((r) => !known.has(r.host)));
});

test('summarize counts segments and countries', () => {
	const s = summarize([
		{ sector: 'university', cc: 'co' },
		{ sector: 'university', cc: 'co' },
		{ sector: 'agency', cc: 'mx' },
	]);
	assert.match(s.bySeg, /2 university/);
	assert.match(s.bySeg, /1 agency/);
	assert.match(s.byCc, /2 co/);
});
