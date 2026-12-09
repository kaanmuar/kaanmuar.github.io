"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../../js/qa-review-arena-status.js");
const { mergeStatus, applyPass, moodFromStages } = globalThis.ReviewArenaStatus;

test("fail is not overwritten by wip or done (#4839 honesty)", () => {
	assert.equal(mergeStatus("fail", "wip"), "fail");
	assert.equal(mergeStatus("fail", "done"), "fail");
});

test("risk is not overwritten by done", () => {
	assert.equal(mergeStatus("risk", "done"), "risk");
});

test("pass only elevates idle/wip", () => {
	assert.equal(applyPass("idle"), "done");
	assert.equal(applyPass("wip"), "done");
	assert.equal(applyPass("fail"), "fail");
	assert.equal(applyPass("risk"), "risk");
	assert.equal(applyPass("skip"), "skip");
});

test("final mood follows worst stage not last cheer line", () => {
	assert.equal(moodFromStages({ dns: "fail", save: "done" }), "fail");
	assert.equal(moodFromStages({ https: "done", crawl: "done" }), "cheer");
});
