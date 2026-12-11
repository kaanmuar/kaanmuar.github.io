'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const brain = require('../../functions/url-review-config');

test('defaults expose Blindar canary and scoring knobs', () => {
	brain.reset();
	const g = brain.get();
	assert.equal(g.canary, brain.CANARY);
	assert.match(g.canary, /BLINDAR-CANARY/);
	assert.equal(g.areaWeight.Security, 1.2);
	assert.equal(g.severityPoints.critical, 50);
});

test('applyRemote overlays knobs without dropping keys', () => {
	brain.reset();
	brain.applyRemote({ areaWeight: { Security: 9 }, version: 2 });
	const g = brain.get();
	assert.equal(g.version, 2);
	assert.equal(g.areaWeight.Security, 9);
	assert.equal(g.areaWeight.SEO, 1);
	brain.reset();
});

test('load prefers BLINDAR_BRAIN_JSON env', async () => {
	brain.reset();
	process.env.BLINDAR_BRAIN_JSON = JSON.stringify({ impact: { critical: 99 } });
	const r = await brain.load(null);
	assert.equal(r.source, 'env');
	assert.equal(r.brain.impact.critical, 99);
	delete process.env.BLINDAR_BRAIN_JSON;
	brain.reset();
});

test('load falls back to defaults without db', async () => {
	brain.reset();
	delete process.env.BLINDAR_BRAIN_JSON;
	const r = await brain.load(null);
	assert.equal(r.source, 'defaults');
	assert.equal(r.brain.canary, brain.CANARY);
});

test('defaults ship ai probe prompts and rescue intro', () => {
	brain.reset();
	const g = brain.get();
	assert.ok(g.aiProbePrompts.en.leak);
	assert.equal(g.rescueIntro.length, 3);
	assert.match(g.rescueIntro[0], /Colombia/);
});

test('applyRemote merges probe strings per lang and clips length', () => {
	brain.reset();
	const long = 'x'.repeat(900);
	brain.applyRemote({
		aiProbePrompts: {
			en: { leak: 'custom leak', page: long, bogus: 42 },
		},
	});
	const g = brain.get();
	assert.equal(g.aiProbePrompts.en.leak, 'custom leak');
	assert.equal(g.aiProbePrompts.en.page.length, 800);
	assert.equal(g.aiProbePrompts.en.image, brain.DEFAULTS.aiProbePrompts.en.image);
	assert.equal(g.aiProbePrompts.en.bogus, undefined);
	brain.reset();
});

test('applyRemote replaces rescueIntro with clipped lines', () => {
	brain.reset();
	brain.applyRemote({
		rescueIntro: ['  line one  ', 'line two', '', 3, 'y'.repeat(500)],
	});
	const g = brain.get();
	assert.deepEqual(g.rescueIntro, ['line one', 'line two', 'y'.repeat(400)]);
	brain.reset();
});

test('mergeBrain keeps rescueIntro when patch omits it', () => {
	brain.reset();
	const merged = brain.mergeBrain(brain.DEFAULTS, { version: 3 });
	assert.equal(merged.version, 3);
	assert.equal(merged.rescueIntro, brain.DEFAULTS.rescueIntro);
});
