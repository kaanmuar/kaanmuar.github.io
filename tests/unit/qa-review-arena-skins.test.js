"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
require("../../js/qa-review-arena-facts.js");
const facts = globalThis.ReviewArenaFacts;
const src = fs.readFileSync(path.join(__dirname, "../../js/qa-review-arena.js"), "utf8");

const SKINS = ["lab", "console", "situation", "sigint", "caseboard", "prism", "monolith", "lattice"];

test("facts load and expose stagesForSkin", () => {
	assert.ok(facts && Array.isArray(facts.STAGES) && facts.STAGES.length);
	assert.equal(typeof facts.stagesForSkin, "function");
});

test("intel/glass skins play on the console board, lab on the lab board", () => {
	const ids = (skin) => facts.stagesForSkin(skin).map((s) => s.id).join();
	for (const skin of ["situation", "sigint", "caseboard", "prism", "monolith", "lattice"]) {
		assert.equal(ids(skin), ids("console"), skin);
	}
	assert.notEqual(ids("lab"), ids("console"));
});

test("arena SKINS registry lists all eight live skins (no Jarvis, #3746)", () => {
	const block = src.match(/const SKINS = \{([\s\S]*?)\n\t\};/);
	assert.ok(block, "SKINS registry present");
	const keys = [...block[1].matchAll(/^\t\t(\w+): \{/gm)].map((m) => m[1]);
	assert.deepEqual(keys, SKINS);
	assert.match(block[1], /situation: \{ board: 'console', loader: 'situation', cinema: true \}/);
	assert.match(block[1], /sigint: \{ board: 'console', loader: 'sigint', cinema: true \}/);
	assert.match(block[1], /caseboard: \{ board: 'console', loader: 'caseboard', cinema: true \}/);
	assert.match(block[1], /prism: \{ board: 'console', loader: 'prism', cinema: true \}/);
	assert.match(block[1], /monolith: \{ board: 'console', loader: 'monolith', cinema: true \}/);
	assert.match(block[1], /lattice: \{ board: 'console', loader: 'lattice', cinema: true \}/);
	assert.match(block[1], /lab: \{ board: 'lab' \}/);
	assert.doesNotMatch(src, /jarvis/i);
	assert.match(src, /ra-cinema-on/);
});

test("arena keeps the session key and loads Set A/B assets on demand", () => {
	assert.match(src, /const SKIN_KEY = 'qa-review-arena-skin'/);
	assert.match(src, /const SKIN_FORCE_KEY = 'qa-review-arena-skin-force'/);
	assert.match(src, /global: 'ReviewSituation'/);
	assert.match(src, /global: 'ReviewSigint'/);
	assert.match(src, /global: 'ReviewCaseboard'/);
	assert.match(src, /global: 'ReviewPrism'/);
	assert.match(src, /global: 'ReviewMonolith'/);
	assert.match(src, /global: 'ReviewLattice'/);
	assert.match(src, /\?v=20261208k/);
	assert.match(src, /rollSkinForRun/);
});

test("pickSkin and setSkin run against a stubbed browser (random pick, invalid re-pick)", () => {
	const store = {};
	const win = {
		matchMedia: () => ({ matches: false, addEventListener() {} }),
		addEventListener() {},
		devicePixelRatio: 1,
	};
	const sandbox = {
		window: win,
		document: {
			addEventListener() {},
			querySelector: () => null,
			getElementById: () => null,
			createElement: () => ({ getContext: () => null, style: {}, setAttribute() {}, appendChild() {} }),
		},
		sessionStorage: {
			getItem: (k) => (k in store ? store[k] : null),
			setItem: (k, v) => {
				store[k] = String(v);
			},
			removeItem: (k) => {
				delete store[k];
			},
		},
		performance: { now: () => 0 },
		setTimeout: () => 0,
		console,
		Math,
	};
	sandbox.globalThis = sandbox;
	const vm = require("node:vm");
	vm.runInNewContext(src, sandbox);
	const arena = win.ReviewArena;
	assert.deepEqual(Array.from(win.ReviewArenaSkins), SKINS);
	assert.deepEqual(Array.from(arena.skins), SKINS);
	assert.ok(SKINS.includes(arena.skin()));
	store["qa-review-arena-skin"] = "bogus";
	assert.ok(SKINS.includes(arena.pickSkin()));
	assert.ok(SKINS.includes(store["qa-review-arena-skin"]));
	store["qa-review-arena-skin"] = "prism";
	assert.equal(arena.pickSkin(), "prism");
	assert.equal(arena.setSkin("situation"), "situation");
	assert.equal(store["qa-review-arena-skin"], "situation");
	assert.equal(store["qa-review-arena-skin-force"], "1");
	assert.equal(arena.setSkin("jarvis"), "situation");
	assert.ok(arena.stages().includes("webrisk"), "situation uses the console board");
	assert.equal(arena.setSkin("lab"), "lab");
	assert.ok(arena.stages().includes("security"), "lab uses the lab board");
	assert.equal(arena.rollSkinForRun(), "lab", "forced skin sticks across runs");
	arena.clearSkinForce();
	assert.equal(store["qa-review-arena-skin-force"], undefined);
	const rolled = new Set();
	for (let i = 0; i < 40; i++) rolled.add(arena.rollSkinForRun());
	assert.ok(rolled.size >= 2, "unforced runs re-roll among live skins");
	for (const id of rolled) assert.ok(SKINS.includes(id));
});
